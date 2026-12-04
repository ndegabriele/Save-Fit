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

/** Where the player is now: its last report, moved on by the time since while it plays. */
export function playerTime(c: { t: number; at: number; playing: boolean }, now: number): number {
  return c.playing ? c.t + Math.max(0, now - c.at) / 1000 : c.t;
}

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

/** "29 stills and 118 marks over 0:29 of 0:31, to the end; marks 1.9 to 3.4 KB (the empty box 0.8 KB)" */
export function shotsLine(p: { frames: number; marks: number; reached: number; duration: number; why: string; markBytes: number[]; emptyBytes: number }): string {
  const sorted = [...p.markBytes].sort((a, b) => a - b);
  const sizes = sorted.length ? `marks ${kb(sorted[0]!)} to ${kb(sorted[sorted.length - 1]!)}, middle ${kb(sorted[Math.floor(sorted.length / 2)]!)}` : 'no marks';
  return `${p.frames} stills and ${p.marks} marks over ${clock(p.reached)} of ${p.duration ? clock(p.duration) : 'unknown'}, ${p.why}; ${sizes} (the empty box ${kb(p.emptyBytes)})`;
}
