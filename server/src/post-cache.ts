import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The shared post cache: a public post turned into a workout once is the same workout for the next
 * person who saves it, so the AI runs once per post, not once per user. Coaches' reels are shared by
 * many people, so at scale this is the biggest saving that changes nothing about quality (every user
 * of a post gets the same answer, which is also more consistent than asking again).
 *
 * Keyed by the post itself (platform + post id, no share tracking) and a version of the prompt and
 * model, so changing either starts a fresh cache. Holds only what came from the public post: never a
 * user's own video, never their notes, nothing about who imported it. One small JSON file per post in
 * DATA_DIR/post-cache. POST_CACHE=off turns it off; POST_CACHE_DAYS (default 60) is how long an
 * answer is reused before the post is read again.
 */

export interface CachedInput {
  /** Video stills the answer was made from. */
  frames: number;
  /** Carousel photos the answer was made from. */
  photos: number;
  /** Whether the post's caption was there. */
  caption: boolean;
}

export interface CacheEntry<T> {
  key: string;
  version: string;
  savedAt: number;
  input: CachedInput;
  workout: T;
}

const enabled = () => process.env.POST_CACHE !== 'off';
const maxAgeMs = () => Number(process.env.POST_CACHE_DAYS || 60) * 86_400_000;

/**
 * One key per post, whatever link the user shared it with: Instagram /reel/X, /reels/X, /p/X and
 * /tv/X are one post; YouTube Shorts and watch links are one video; TikTok is the video id.
 * Null for anything that isn't a link to a post.
 */
export function postKey(url: string | null): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  if (host === 'instagram.com') {
    const i = parts.findIndex((p) => ['p', 'reel', 'reels', 'tv'].includes(p.toLowerCase()));
    return i >= 0 && parts[i + 1] ? `instagram:${parts[i + 1]}` : null;
  }
  if (host === 'tiktok.com') {
    const i = parts.findIndex((p) => p === 'video' || p === 'photo');
    return i >= 0 && parts[i + 1] ? `tiktok:${parts[i + 1]}` : null;
  }
  if (host === 'youtube.com') {
    const id = u.searchParams.get('v') ?? (parts[0] === 'shorts' ? parts[1] : null);
    return id ? `youtube:${id}` : null;
  }
  if (host === 'youtu.be') return parts[0] ? `youtube:${parts[0]}` : null;
  // Facebook and the rest: host and path, lower case, without trailing slash, plus the query values
  // that name the post (watch?v=, story.php?story_fbid=&id=). Other query parts are share tracking.
  const ids = ['v', 'story_fbid', 'fbid', 'id'].flatMap((k) => (u.searchParams.get(k) ? [`${k}=${u.searchParams.get(k)}`] : []));
  if (!parts.length) return null;
  // A page that needs its query to say which post it is, without it, can't be told apart: no key.
  if (!ids.length && ['watch', 'story.php', 'permalink.php', 'photo.php', 'photo', 'video.php'].includes(parts.at(-1)!.toLowerCase())) return null;
  return `${host}/${parts.join('/').toLowerCase()}${ids.length ? `?${ids.join('&')}` : ''}`;
}

/** Notes count as none when they're only the post's link again (share sheets often send it). */
export function hasOwnNotes(text: string | null): boolean {
  return Boolean(text && text.replace(/https?:\/\/\S+/g, '').trim());
}

const fileOf = (dataDir: string, key: string) => path.join(dataDir, 'post-cache', `${createHash('sha256').update(key).digest('hex').slice(0, 32)}.json`);

/**
 * The saved answer for this post, when there is one from the same prompt and model, young enough,
 * and made from at least as much of the post as this request has. A request that sees more of the
 * post (more stills, photos that were missing, a caption) runs again and replaces it, so one poor
 * first read (a login wall, a half-loaded carousel) doesn't stick.
 */
export async function readCached<T>(dataDir: string, key: string, version: string, input: CachedInput, now = Date.now()): Promise<T | null> {
  if (!enabled()) return null;
  try {
    const entry = JSON.parse(await readFile(fileOf(dataDir, key), 'utf8')) as CacheEntry<T>;
    if (entry.key !== key || entry.version !== version) return null;
    if (now - entry.savedAt > maxAgeMs()) return null;
    return richerThan(input, entry.input) ? null : entry.workout;
  } catch {
    return null;
  }
}

export async function writeCached<T>(dataDir: string, key: string, version: string, input: CachedInput, workout: T, now = Date.now()): Promise<void> {
  if (!enabled()) return;
  const file = fileOf(dataDir, key);
  await mkdir(path.dirname(file), { recursive: true });
  const entry: CacheEntry<T> = { key, version, savedAt: now, input, workout };
  const tmp = `${file}.${process.pid}.${now}.tmp`;
  await writeFile(tmp, JSON.stringify(entry));
  await rename(tmp, file);
}

const richerThan = (a: CachedInput, b: CachedInput) => a.frames > b.frames || a.photos > b.photos || (a.caption && !b.caption);

/**
 * Imports of the same post running at the same time share one AI call, unless the later one sees
 * more of the post than the one running: then it runs on its own (and its answer is the one kept).
 */
const inFlight = new Map<string, { input: CachedInput; promise: Promise<unknown> }>();

export function shareInFlight<T>(key: string, input: CachedInput, run: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key);
  if (running && !richerThan(input, running.input)) return running.promise as Promise<T>;
  const promise = run().finally(() => {
    if (inFlight.get(key)?.promise === promise) inFlight.delete(key);
  });
  inFlight.set(key, { input, promise });
  return promise;
}
