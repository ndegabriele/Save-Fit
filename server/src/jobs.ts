import { randomUUID } from 'node:crypto';
import { appendFile, copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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
  /** Failed, and its conversion not given back yet: a restart in between still gives it back. */
  refundDue?: boolean;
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
/** One empty file per import still running, so a restart can find, fail and refund them (see recoverInterrupted). */
const pendingDir = () => path.join(DATA_DIR, 'pending');
/** Finished imports stay in memory this long for the app's polling, then are read from disk when asked for. */
const KEEP_FINISHED_MS = 15 * 60_000;
let draining = false;
/** Each account's import ids, one per line, so deleting an account deletes everything it sent us. */
const ownersDir = () => path.join(DATA_DIR, 'owners');
const ownerFile = (accountId: string) => path.join(ownersDir(), `${accountId.replace(/[^\w-]/g, '')}.txt`);

/**
 * Deletes every import an account made: the job records, its notes and workouts, and the user's own
 * videos stored for playback (App Store 5.1.1(v): deleting the account deletes its data).
 */
export async function deleteJobsOf(accountId: string): Promise<number> {
  // No index file = no imports. Any other read error must not pass for "nothing to delete".
  const index = await readFile(ownerFile(accountId), 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return '';
    throw e;
  });
  const ids = index.split('\n').filter((id) => /^[0-9a-f-]{36}$/.test(id));
  for (const id of ids) {
    // A running import finishes in memory but is never written back (see save).
    deletedJobs.add(id);
    jobs.delete(id);
    // force: a folder already gone is fine; a real failure throws, so the delete is reported and can be tried again.
    await rm(jobDir(id), { recursive: true, force: true });
  }
  await rm(ownerFile(accountId), { force: true });
  return ids.length;
}

/**
 * When signing in with Apple moves a phone onto an existing account, that account takes over the
 * anonymous one's imports, so deleting it deletes those too.
 */
export async function moveJobsTo(fromAccountId: string, toAccountId: string): Promise<void> {
  if (fromAccountId === toAccountId) return;
  const ids = await readFile(ownerFile(fromAccountId), 'utf8').catch(() => '');
  if (!ids) return;
  await mkdir(ownersDir(), { recursive: true });
  await appendFile(ownerFile(toAccountId), ids.endsWith('\n') ? ids : `${ids}\n`);
  await rm(ownerFile(fromAccountId), { force: true });
}

/**
 * Builds the owner index from imports made before it existed (their job.json names the account).
 * Runs once at startup; a marker file stops it running again.
 */
export async function backfillOwners(): Promise<number> {
  const marker = path.join(ownersDir(), '.backfilled');
  if (await readFile(marker).then(() => true, () => false)) return 0;
  const byAccount = new Map<string, string[]>();
  for (const id of await readdir(path.join(DATA_DIR, 'jobs')).catch(() => [] as string[])) {
    try {
      const job = JSON.parse(await readFile(path.join(jobDir(id), 'job.json'), 'utf8')) as Job;
      const owner = job.charge?.accountId;
      if (owner) byAccount.set(owner, [...(byAccount.get(owner) ?? []), id]);
    } catch {
      // Not an import folder.
    }
  }
  await mkdir(ownersDir(), { recursive: true });
  let n = 0;
  for (const [owner, ids] of byAccount) {
    const known = new Set((await readFile(ownerFile(owner), 'utf8').catch(() => '')).split('\n'));
    const missing = ids.filter((id) => !known.has(id));
    if (missing.length) await appendFile(ownerFile(owner), `${missing.join('\n')}\n`);
    n += missing.length;
  }
  await writeFile(marker, '');
  if (n) console.log(`[jobs] indexed ${n} earlier import(s) by account, so deleting an account deletes them too.`);
  return n;
}

/** Imports of deleted accounts: never written to disk again, even if one was still running. */
const deletedJobs = new Set<string>();
/** Imports the person stopped before the AI was asked: they end as failed and give their conversion back. */
const cancelledJobs = new Set<string>();

/**
 * Stops an import the person removed from their library. Before the AI call it's stopped and refunded
 * (true); once the AI is writing the workout it finishes and still counts (false).
 */
export function cancelJob(id: string): boolean {
  const job = jobs.get(id);
  if (!job || job.status !== 'pending' || job.stage === 'structuring') return false;
  cancelledJobs.add(id);
  return true;
}

class Cancelled extends Error {
  constructor() {
    super('Stopped.');
  }
}

async function save(job: Job) {
  if (deletedJobs.has(job.id)) return;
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
  // The record and its pending marker first: a restart while a big video is still being written finds
  // the import and gives its conversion back (see recoverInterrupted).
  await save(job);
  await mkdir(pendingDir(), { recursive: true });
  await writeFile(path.join(pendingDir(), job.id), '');
  if (charge?.accountId) {
    await mkdir(ownersDir(), { recursive: true });
    await appendFile(ownerFile(charge.accountId), `${job.id}\n`);
  }
  try {
    if (upload) await upload.write(jobDir(job.id));
    if (stream) await stream.write(jobDir(job.id));
  } catch (e) {
    // The caller gives the conversion back: this import must not be refunded again at the next start.
    await save({ ...job, status: 'failed', stage: 'failed', error: 'Couldn’t save what was sent. Try again.' });
    await rm(path.join(pendingDir(), job.id), { force: true }).catch(() => {});
    throw e;
  }
  if (apiKey) keys.set(job.id, apiKey);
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

/** Imports waiting or running in this process. */
export const activeImports = () => running + queue.length;
/** True once the server is shutting down: new imports are refused so the running ones can finish. */
export const isDraining = () => draining;

/**
 * Stops taking imports and waits (up to timeoutMs) for the queued and running ones to finish,
 * so a deploy or restart doesn't throw away imports people are waiting on.
 */
export async function drain(timeoutMs: number): Promise<number> {
  draining = true;
  const until = Date.now() + timeoutMs;
  while (activeImports() > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 500));
  return activeImports();
}

/**
 * Imports that were running when the server last stopped (a crash, or a deploy that outlasted the
 * drain) will never finish: mark them failed and give the conversion back. Run once at startup.
 */
export async function recoverInterrupted(): Promise<number> {
  const ids = await readdir(pendingDir()).catch(() => [] as string[]);
  let n = 0;
  for (const id of ids) {
    if (jobs.has(id)) continue;
    try {
      const job = JSON.parse(await readFile(path.join(jobDir(id), 'job.json'), 'utf8')) as Job;
      if (job.status === 'pending' || job.refundDue) {
        const failed = job.status === 'pending' ? { status: 'failed', stage: 'failed', error: 'The server restarted. Try again.' } : {};
        await writeFile(path.join(jobDir(id), 'job.json'), JSON.stringify({ ...job, ...failed, refundDue: true }));
        try {
          await refund(job.charge);
        } catch (err) {
          // Kept, with its marker, for the next start.
          console.error(`[job ${id}] refund failed: ${(err as Error).message}`);
          continue;
        }
        await writeFile(path.join(jobDir(id), 'job.json'), JSON.stringify({ ...job, ...failed, refundDue: false }));
        n++;
      }
      // The phone's stills of a streamed post were only for writing the workout (the privacy page
      // promises they're deleted): a restart mid-import mustn't leave them behind.
      if (job.stream) await dropStreamStills(job.stream, jobDir(id));
    } catch {
      // No job file: nothing to recover.
    }
    await rm(path.join(pendingDir(), id), { force: true }).catch(() => {});
  }
  if (n) console.warn(`[jobs] ${n} import(s) were interrupted by a restart: marked failed and refunded.`);
  return n;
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
    if (cancelledJobs.has(id)) throw new Cancelled();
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
    // Stopped by the person while it was waiting or being read: no AI call, conversion back (catch below).
    if (cancelledJobs.has(id)) throw new Cancelled();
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
    if (e instanceof Cancelled) console.log(`[job ${id}] stopped by its owner before the AI call`);
    else console.error(`[job ${id}] failed: ${error}`);
    // A failed import doesn't use up a conversion. Marked due first, so a restart before the refund
    // still gives it back (recoverInterrupted: the pending marker is only removed after this).
    await save({ ...(jobs.get(id) as Job), status: 'failed', stage: 'failed', error, refundDue: Boolean(job.charge) });
    try {
      await refund(job.charge);
      await save({ ...(jobs.get(id) as Job), refundDue: false });
    } catch (err) {
      console.error(`[job ${id}] refund failed: ${(err as Error).message}`);
    }
  } finally {
    keys.delete(id);
    cancelledJobs.delete(id);
    await rm(path.join(pendingDir(), id), { force: true }).catch(() => {});
    // Memory holds only running imports and recent results: at scale the map would otherwise grow forever.
    setTimeout(() => {
      if (jobs.get(id)?.status !== 'pending') jobs.delete(id);
    }, KEEP_FINISHED_MS).unref();
    // The phone's stills were only for writing the workout: nothing of a streamed post stays here.
    if (job.stream) await dropStreamStills(job.stream, dir);
  }
}

/** Deletes the stills and photos a phone sent for a streamed post (and the marks made from them). */
async function dropStreamStills(post: StreamedPost, dir: string) {
  const sent = [...post.frames.map((f) => f.file), ...(post.photos ?? [])];
  await Promise.all([...sent.map((f) => rm(path.join(dir, f), { force: true })), rm(path.join(dir, MARKS_DIR), { recursive: true, force: true })]).catch((e) =>
    console.error(`[jobs] couldn't delete a streamed post's stills in ${dir}: ${(e as Error).message}`),
  );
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
      format: b.format ?? null,
      timeCapSec: b.timeCapSec ?? null,
      everySec: b.everySec ?? null,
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
