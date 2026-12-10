import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assertPublicUrl, safeFetch } from './net.ts';
import { readOnScreenText, readPhotosText } from './ocr.ts';
import { transcribe } from './transcribe.ts';

export type Platform = 'instagram' | 'tiktok' | 'youtube' | 'other';

export interface Media {
  platform: Platform;
  title: string | null;
  caption: string | null;
  uploader: string | null;
  handle: string | null;
  duration: number | null;
  videoFile: string | null;
  thumbnailFile: string | null;
  subtitles: string | null;
  frames: { file: string; t: number }[];
  /** Seconds where the video cuts to a new shot (often a new exercise). */
  cuts: number[];
  /** Text printed on the video, read per frame by OCR (see ocr.ts). */
  onScreenText?: string | null;
  /** The user filmed or picked this video themselves (no post, caption or creator). */
  ownVideo?: boolean;
  /** The phone streams this post: the server never had the video, only stills the phone sent. */
  streamed?: boolean;
  /** Pictures in the post that aren't part of any video (a photo post, a carousel's photos), in order. */
  photos?: { file: string }[];
  /** A carousel with several videos played one after another: where the second, third… video start. */
  itemStarts?: number[];
  /** Text printed on those pictures, read by OCR. */
  photoText?: string | null;
  /** A streamed post: every still the phone sent (Claude sees some of them), for placing clip edges (edges.ts). */
  allStills?: { file: string; t: number }[];
  /** A streamed post: times of the phone's marks, saved as markFile(i), for placing clip edges (edges.ts). */
  markTimes?: number[];
}

/** What the phone sends for a post it streams: the caption and stills from its own player, never the video. */
export interface StreamedPost {
  platform: Platform;
  caption: string | null;
  title: string | null;
  handle: string | null;
  /** The coach's name as the post's page shows it (Facebook names its owner, with no handle to go by). */
  creator?: string | null;
  duration: number | null;
  /** Stills saved in the job folder, with their times in the video. */
  frames: { file: string; t: number }[];
  /** Times of the marks (see cutsFromMarks), in order; mark i is saved as markFile(i). */
  marks?: number[];
  /** A carousel's photos, saved in the job folder, in post order. */
  photos?: string[];
  /**
   * A carousel with several videos: they play one after another as one timeline (like a downloaded
   * carousel's joined video), and these are the times the second, third… start at: always cuts.
   */
  itemStarts?: number[];
}

/** File names of a streamed post's photos in the job folder. */
export const photoFile = (i: number) => `photo_${String(i).padStart(2, '0')}.jpg`;

/** Where a streamed job keeps the phone's marks until the workout is written. */
export const MARKS_DIR = 'marks';
export const markFile = (i: number) => path.join(MARKS_DIR, `${String(i).padStart(4, '0')}.jpg`);
/** ffmpeg's scene score (0 to 1) above which two marks belong to different shots: the same as for a downloaded video. */
const MARK_SCENE = Number(process.env.MARK_SCENE || 0.3);

/**
 * Where a streamed post's video cuts to a new shot, from its marks: tiny stills the phone took from its
 * own player four times a second (no video ever reaches the server). ffmpeg's scene detection runs on
 * them as on a downloaded video. A cut lies somewhere between two marks, so it's put halfway, an eighth
 * of a second off at most, and clip edges snap to it just the same (clips.ts).
 */
export async function cutsFromMarks(dir: string, times: number[]): Promise<number[]> {
  if (times.length < 3) return [];
  // One mark per "second" of the sequence, so each one's place is its index.
  const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-framerate', '1', '-start_number', '0', '-i', path.join(dir, MARKS_DIR, '%04d.jpg'), '-vf', `select='gt(scene,${MARK_SCENE})',showinfo`, '-f', 'null', '-'], 60_000);
  if (r.code !== 0) return [];
  const cuts: number[] = [];
  for (const m of r.stderr.matchAll(/pts_time:([\d.]+)/g)) {
    const i = Math.round(Number(m[1]));
    if (!(i > 0 && i < times.length)) continue;
    const t = Math.round(((times[i - 1]! + times[i]!) / 2) * 10) / 10;
    // Ignore flashes and fast montage cuts under a second apart, as for a downloaded video.
    if (t > 0.5 && (cuts.length === 0 || t - cuts[cuts.length - 1]! >= 1)) cuts.push(t);
  }
  return cuts;
}

/** Cuts found in the marks plus where carousel videos join, in order; a found cut this close to a join is that join. */
export function joinCuts(found: number[], joins: number[]): number[] {
  const all = [...joins.filter((t) => t > 0).map((t) => Math.round(t * 10) / 10)];
  for (const c of found) if (!all.some((j) => Math.abs(j - c) < 0.6)) all.push(c);
  return [...new Set(all)].sort((a, b) => a - b);
}

/**
 * Seconds between the stills Claude sees inside one shot of a streamed post (every shot gets one at least).
 * One a second, like the phone sends them: at 2 s, a 14 s reel cut every 3 s showed Claude only 5 of its
 * 14 stills, and a whole move went missing (Nick's test, Dec 5). Costs about a cent more for reels under
 * ~40 s; longer ones hit MAX_FRAMES either way.
 */
const STREAM_STILL_EVERY = Number(process.env.STREAM_STILL_EVERY || 1);

/**
 * Which of a streamed post's stills Claude sees. The phone sends one a second; these are picked the way
 * frames are for a downloaded video (frameTimes): at least one per shot, one every STREAM_STILL_EVERY
 * seconds inside longer shots, at most MAX_FRAMES, and when that's more than MAX_FRAMES, the whole
 * budget spread over the shots (budgetTimes). Each time wanted gets the nearest still in its own shot
 * (else the nearest at all).
 */
export function pickStills<F extends { t: number }>(frames: F[], cuts: number[], duration: number | null, max = MAX_FRAMES, every = STREAM_STILL_EVERY): F[] {
  const sorted = [...frames].sort((a, b) => a.t - b.t);
  if (!sorted.length) return sorted;
  const total = duration && duration > 0 ? duration : sorted[sorted.length - 1]!.t + 0.5;
  const all = frameTimes(total, cuts, Number.POSITIVE_INFINITY, every);
  const wanted = all.length <= max ? all : budgetTimes(total, cuts, max);
  if (sorted.length <= wanted.length) return sorted;
  const shotOf = (t: number) => cuts.filter((c) => c <= t).length;
  const chosen = new Set<F>();
  for (const t of wanted) {
    const free = sorted.filter((f) => !chosen.has(f));
    const same = free.filter((f) => shotOf(f.t) === shotOf(t));
    const best = (same.length ? same : free).reduce<F | null>((b, f) => (b === null || Math.abs(f.t - t) < Math.abs(b.t - t) ? f : b), null);
    if (best) chosen.add(best);
  }
  return sorted.filter((f) => chosen.has(f));
}

/**
 * Drops stills that show the same picture as the one Claude already gets: a coach doing 10 reps in one
 * shot makes 10 near-identical stills a second apart. Keeps the first still of every shot, then a still
 * only when the picture has changed by more than `threshold` since the last one kept (mean difference of
 * tiny grey thumbnails, 0..1), or when `maxGap` seconds have passed without one, so a slow change is never
 * missed. `sig` is that thumbnail's grey bytes (same size for every still).
 * Being tested (Dec 8, scripts/stills-test.ts) before imports use it.
 */
export function dropRepeats<F extends { t: number; sig: Uint8Array }>(frames: F[], cuts: number[], threshold = 0.05, maxGap = 4): F[] {
  const shotOf = (t: number) => cuts.filter((c) => c <= t).length;
  const kept: F[] = [];
  for (const f of [...frames].sort((a, b) => a.t - b.t)) {
    const last = kept[kept.length - 1];
    if (!last || shotOf(f.t) !== shotOf(last.t) || f.t - last.t >= maxGap || pictureChange(last.sig, f.sig) > threshold) kept.push(f);
  }
  return kept;
}

/** Mean absolute difference of two grey thumbnails, 0 (same) to 1. */
export function pictureChange(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 1;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / n / 255;
}

/**
 * `max` times for a video whose shots want more stills than that: the middle of every shot first, so each
 * shot is seen, then the rest spread evenly over the whole video. Shrinking every shot's share instead
 * (frameTimes) dropped a 40 s reel cut every 3 s to one still per shot, 14 of a budget of 24. More shots
 * than `max`: an even spread of them.
 */
export function budgetTimes(duration: number, cuts: number[], max: number): number[] {
  const edges = [0, ...cuts.filter((c) => c > 0 && c < duration), duration];
  const mids = edges.slice(1).map((end, i) => (edges[i]! + end) / 2);
  if (mids.length >= max) return frameTimes(duration, cuts, max, duration);
  const spare = max - mids.length;
  const rest = Array.from({ length: spare }, (_, j) => ((j + 0.5) * duration) / spare);
  return [...mids, ...rest].map((t) => Math.round(Math.min(duration - 0.1, t) * 10) / 10);
}

/**
 * A streamed post, read the same way as a downloaded one from what the phone sent: the stills (and the
 * text printed on them), the caption, and the cuts found in its marks. No video, so no speech.
 */
export async function readStreamedPost(post: StreamedPost, dir: string, onStage: (s: 'watching') => void): Promise<Media> {
  onStage('watching');
  const found = post.marks?.length ? await cutsFromMarks(dir, post.marks) : [];
  // Where one carousel video ends and the next starts is a cut for sure.
  const cuts = joinCuts(found, post.itemStarts ?? []);
  const photos = (post.photos ?? []).map((file) => ({ file }));
  // A carousel's photos count toward what Claude sees, so a mixed one costs about the same.
  const frames = pickStills(post.frames, cuts, post.duration, Math.max(8, MAX_FRAMES - photos.length));
  console.log(`[stream] ${post.marks?.length ?? 0} marks, ${cuts.length ? `cuts at ${cuts.join(', ')} s` : 'no cuts'}; Claude sees ${frames.length} of ${post.frames.length} stills${photos.length ? ` and ${photos.length} photos` : ''}`);
  const onScreenText = await readOnScreenText(frames, dir, null);
  const photoText = await readPhotosText(photos.map((p) => p.file), dir);
  return {
    platform: post.platform,
    title: post.title,
    caption: post.caption,
    uploader: post.creator ?? null,
    handle: post.handle,
    duration: post.duration,
    videoFile: null,
    thumbnailFile: null,
    subtitles: null,
    frames,
    cuts,
    onScreenText,
    streamed: true,
    photos,
    itemStarts: post.itemStarts?.length ? post.itemStarts : undefined,
    photoText,
    allStills: post.frames,
    markTimes: post.marks?.length ? post.marks : undefined,
  };
}

const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';
const MAX_FRAMES = Number(process.env.MAX_FRAMES || 24);
const MAX_ITEMS = Number(process.env.MAX_CAROUSEL_ITEMS || 8);
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

export function detectPlatform(url: string): Platform {
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();
  if (/instagram\.com$/.test(host)) return 'instagram';
  if (/tiktok\.com$/.test(host)) return 'tiktok';
  if (/youtube\.com$|youtu\.be$/.test(host)) return 'youtube';
  return 'other';
}

function run(cmd: string, args: string[], timeoutMs = 120_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(e) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/**
 * Width of the video stills Claude sees. 448 px costs about a quarter fewer tokens than 512 and gave the
 * same workouts in a side-by-side test of 15 reels (Dec 8, scripts/stills-test.ts); 384 px changed
 * rounds on some. On-screen text is read (OCR) from the full-size still before this, so it loses nothing.
 */
const CLAUDE_STILL_WIDTH = Number(process.env.CLAUDE_STILL_WIDTH || 448);

/** A video still as Claude gets it: at most CLAUDE_STILL_WIDTH wide, as base64 JPEG. Falls back to the file as is. */
export async function stillForClaude(file: string): Promise<string> {
  const original = () => readFile(file).then((b) => b.toString('base64'));
  if (!(CLAUDE_STILL_WIDTH > 0)) return original();
  return new Promise((resolve) => {
    const child = spawn('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', `scale='min(iw,${CLAUDE_STILL_WIDTH})':-2`, '-q:v', '5', '-f', 'image2', '-c:v', 'mjpeg', '-'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const out: Buffer[] = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.on('error', () => {
      clearTimeout(timer);
      void original().then(resolve);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const jpeg = Buffer.concat(out);
      if (code === 0 && jpeg.length) resolve(jpeg.toString('base64'));
      else void original().then(resolve);
    });
  });
}

/** Downloads the post with yt-dlp; falls back to Open Graph tags (caption + thumbnail) if that fails. */
export async function fetchMedia(url: string, dir: string, onStage: (s: 'fetching' | 'watching') => void): Promise<Media> {
  await assertPublicUrl(url);
  await mkdir(dir, { recursive: true });
  const platform = detectPlatform(url);
  onStage('fetching');

  const cookieArgs = process.env.YTDLP_COOKIES ? ['--cookies', process.env.YTDLP_COOKIES] : [];
  // Carousels (several videos in one post) come back as a playlist: keep up to MAX_ITEMS items.
  const dl = await run(YTDLP, [
    ...cookieArgs,
    '--yes-playlist',
    '--playlist-items', `1-${MAX_ITEMS}`,
    '--no-progress',
    '--print-json',
    '-f', 'b[ext=mp4][height<=720]/bv*[height<=720]+ba/b',
    // Prefer H.264: iPhones can't play VP9 and only newer ones play AV1.
    '-S', 'vcodec:h264,res:720,ext:mp4:m4a',
    '--merge-output-format', 'mp4',
    '--max-filesize', '150M',
    '--write-thumbnail', '--convert-thumbnails', 'jpg',
    '--write-subs', '--write-auto-subs', '--sub-langs', 'en.*,en', '--sub-format', 'vtt',
    '-o', path.join(dir, 'item_%(playlist_index)s.%(ext)s'),
    url,
  ], 300_000);

  const infos = dl.stdout
    .trim()
    .split('\n')
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as Record<string, unknown>];
      } catch {
        return [];
      }
    });
  const files = (await readdir(dir)).sort();
  const items = files.filter((f) => f.startsWith('item_') && f.endsWith('.mp4'));

  if (dl.code === 0 || items.length) {
    const info = infos[0] ?? {};
    const thumbs = files.filter((f) => f.startsWith('item_') && f.endsWith('.jpg'));
    const subtitles = (
      await Promise.all(files.filter((f) => f.endsWith('.vtt')).map(async (f) => vttToText(await readFile(path.join(dir, f), 'utf8'))))
    ).join(' ') || null;
    onStage('watching');
    // One continuous video, so exercise clips and frame timestamps work the same for carousels.
    const video = items.length ? await joinVideos(items.map((f) => path.join(dir, f)), dir) : null;
    const duration = video ? await probeDuration(path.join(dir, video)) : sumDurations(infos);
    const cuts = video ? await sceneCuts(path.join(dir, video)) : [];
    const frames = video ? await extractFrames(path.join(dir, video), duration, dir, cuts) : [];
    // Photo-only carousels: use each item's image as a frame.
    if (!frames.length) for (const t of thumbs.slice(0, MAX_FRAMES)) frames.push({ file: t, t: 0 });
    const onScreenText = await readOnScreenText(frames, dir, video);
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const pick = (k: string) => infos.map((i) => str(i[k])).find(Boolean) ?? null;
    return {
      platform,
      title: pick('title'),
      caption: pick('description'),
      uploader: pick('uploader') ?? pick('channel') ?? pick('creator'),
      // uploader_id is a username on some platforms and a number on others; keep real handles only.
      handle: [info.uploader_id, info.channel, info.uploader].map(str).find((h) => h && isHandle(h)) ?? null,
      duration,
      videoFile: video,
      thumbnailFile: thumbs[0] ?? null,
      subtitles,
      frames,
      cuts,
      onScreenText,
    };
  }

  console.warn(`[media] yt-dlp failed (${dl.code}): ${dl.stderr.slice(-400)}`);
  return fetchOpenGraph(url, dir, platform);
}

/** Video formats a phone records or keeps in its library. */
export const UPLOAD_EXTENSIONS = ['.mp4', '.mov', '.m4v', '.3gp', '.webm'];

/**
 * A video the user recorded in the app or picked from their library: made playable as video.mp4,
 * then read the same way as a downloaded reel (shots, frames, on-screen text), plus what they say
 * in it, transcribed with our own Whisper model (see transcribe.ts).
 */
export async function readUploadedVideo(file: string, dir: string, onStage: (s: 'fetching' | 'watching' | 'reading') => void): Promise<Media> {
  onStage('fetching');
  const out = path.join(dir, 'video.mp4');
  // Phones save .mov (often HEVC): one MP4 with the index at the front plays everywhere.
  const remux = await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', out], 120_000);
  if (remux.code !== 0) throw new Error("Couldn't read that video. Try recording it again or pick another one.");
  await ensurePlayable(out);
  const duration = await probeDuration(out);
  if (!duration) throw new Error('That video seems to be empty.');
  onStage('reading');
  const subtitles = await transcribe(out, dir);
  onStage('watching');
  const cuts = await sceneCuts(out);
  const frames = await extractFrames(out, duration, dir, cuts);
  const thumb = await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', Math.min(1, duration / 2).toFixed(2), '-i', out, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '4', path.join(dir, 'thumb.jpg')], 30_000);
  const onScreenText = await readOnScreenText(frames, dir, 'video.mp4');
  return {
    platform: 'other',
    title: null,
    caption: null,
    uploader: null,
    handle: null,
    duration,
    videoFile: 'video.mp4',
    thumbnailFile: thumb.code === 0 ? 'thumb.jpg' : null,
    subtitles,
    frames,
    cuts,
    onScreenText,
    ownVideo: true,
  };
}

async function fetchOpenGraph(url: string, dir: string, platform: Platform): Promise<Media> {
  const res = await safeFetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' } });
  if (!res.ok) throw new Error(`Couldn't open the link (${res.status}). Is the post public?`);
  const html = await res.text();
  const meta = (prop: string) =>
    html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i'))?.[1] ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, 'i'))?.[1] ??
    null;
  const decode = (s: string | null) =>
    s?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))) ?? null;

  let thumbnailFile: string | null = null;
  const image = decode(meta('og:image'));
  if (image) {
    try {
      const img = await safeFetch(image, { headers: { 'User-Agent': UA } });
      // Only keep real images, never arbitrary responses.
      if (!img.headers.get('content-type')?.startsWith('image/')) throw new Error('not an image');
      if (img.ok) {
        await writeFile(path.join(dir, 'thumb.jpg'), Buffer.from(await img.arrayBuffer()));
        thumbnailFile = 'thumb.jpg';
      }
    } catch {}
  }
  const caption = decode(meta('og:description')) ?? decode(meta('description'));
  const title = decode(meta('og:title'));
  const byline = title?.match(/^(.*?)\s*\(@([A-Za-z0-9._]+)\)/) ?? caption?.match(/^(?:[\d.,KkMm]+ likes?, [\d.,KkMm]+ comments? - )?([A-Za-z0-9._]+) on /) ?? null;
  if (!caption && !title) throw new Error("Couldn't read this post. It may be private, or the platform blocked the download.");
  return {
    platform,
    title,
    caption,
    uploader: byline?.[2] ? byline[1]?.trim() || null : null,
    handle: byline?.[2] ?? byline?.[1] ?? null,
    duration: null,
    videoFile: null,
    thumbnailFile,
    subtitles: null,
    frames: thumbnailFile ? [{ file: thumbnailFile, t: 0 }] : [],
    cuts: [],
  };
}

export function isHandle(s: string): boolean {
  const h = s.replace(/^@/, '');
  return /^[A-Za-z0-9._]{2,30}$/.test(h) && !/^\d+$/.test(h) && !/^UC[A-Za-z0-9_-]{20,}$/.test(h);
}

const PROFILE_URL: Partial<Record<Platform, (h: string) => string>> = {
  instagram: (h) => `https://www.instagram.com/${h}/`,
  tiktok: (h) => `https://www.tiktok.com/@${h}`,
  youtube: (h) => `https://www.youtube.com/@${h}`,
};

/**
 * Best effort: the coach's profile picture is the og:image of their public profile page.
 * Saved as avatar.jpg next to the job's other media. Returns null when anything fails.
 */
export async function fetchAvatar(platform: Platform, handle: string | null, dir: string): Promise<string | null> {
  const h = handle?.replace(/^@/, '');
  const profile = h && isHandle(h) ? PROFILE_URL[platform]?.(h) : undefined;
  if (!profile) return null;
  try {
    const res = await safeFetch(profile, { headers: { 'User-Agent': UA, Accept: 'text/html' } });
    if (!res.ok) return null;
    const html = await res.text();
    const image =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
    if (!image) return null;
    const img = await safeFetch(image.replace(/&amp;/g, '&'), { headers: { 'User-Agent': UA } });
    if (!img.ok || !img.headers.get('content-type')?.startsWith('image/')) return null;
    await writeFile(path.join(dir, 'avatar.jpg'), Buffer.from(await img.arrayBuffer()));
    return 'avatar.jpg';
  } catch {
    return null;
  }
}

function sumDurations(infos: Record<string, unknown>[]): number | null {
  const total = infos.reduce((a, i) => a + (typeof i.duration === 'number' ? i.duration : 0), 0);
  return total > 0 ? total : null;
}

async function probeDuration(file: string): Promise<number | null> {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], 30_000);
  const d = Number(r.stdout.trim());
  return r.code === 0 && d > 0 ? d : null;
}

/**
 * One item: rename to video.mp4. Several (a carousel): scale/pad to one 720x1280 portrait
 * canvas and concatenate. Audio is dropped because items may not all have it.
 */
export async function joinVideos(files: string[], dir: string): Promise<string | null> {
  const out = path.join(dir, 'video.mp4');
  if (files.length === 1) {
    await rename(files[0]!, out);
    await ensurePlayable(out);
    return 'video.mp4';
  }
  const filters = files.map((_, i) => `[${i}:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}]`);
  const concat = `${files.map((_, i) => `[v${i}]`).join('')}concat=n=${files.length}:v=1:a=0[v]`;
  const r = await run('ffmpeg', [
    '-y', '-loglevel', 'error',
    ...files.flatMap((f) => ['-i', f]),
    '-filter_complex', [...filters, concat].join(';'),
    '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-movflags', '+faststart',
    out,
  ], 300_000);
  if (r.code === 0) return 'video.mp4';
  console.warn(`[media] joining carousel failed: ${r.stderr.slice(-300)}`);
  await rename(files[0]!, out);
  return 'video.mp4';
}

const FRAME_EVERY = Number(process.env.FRAME_EVERY_SEC || 3);
// Frame width in pixels. Image tokens grow with area: 512 is about 600 tokens a frame, 384 about 340.
const FRAME_WIDTH = Number(process.env.FRAME_WIDTH || 512);

/**
 * Where the video cuts to a new shot, found locally with ffmpeg's scene detection on a tiny copy
 * of the picture. Reels usually cut once per exercise, so these give Claude exact clip edges.
 */
export async function sceneCuts(video: string): Promise<number[]> {
  const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-an', '-vf', "scale=160:-2,select='gt(scene,0.3)',showinfo", '-f', 'null', '-'], 120_000);
  if (r.code !== 0) return [];
  const cuts: number[] = [];
  for (const m of r.stderr.matchAll(/pts_time:([\d.]+)/g)) {
    const t = Math.round(Number(m[1]) * 10) / 10;
    // Ignore flashes and fast montage cuts under a second apart.
    if (t > 0.5 && (cuts.length === 0 || t - cuts[cuts.length - 1]! >= 1)) cuts.push(t);
  }
  return cuts;
}

/**
 * When to grab frames: at least one per shot (between cuts), one every FRAME_EVERY seconds in
 * longer shots, at most MAX_FRAMES. A shot that repeats the same move doesn't need a frame every
 * 2 seconds, so this sends fewer images than evenly spaced frames for the same coverage.
 */
export function frameTimes(duration: number, cuts: number[], max = MAX_FRAMES, every = FRAME_EVERY): number[] {
  const edges = [0, ...cuts.filter((c) => c > 0 && c < duration), duration];
  const shots = edges.slice(1).map((end, i) => ({ start: edges[i]!, end }));
  const plan = (step: number) =>
    shots.flatMap(({ start, end }) => {
      const n = Math.max(1, Math.floor((end - start) / step));
      return Array.from({ length: n }, (_, i) => start + ((i + 0.5) * (end - start)) / n);
    });
  let step = every;
  let times = plan(step);
  while (times.length > max && step < duration) times = plan((step *= 1.25));
  // More shots than frames allowed: keep an even spread of them.
  if (times.length > max) times = Array.from({ length: max }, (_, i) => times[Math.floor(((i + 0.5) * times.length) / max)]!);
  // Very short videos still get a few frames.
  if (times.length < 4) times = Array.from({ length: 4 }, (_, i) => ((i + 0.5) * duration) / 4);
  return times.map((t) => Math.round(Math.min(duration - 0.1, t) * 10) / 10);
}

/** Downscaled frames at the times above, with their timestamps, for Claude to "watch" the video. */
export async function extractFrames(video: string, duration: number | null, dir: string, cuts: number[] = []): Promise<{ file: string; t: number }[]> {
  const total = duration && duration > 0 ? duration : 60;
  const frames: { file: string; t: number }[] = [];
  const times = frameTimes(total, cuts);
  await Promise.all(
    times.map(async (t, i) => {
      const file = `frame_${String(i).padStart(3, '0')}.jpg`;
      const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t.toFixed(2), '-i', video, '-frames:v', '1', '-vf', `scale=${FRAME_WIDTH}:-2`, '-q:v', '5', path.join(dir, file)], 30_000);
      if (r.code === 0) frames.push({ file, t });
    }),
  );
  return frames.sort((a, b) => a.t - b.t);
}

export function vttToText(vtt: string): string {
  const lines = vtt
    .split('\n')
    .filter((l) => l && !l.startsWith('WEBVTT') && !l.includes('-->') && !/^\d+$/.test(l.trim()) && !/^(Kind|Language):/.test(l))
    .map((l) => l.replace(/<[^>]+>/g, '').trim())
    .filter(Boolean);
  // Auto-captions repeat lines; keep the first of each run.
  return lines.filter((l, i) => l !== lines[i - 1]).join(' ').slice(0, 8000);
}

/** The first video stream's codec name ("h264", "vp9", "av1", "hevc"), or null. */
export async function videoCodec(file: string): Promise<string | null> {
  const r = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'default=nw=1:nk=1', file], 30_000);
  return r.code === 0 ? r.stdout.trim() || null : null;
}

/**
 * Re-encodes a video to H.264 + AAC with the index at the front when it isn't already H.264,
 * so it plays in every iPhone and Android video player. Leaves the file alone if that fails.
 */
export async function ensurePlayable(file: string): Promise<boolean> {
  const codec = await videoCodec(file);
  if (!codec || codec === 'h264') return false;
  const tmp = `${file}.h264.mp4`;
  const r = await run('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', file,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p',
    '-vf', "scale='min(720,iw)':-2",
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
    tmp,
  ], 300_000);
  if (r.code !== 0) {
    console.warn(`[media] re-encoding ${codec} to H.264 failed: ${r.stderr.slice(-300)}`);
    return false;
  }
  await rename(tmp, file);
  console.log(`[media] re-encoded ${codec} video to H.264`);
  return true;
}
