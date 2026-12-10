/**
 * Clip edges, tidied locally after Claude answers (free, no extra tokens).
 *
 * Claude picks each exercise's clip from frames a few seconds apart, so an edge can land a second
 * or two into the neighbouring move. ffmpeg's scene cuts are exact, so:
 *  1. an edge near a cut moves onto it (a cut is almost always where one move ends);
 *  2. an edge between a frame of the other move and a cut moves onto that cut;
 *  3. edges on a cut sit a frame inside it, so the player never shows the other shot;
 *  4. clips of different moves never overlap: an earlier clip ends where the next one starts.
 */

/** An edge this close inside a cut moves onto it (trimming the sliver of the other shot). */
const SNAP_SEC = 1.2;
/** An edge this close outside a cut moves out to it (Claude's frames rarely land on the cut). */
const SNAP_OUT_SEC = 0.6;
/** How far inside a cut a clip starts and ends, so neither shot's edge frame shows. */
const INSET_SEC = 0.12;
/** Clips shorter than this after tidying are dropped (null) rather than flash by. */
const MIN_CLIP_SEC = 0.8;

type ClipFields = { name: string; clipStartSec?: number | null; clipEndSec?: number | null };
type Plan<E extends ClipFields> = { blocks: { exercises: E[] }[] };
export type ClipMedia = { duration: number | null; cuts: number[]; frames: { t: number }[] };

const round = (t: number) => Math.round(t * 100) / 100;

/**
 * The cut nearest to t that it should snap to. Inward (into the clip) reaches further than
 * outward, because a little too short is fine and a little of the next move is not.
 * inward = +1 for start edges (cuts after t), -1 for end edges (cuts before t).
 */
function nearestCut(t: number, cuts: number[], inward: 1 | -1): number | null {
  let best: number | null = null;
  for (const c of cuts) {
    const d = (c - t) * inward; // > 0: inside the clip
    if (d > SNAP_SEC || d < -SNAP_OUT_SEC) continue;
    if (best === null || Math.abs(c - t) < Math.abs(best - t)) best = c;
  }
  return best;
}

/**
 * The cut between t and the frame before it (start edges) or after it (end edges). Claude saw the
 * move at t but not one frame further out, so a cut in that gap is where the move begins or ends.
 */
function cutInGap(t: number, cuts: number[], frames: number[], dir: -1 | 1): number | null {
  const outer = dir < 0 ? [...frames].reverse().find((f) => f < t - 0.05) : frames.find((f) => f > t + 0.05);
  if (outer == null) return null;
  const inGap = cuts.filter((c) => (dir < 0 ? c > outer && c <= t : c >= t && c < outer));
  if (!inGap.length) return null;
  // The cut nearest to t: the shot t belongs to starts (or ends) there.
  return dir < 0 ? inGap[inGap.length - 1]! : inGap[0]!;
}

export function refineClip(start: number, end: number, media: ClipMedia): { start: number; end: number } | null {
  const duration = media.duration ?? Infinity;
  const cuts = [...media.cuts].sort((a, b) => a - b);
  const frames = media.frames.map((f) => f.t).sort((a, b) => a - b);
  let s = Math.max(0, start);
  let e = Math.min(duration, end);
  // One frame showed the move (a fast flow, frames seconds apart): the move runs from halfway to the frame
  // before to halfway to the frame after, as far as Claude can tell. edges.ts then places those edges.
  if (e - s < MIN_CLIP_SEC && e >= s) {
    const before = [...frames].reverse().find((f) => f < s - 0.05);
    const after = frames.find((f) => f > e + 0.05);
    s = before != null ? Math.max(before + 0.1, (before + s) / 2) : Math.max(0, s - 1);
    e = after != null ? Math.min(after - 0.1, (e + after) / 2) : Math.min(duration, e + 1);
    start = s;
    end = e;
  }
  if (!(e > s)) return null;

  const sCut = nearestCut(s, cuts, 1) ?? cutInGap(s, cuts, frames, -1);
  const eCut = nearestCut(e, cuts.filter((c) => c !== sCut), -1) ?? cutInGap(e, cuts, frames, 1);
  if (sCut != null) s = sCut + INSET_SEC;
  if (eCut != null) e = eCut - INSET_SEC;
  // A clip that still spans a cut right after its start or right before its end holds a sliver of
  // another shot: trim it off.
  for (const c of cuts) {
    if (c > s && c - s < SNAP_SEC && e - c > MIN_CLIP_SEC) s = c + INSET_SEC;
    if (c < e && e - c < SNAP_SEC && c - s > MIN_CLIP_SEC) e = c - INSET_SEC;
  }
  if (e - s < MIN_CLIP_SEC) return start < end && end - start >= MIN_CLIP_SEC ? { start: round(start), end: round(end) } : null;
  return { start: round(s), end: round(e) };
}

/** Tidies every exercise's clip in place of the plan (returns a new plan). */
export function refineClips<E extends ClipFields, P extends Plan<E>>(plan: P, media: ClipMedia): P {
  const blocks = plan.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((ex) => {
      if (ex.clipStartSec == null || ex.clipEndSec == null) return ex;
      const clip = refineClip(ex.clipStartSec, ex.clipEndSec, media);
      return { ...ex, clipStartSec: clip?.start ?? null, clipEndSec: clip?.end ?? null };
    }),
  }));

  // Different moves never share footage: end each clip where the next different move's clip starts.
  const all = blocks.flatMap((b) => b.exercises).filter((e) => e.clipStartSec != null && e.clipEndSec != null);
  const key = (n: string) => n.trim().toLowerCase();
  const fixed = new Map<E, number>();
  for (const ex of all) {
    for (const other of all) {
      if (key(other.name) === key(ex.name)) continue;
      const os = other.clipStartSec!;
      const end = fixed.get(ex) ?? ex.clipEndSec!;
      if (os > ex.clipStartSec! && os < end && os - ex.clipStartSec! >= MIN_CLIP_SEC) fixed.set(ex, os - INSET_SEC);
    }
  }
  return {
    ...plan,
    blocks: blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => (fixed.has(e) ? { ...e, clipEndSec: round(fixed.get(e)!) } : e)) })),
  } as P;
}
