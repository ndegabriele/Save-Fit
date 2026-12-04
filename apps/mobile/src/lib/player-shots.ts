/**
 * Stills from an official player (TikTok's, YouTube's): those players never hand the app their video, so
 * while one plays the video once, muted, the phone snapshots what it shows. Marks (tiny snapshots, four a
 * second) let the server find the camera cuts, and stills (about one a second) are what Claude reads, as
 * for a reel in our own player. The snapshots themselves are taken in components/workout/player-stills.
 */

/** A mark about every quarter second, as our own player's are. */
export const MARK_EVERY_MS = 250;
/** A still about once a second. */
export const FRAME_EVERY_S = 1;
/** How wide a mark is, and a still, in pixels (as for our own player). */
export const MARK_W = 64;
export const FRAME_W = 512;
/** The longest a video is played for its stills: a longer one is imported from what it showed by then. */
export const SHOTS_LIMIT_MS = 120_000;
/** The most stills and marks sent (the server takes 40 stills and 400 marks). */
export const MAX_FRAMES = 40;
export const MAX_MARKS = 240;
/**
 * How fast each player plays the video for its stills. YouTube's documented player goes up to twice
 * normal speed (its API rounds anything faster down to that). TikTok's player has no speed of its own: our
 * helper inside it plays its video faster (iOS; elsewhere it stays at normal speed, and says so).
 */
export const SHOTS_RATE: Record<'tiktok' | 'youtube', number> = { tiktok: 4, youtube: 2 };
/** The speeds the Streaming test offers for TikTok's stills, to compare. */
export const TIKTOK_RATES = [1, 2, 4, 8] as const;
/** Never snapshot more often than this, whatever the speed: each one holds up the phone's screen a moment. */
export const MIN_SNAP_MS = 100;

/** How far apart, in seconds of video, marks and stills are taken: further apart in a long video. */
export function shotSpacing(duration: number): { mark: number; frame: number } {
  if (!(duration > 0)) return { mark: MARK_EVERY_MS / 1000, frame: FRAME_EVERY_S };
  return { mark: Math.max(MARK_EVERY_MS / 1000, duration / MAX_MARKS), frame: Math.max(FRAME_EVERY_S, duration / MAX_FRAMES) };
}

/** At most `max` of the items, spread evenly from the first to the last. */
export function thinned<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  if (max <= 1) return items.slice(0, Math.max(0, max));
  return Array.from({ length: max }, (_, i) => items[Math.round((i * (items.length - 1)) / (max - 1))]!);
}

/**
 * The most the clock moves on past the player's last report, in seconds of video: a video that stalls
 * while loading (it says it plays, but doesn't move) never runs far ahead of what it shows.
 */
export const MAX_AHEAD_S = 1;

/** Where the player is now: its last report, moved on by the time since while it plays, at its speed. */
export function playerTime(c: { t: number; at: number; playing: boolean; r?: number }, now: number): number {
  return c.playing ? c.t + Math.min(MAX_AHEAD_S, ((c.r ?? 1) * Math.max(0, now - c.at)) / 1000) : c.t;
}

/** How long to wait, in real time, for the next mark: marks are spaced in video time, so a faster video waits less. */
export const markWaitMs = (spacing: number, rate: number) => Math.max(MIN_SNAP_MS, (spacing * 1000) / Math.max(1, rate));

/**
 * Whether the snapshots show nothing: iOS may draw a web page's video black. A snapshot of nothing
 * weighs about what one of the empty box did, while a video's weigh more.
 */
export function looksBlank(markBytes: number[], emptyBytes: number): boolean {
  if (!markBytes.length) return true;
  const near = markBytes.filter((b) => b <= emptyBytes * 1.3).length;
  return near / markBytes.length >= 0.8;
}

/** The size to ask a snapshot of a box (in points) for, so it comes out `px` pixels wide. */
export function snapSize(box: { width: number; height: number }, px: number, scale: number): { width: number; height: number } {
  const width = px / scale;
  return { width, height: (width * box.height) / box.width };
}

/** "1.2 KB" */
const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

/** "0:07" */
const clock = (t: number) => {
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * "29 stills and 118 marks over 0:29 of 0:31 at 2×, to the end, in 15.1 s (1.9× in fact); a snapshot took
 * 35 ms; marks 1.9 to 3.4 KB (the empty box 0.8 KB)". How long a snapshot takes on the phone is what limits
 * the speed, and how fast the video really went (its time over the time the snapshots took) shows whether
 * the player kept to the speed it said.
 */
export function shotsLine(p: { frames: number; marks: number; reached: number; duration: number; rate: number; why: string; snapMs: number; markBytes: number[]; emptyBytes: number; loopMs?: number; startT?: number }): string {
  const sorted = [...p.markBytes].sort((a, b) => a - b);
  const sizes = sorted.length ? `marks ${kb(sorted[0]!)} to ${kb(sorted[sorted.length - 1]!)}, middle ${kb(sorted[Math.floor(sorted.length / 2)]!)}` : 'no marks';
  const speed = Math.abs(p.rate - 1) < 0.01 ? '' : ` at ${Math.round(p.rate * 100) / 100}×`;
  const took = p.loopMs && p.loopMs > 0 ? `, in ${(p.loopMs / 1000).toFixed(1)} s (${((p.reached - (p.startT ?? 0)) / (p.loopMs / 1000)).toFixed(1)}× in fact)` : '';
  return `${p.frames} stills and ${p.marks} marks over ${clock(p.reached)} of ${p.duration ? clock(p.duration) : 'unknown'}${speed}, ${p.why}${took}; a snapshot took ${Math.round(p.snapMs)} ms; ${sizes} (the empty box ${kb(p.emptyBytes)})`;
}

/** Where a move's card still sits in its clip: a moment in, past a cut at its start (as useClipPosters takes it). */
export const posterTime = (clip: { start: number; end: number }) => Math.min(clip.start + 0.4, (clip.start + clip.end) / 2);

/**
 * Which of an import's stills a move's card keeps: the one nearest its poster moment, from inside the clip
 * when any is; null when none is within 2 s (the stills stopped short of it).
 */
export function stillForClip<T extends { t: number }>(stills: readonly T[], clip: { start: number; end: number }): T | null {
  const want = posterTime(clip);
  const inside = stills.filter((s) => s.t >= clip.start && s.t <= clip.end);
  let best: T | null = null;
  for (const s of inside.length ? inside : stills) if (!best || Math.abs(s.t - want) < Math.abs(best.t - want)) best = s;
  return best && Math.abs(best.t - want) <= 2 ? best : null;
}
