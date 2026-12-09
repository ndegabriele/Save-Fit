import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { convertToWorkout } from './convert.ts';
import { convertLocally } from './local.ts';
import { detectPlatform, fetchAvatar, fetchMedia, MARKS_DIR, readStreamedPost, readUploadedVideo, type Media, type StreamedPost } from './media.ts';
import type { ClaudeWorkout } from './schema.ts';
import { refund, type Charge } from './accounts.ts';

export type Stage = 'queued' | 'fetching' | 'reading' | 'watching' | 'structuring' | 'done' | 'failed';

export interface Job {
  id: string;
  status: 'pending' | 'done' | 'failed';
  stage: Stage;
  url: string | null;
  text: string | null;
  /** File name of the user's own video in the job folder (recorded in the app or picked from the library). */
  upload?: string | null;
  /** A post the phone streams: its caption and the stills it sent. The video is never fetched. */
  stream?: StreamedPost | null;
  workout?: unknown;
  error?: string;
  createdAt: number;
  /** The conversion this import took from the account; given back if it fails. */
  charge?: Charge | null;
  /** The user agreed to share this import, anonymously, for training (Settings → Help improve imports). */
  share?: boolean;
}

export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');

/** Who turns posts into workouts: Claude (default) or the small local test model (IMPORT_ENGINE=local). */
export type Engine = 'claude' | 'local';
export const ENGINE: Engine = process.env.IMPORT_ENGINE === 'local' ? 'local' : 'claude';
const jobs = new Map<string, Job>();
const queue: string[] = [];
const CONCURRENCY = Number(process.env.CONCURRENCY || 2);
let running = 0;

export const jobDir = (id: string) => path.join(DATA_DIR, 'jobs', id);

async function save(job: Job) {
  jobs.set(job.id, job);
  await mkdir(jobDir(job.id), { recursive: true });
  await writeFile(path.join(jobDir(job.id), 'job.json'), JSON.stringify(job));
}

export async function getJob(id: string): Promise<Job | undefined> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return undefined;
  const cached = jobs.get(id);
  if (cached) return cached;
  try {
    const job = JSON.parse(await readFile(path.join(jobDir(id), 'job.json'), 'utf8')) as Job;
    // A job that was mid-flight when the server stopped will never finish.
    if (job.status === 'pending') return { ...job, status: 'failed', stage: 'failed', error: 'The server restarted. Try again.' };
    return job;
  } catch {
    return undefined;
  }
}

/** Callers' API keys, in memory only: never written to job.json or logged, dropped when the job ends. */
const keys = new Map<string, string>();

export async function createJob(
  url: string | null,
  text: string | null,
  apiKey: string | null = null,
  upload: { name: string; write: (dir: string) => Promise<void> } | null = null,
  charge: Charge | null = null,
  stream: { post: StreamedPost; write: (dir: string) => Promise<void> } | null = null,
  share = false,
): Promise<Job> {
  const job: Job = { id: randomUUID(), status: 'pending', stage: 'queued', url, text, upload: upload?.name ?? null, stream: stream?.post ?? null, createdAt: Date.now(), charge, share };
  await mkdir(jobDir(job.id), { recursive: true });
  if (upload) await upload.write(jobDir(job.id));
  if (stream) await stream.write(jobDir(job.id));
  if (apiKey) keys.set(job.id, apiKey);
  await save(job);
  queue.push(job.id);
  void pump();
  return job;
}

/** The user's video from an earlier job, so a failed import of it can be tried again without uploading it twice. */
export async function uploadFromJob(id: string): Promise<{ name: string; write: (dir: string) => Promise<void> } | null> {
  const old = await getJob(id);
  if (!old?.upload) return null;
  const from = path.join(jobDir(id), old.upload);
  const exists = (await readdir(jobDir(id)).catch(() => [] as string[])).includes(old.upload);
  if (!exists) return null;
  return { name: old.upload, write: (dir) => copyFile(from, path.join(dir, old.upload as string)) };
}

async function pump() {
  while (running < CONCURRENCY && queue.length) {
    const id = queue.shift() as string;
    running++;
    void runJob(id).finally(() => {
      running--;
      void pump();
    });
  }
}

async function runJob(id: string) {
  const job = jobs.get(id);
  if (!job) return;
  const dir = jobDir(id);
  const setStage = async (stage: Stage) => save({ ...(jobs.get(id) as Job), stage });
  try {
    let media: Media;
    if (job.stream) {
      media = await readStreamedPost(job.stream, dir, (s) => void setStage(s));
    } else if (job.upload) {
      media = await readUploadedVideo(path.join(dir, job.upload), dir, (s) => void setStage(s));
    } else if (job.url) {
      media = await fetchMedia(job.url, dir, (s) => void setStage(s));
    } else {
      media = { platform: 'other', title: null, caption: null, uploader: null, handle: null, duration: null, videoFile: null, thumbnailFile: null, subtitles: null, frames: [], cuts: [] };
    }
    await setStage('structuring');
    const result = ENGINE === 'local'
      ? await convertLocally(media, job.text, job.url, DATA_DIR)
      : await convertToWorkout(media, dir, job.text, job.url, keys.get(id), DATA_DIR, Boolean(job.share));
    if (!result.isWorkout) throw new Error(result.notWorkoutReason || "This post doesn't look like a workout.");
    // A streamed post never sends the server to the platform, not even for the coach's picture.
    const avatarFile = job.url && !job.stream ? await fetchAvatar(detectPlatform(job.url), media.handle ?? result.creatorHandle ?? null, dir) : null;
    await save({ ...(jobs.get(id) as Job), status: 'done', stage: 'done', workout: toDraft(result, media, job, avatarFile) });
    console.log(`[job ${id}] done: ${result.title}`);
  } catch (e) {
    let error = e instanceof Error ? e.message : String(e);
    // API errors arrive as '400 {"type":"error","error":{...,"message":"..."}}': show just the message.
    error = error.match(/"message":"((?:[^"\\]|\\.)*)"/)?.[1] ?? error;
    if (/authentication|invalid x-api-key|401/i.test(error)) error = 'Your Claude API key was rejected. Check it in Settings → AI account.';
    else if (/credit balance|billing/i.test(error)) error = 'Your Anthropic account is out of credit. Add credit at console.anthropic.com.';
    console.error(`[job ${id}] failed: ${error}`);
    await save({ ...(jobs.get(id) as Job), status: 'failed', stage: 'failed', error });
    // A failed import doesn't use up a conversion.
    await refund(job.charge).catch((err) => console.error(`[job ${id}] refund failed: ${(err as Error).message}`));
  } finally {
    keys.delete(id);
    // The phone's stills were only for writing the workout: nothing of a streamed post stays here.
    if (job.stream) {
      const sent = [...job.stream.frames.map((f) => f.file), ...(job.stream.photos ?? [])];
      await Promise.all([...sent.map((f) => rm(path.join(dir, f), { force: true })), rm(path.join(dir, MARKS_DIR), { recursive: true, force: true })]).catch(() => {});
    }
  }
}

/** Shape Claude's answer into the app's WorkoutDraft (see apps/mobile/src/lib/normalize.ts). */
export function toDraft(w: ClaudeWorkout, media: Media, job: Pick<Job, 'id' | 'url'>, avatarFile: string | null = null) {
  const platform = job.url ? detectPlatform(job.url) : 'other';
  // The user's own video: they're the coach, whatever the model guessed.
  const creator = media.ownVideo ? { name: 'You', handle: null, platform, avatarUrl: null } : {
    name: w.creatorName || media.uploader || media.handle || 'Unknown coach',
    handle: w.creatorHandle || (media.handle ? `@${media.handle.replace(/^@/, '')}` : null),
    platform,
    avatarUrl: avatarFile ? `/media/${job.id}/${avatarFile}` : null,
  };
  const videoUrl = media.videoFile ? `/media/${job.id}/${media.videoFile}` : null;
  const thumbnailUrl = media.thumbnailFile ? `/media/${job.id}/${media.thumbnailFile}` : null;
  // A streamed post has no video here: the phone plays the original and keeps its own picture, and
  // each exercise keeps its clip's times in that original.
  const streamed = Boolean(media.streamed);
  const files = streamed ? { streamed: true } : { videoUrl, thumbnailUrl };
  // Clips need a video: a streamed photo post has none.
  const timeline = Boolean(videoUrl || (streamed && media.frames.length > 0));
  const source = { url: job.url, ...files, creator, workoutTitle: w.title };
  return {
    title: w.title,
    category: w.category,
    difficulty: w.difficulty,
    creators: [creator],
    equipment: w.equipment,
    targetMuscles: w.targetMuscles,
    tips: w.tips,
    assumptions: w.assumptions,
    source: { url: job.url, ...files, creator },
    blocks: w.blocks.map((b) => ({
      title: b.title,
      kind: b.kind,
      rounds: b.rounds,
      restBetweenRoundsSec: b.restBetweenRoundsSec,
      source,
      exercises: b.exercises.map((e) => ({
        name: e.name,
        mode: e.mode,
        durationSec: e.durationSec ?? undefined,
        reps: e.reps ?? undefined,
        distanceM: e.distanceM ?? undefined,
        sets: e.sets,
        restSec: e.restSec,
        perSide: e.perSide,
        steps: e.steps,
        cues: e.cues,
        commonMistakes: e.commonMistakes,
        equipment: e.equipment,
        clip: timeline && e.clipStartSec != null && e.clipEndSec != null && e.clipEndSec > e.clipStartSec ? { start: e.clipStartSec, end: e.clipEndSec } : null,
      })),
    })),
  };
}
