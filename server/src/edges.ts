import type Anthropic from '@anthropic-ai/sdk';
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { MARKS_DIR, pictureChange, type Media } from './media.ts';

/**
 * Clip edges inside one take (no camera cut to snap to, see clips.ts), placed more exactly after the main
 * model answers. The main model picks edges from stills a second or more apart (about 2 s in a 45 s
 * reel), so a clip can start late, stop early, or hold the start of the next move. Two steps:
 *  1. "check" (small model): for each such edge, every still near it, including those the main model
 *     never saw, and one question: which still is the last of the move before / the first of the next?
 *  2. "marks" (free): between those two stills, the phone's marks (tiny pictures, four a second) say when
 *     the picture stops looking like the one move and starts looking like the other.
 * Nothing is kept: it reads only what the import already has, before the job folder is cleared.
 *
 * CLIP_EDGES = check (both steps, the default) | marks (step 2 only, from the main model's edges) | off.
 */
export type EdgeMode = 'check' | 'marks' | 'off';
export const EDGE_MODE: EdgeMode = (['check', 'marks', 'off'] as const).find((m) => m === process.env.CLIP_EDGES) ?? 'check';

/** An edge this close to a cut (either side, as clips.ts leaves it) is a cut edge: already exact. */
const ON_CUT_SEC = 0.3;
/** A move's end and the next move's start this close are one boundary between them. */
const PAIR_GAP_SEC = 4;
/** Seconds of stills looked at beyond an edge, toward the other move and into this one. */
const OUTSIDE_SEC = 3;
const INSIDE_SEC = 1.5;
/** At most this many stills per edge, and in all (the small model's tokens). */
const MAX_PER_EDGE = 8;
const MAX_STILLS = 64;
/** How wide the stills the small model sees are: enough to tell two moves apart. */
const CHECK_WIDTH = 384;
/** No edge moves further than this from the main model's: a larger move is more likely a mistake. */
const MAX_SHIFT_SEC = 3;
/** Shortest clip kept after moving its edges. */
const MIN_CLIP_SEC = 0.8;
/** Marks are compared as grey pictures this size. */
const MARK_W = 24;
const MARK_H = 40;

export interface Clip {
  name: string;
  start: number;
  end: number;
}

/** One edge to place: between two moves (both sides), or a lone start or end. */
export interface Edge {
  id: number;
  before: Clip | null;
  after: Clip | null;
  /** Times the stills for it are taken between. */
  from: number;
  to: number;
}

export interface Mark {
  t: number;
  px: Uint8Array;
}

const round = (t: number) => Math.round(t * 100) / 100;

/** Each different clip once (rounds repeat a move with the same clip), in time order. */
export function uniqueClips(plan: { blocks: { exercises: { name: string; clipStartSec?: number | null; clipEndSec?: number | null }[] }[] }): Clip[] {
  const seen = new Map<string, Clip>();
  for (const e of plan.blocks.flatMap((b) => b.exercises)) {
    if (e.clipStartSec == null || e.clipEndSec == null || !(e.clipEndSec > e.clipStartSec)) continue;
    const key = `${e.name.trim().toLowerCase()}|${e.clipStartSec}|${e.clipEndSec}`;
    if (!seen.has(key)) seen.set(key, { name: e.name, start: e.clipStartSec, end: e.clipEndSec });
  }
  return [...seen.values()].sort((a, b) => a.start - b.start);
}

/**
 * The edges inside a take: not on a cut, not at the video's very start or end. A move's end and the next
 * different move's start a few seconds apart, with no cut between, are one boundary.
 */
export function findEdges(clips: Clip[], cuts: number[], duration: number | null): Edge[] {
  const end = duration ?? Infinity;
  const onCut = (t: number) => cuts.some((c) => Math.abs(c - t) <= ON_CUT_SEC);
  const freeStart = (c: Clip) => c.start > ON_CUT_SEC && !onCut(c.start);
  const freeEnd = (c: Clip) => c.end < end - ON_CUT_SEC && !onCut(c.end);
  const edges: Edge[] = [];
  // Clips whose end (or start) is already part of a boundary.
  const endPaired = new Set<Clip>();
  const startPaired = new Set<Clip>();
  const add = (before: Clip | null, after: Clip | null) => {
    const from = Math.max(0, before ? before.end - INSIDE_SEC : after!.start - OUTSIDE_SEC);
    const to = Math.min(end, after ? after.start + INSIDE_SEC : before!.end + OUTSIDE_SEC);
    edges.push({ id: edges.length + 1, before, after, from: round(from), to: round(to) });
  };
  for (let i = 0; i + 1 < clips.length; i++) {
    const a = clips[i]!;
    const b = clips[i + 1]!;
    if (a.name.trim().toLowerCase() === b.name.trim().toLowerCase()) continue;
    const gap = b.start - a.end;
    const cutBetween = cuts.some((c) => c > a.end - ON_CUT_SEC && c < b.start + ON_CUT_SEC);
    if (gap > -1 && gap <= PAIR_GAP_SEC && !cutBetween && freeEnd(a) && freeStart(b)) {
      add(a, b);
      endPaired.add(a);
      startPaired.add(b);
    }
  }
  for (const c of clips) {
    if (!startPaired.has(c) && freeStart(c)) add(null, c);
    if (!endPaired.has(c) && freeEnd(c)) add(c, null);
  }
  return edges.sort((x, y) => x.from - y.from).map((e, i) => ({ ...e, id: i + 1 }));
}

/** The still times each edge shows the small model: every still in its span, at most MAX_PER_EDGE, MAX_STILLS in all. */
export function stillsForEdges(edges: Edge[], times: number[]): Map<number, number[]> {
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  const out = new Map<number, number[]>();
  let total = 0;
  for (const e of edges) {
    let near = sorted.filter((t) => t >= e.from && t <= e.to);
    if (near.length > MAX_PER_EDGE) near = Array.from({ length: MAX_PER_EDGE }, (_, i) => near[Math.round((i * (near.length - 1)) / (MAX_PER_EDGE - 1))]!);
    if (near.length < 2 || total + near.length > MAX_STILLS) continue;
    total += near.length;
    out.set(e.id, near);
  }
  return out;
}

/**
 * Where, between a still of the move before (tA) and one of the move after (tB), the picture changes
 * from one to the other. The move before ends at its last mark that clearly looks like it, the move after
 * starts at its first, and marks that look like neither (a rest, a setup) stay out of both clips.
 * Null without marks to tell.
 */
export function splitByMarks(marks: Mark[], tA: number, tB: number): { end: number; start: number } | null {
  if (!(tB > tA) || !marks.length) return null;
  const nearest = (t: number) => marks.reduce((b, m) => (Math.abs(m.t - t) < Math.abs(b.t - t) ? m : b));
  const a = nearest(tA);
  const b = nearest(tB);
  if (a === b || Math.abs(a.t - tA) > 0.5 || Math.abs(b.t - tB) > 0.5) return null;
  const between = marks.filter((m) => m.t > a.t && m.t < b.t).sort((x, y) => x.t - y.t);
  // A mark goes to a side only when it is clearly nearer that end: a rest or setup between the moves
  // looks like neither and stays out of both clips.
  const margin = 0.15 * pictureChange(a.px, b.px);
  const side = (m: Mark) => {
    const dA = pictureChange(m.px, a.px);
    const dB = pictureChange(m.px, b.px);
    return dA < dB - margin ? 'a' : dB < dA - margin ? 'b' : null;
  };
  // The move before runs on while its marks look like it; the move after reaches back while its do.
  let last = a.t;
  for (const m of between) {
    if (side(m) !== 'a') break;
    last = m.t;
  }
  let next = b.t;
  for (const m of [...between].reverse()) {
    if (m.t <= last || side(m) !== 'b') break;
    next = m.t;
  }
  return { end: round(last), start: round(next) };
}

/** The small model's answer: times of stills it was shown. */
export const EdgeAnswerSchema = z.object({
  edges: z.array(
    z.object({
      edge: z.number().int(),
      lastBefore: z.number().nullable().describe('Time (s) of the last still that clearly shows the move before. Null if none does or there is no move before.'),
      firstAfter: z.number().nullable().describe('Time (s) of the first still that clearly shows the move after. Null if none does or there is no move after.'),
    }),
  ),
});
export type EdgeAnswer = z.infer<typeof EdgeAnswerSchema>['edges'][number];

export const EDGE_PROMPT = `You check where exercises start and stop in a workout video, so each exercise's clip shows only that exercise. For each edge you get stills in time order, each with its time, and the names of the move before and the move after the edge. A still shows a move only when the person is clearly doing that move: not walking, setting up equipment, resting, talking or doing the other move. For every edge, give the time of the last still that shows the move before (lastBefore) and the time of the first still that shows the move after (firstAfter), using the times exactly as labelled. Use null when there is no such move, or no still shows it.`;

/**
 * New clip times from the edges answered: start and end per clip (by its key). An edge moves only when its
 * new place is within MAX_SHIFT_SEC of the old one and leaves both clips at least MIN_CLIP_SEC long.
 * Unchecked (no answers), the stills are the ones the main model saw, so its edges are read from them.
 */
export function placeEdges(edges: Edge[], answers: Map<number, { lastBefore: number | null; firstAfter: number | null }>, stills: Map<number, number[]>, marks: Mark[], checked = answers.size > 0): Map<Clip, { start: number; end: number }> {
  const out = new Map<Clip, { start: number; end: number }>();
  const get = (c: Clip) => out.get(c) ?? { start: c.start, end: c.end };
  for (const e of edges) {
    const shown = stills.get(e.id) ?? [];
    const answer = answers.get(e.id);
    // Checked, but not this edge: its stills (most never seen by the main model) say nothing about it.
    if (checked && !answer) continue;
    const valid = (t: number | null | undefined) => (t != null && shown.some((s) => Math.abs(s - t) < 0.05) ? t : null);
    if (e.before && e.after) {
      const tA = valid(answer?.lastBefore) ?? Math.min(e.before.end, e.after.start);
      const tB = valid(answer?.firstAfter) ?? Math.max(e.before.end, e.after.start);
      if (!(tB > tA)) continue;
      // No marks: halfway between the two stills.
      const half = round((tA + tB) / 2);
      const { end, start } = splitByMarks(marks, tA, tB) ?? { end: round(half - 0.05), start: round(half + 0.05) };
      const a = get(e.before);
      const b = get(e.after);
      if (Math.abs(end - e.before.end) > MAX_SHIFT_SEC || Math.abs(start - e.after.start) > MAX_SHIFT_SEC) continue;
      if (end - a.start < MIN_CLIP_SEC || b.end - start < MIN_CLIP_SEC) continue;
      out.set(e.before, { ...a, end });
      out.set(e.after, { ...b, start });
    } else if (e.after) {
      // A lone start: the move begins after the last still before it that isn't the move.
      const tB = valid(answer?.firstAfter) ?? e.after.start;
      const prev = shown.filter((t) => t < tB - 0.05).at(-1);
      const start = prev != null ? (splitByMarks(marks, prev, tB)?.start ?? tB) : tB;
      const c = get(e.after);
      if (Math.abs(start - e.after.start) > MAX_SHIFT_SEC || c.end - start < MIN_CLIP_SEC) continue;
      out.set(e.after, { ...c, start: Math.min(start, tB) });
    } else if (e.before) {
      const tA = valid(answer?.lastBefore) ?? e.before.end;
      const next = shown.find((t) => t > tA + 0.05);
      const end = next != null ? (splitByMarks(marks, tA, next)?.end ?? tA) : tA;
      const c = get(e.before);
      if (Math.abs(end - e.before.end) > MAX_SHIFT_SEC || end - c.start < MIN_CLIP_SEC) continue;
      out.set(e.before, { ...c, end: Math.max(end, tA) });
    }
  }
  return out;
}

/** Every exercise with a moved clip gets its new times; clips of different moves never overlap. */
export function applyPlaced<P extends { blocks: { exercises: { name: string; clipStartSec?: number | null; clipEndSec?: number | null }[] }[] }>(plan: P, placed: Map<Clip, { start: number; end: number }>): P {
  if (!placed.size) return plan;
  const byKey = new Map<string, { start: number; end: number }>([...placed].map(([c, t]) => [`${c.name.trim().toLowerCase()}|${c.start}|${c.end}`, t]));
  return {
    ...plan,
    blocks: plan.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((e) => {
        const t = byKey.get(`${e.name.trim().toLowerCase()}|${e.clipStartSec}|${e.clipEndSec}`);
        return t ? { ...e, clipStartSec: t.start, clipEndSec: t.end } : e;
      }),
    })),
  };
}

// ---- Reading the pictures -------------------------------------------------------------------------

function runBinary(cmd: string, args: string[], timeoutMs: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    const out: Buffer[] = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? Buffer.concat(out) : null);
    });
  });
}

function toMarks(raw: Buffer | null, times: number[]): Mark[] {
  if (!raw) return [];
  const size = MARK_W * MARK_H;
  const n = Math.min(times.length, Math.floor(raw.length / size));
  return Array.from({ length: n }, (_, i) => ({ t: times[i]!, px: new Uint8Array(raw.subarray(i * size, (i + 1) * size)) }));
}

const GREY = `scale=${MARK_W}:${MARK_H},format=gray`;

/** The marks as small grey pictures: the phone's for a streamed post, four a second of the video otherwise. */
export async function loadMarks(media: Media, dir: string): Promise<Mark[]> {
  if (media.markTimes?.length) {
    const raw = await runBinary('ffmpeg', ['-loglevel', 'error', '-framerate', '1', '-start_number', '0', '-i', path.join(dir, MARKS_DIR, '%04d.jpg'), '-vf', GREY, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], 60_000);
    return toMarks(raw, media.markTimes);
  }
  if (media.videoFile && media.duration) {
    const raw = await runBinary('ffmpeg', ['-loglevel', 'error', '-i', path.join(dir, media.videoFile), '-an', '-vf', `fps=4,${GREY}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], 120_000);
    const times = Array.from({ length: Math.ceil(media.duration * 4) + 2 }, (_, i) => round(i / 4));
    return toMarks(raw, times);
  }
  return [];
}

/** Every still there is to look at near the edges: all the phone sent, or one a second of the video. */
export function stillTimes(media: Media, edges: Edge[]): number[] {
  if (media.allStills?.length) return media.allStills.map((s) => s.t);
  if (!media.videoFile) return media.frames.map((f) => f.t);
  const times = new Set<number>();
  for (const e of edges) for (let t = Math.ceil(e.from); t <= e.to; t += 1) times.add(t);
  return [...times];
}

/** One still at time t as base64 JPEG CHECK_WIDTH wide, from the phone's stills or the video. */
async function stillAt(media: Media, dir: string, t: number): Promise<string | null> {
  const scale = ['-vf', `scale='min(iw,${CHECK_WIDTH})':-2`, '-q:v', '5', '-f', 'image2', '-c:v', 'mjpeg', '-'];
  const file = (media.allStills ?? media.frames).find((s) => Math.abs(s.t - t) < 0.05)?.file;
  const p = file ? path.join(dir, file) : null;
  if (p && (await access(p).then(() => true, () => false))) return (await runBinary('ffmpeg', ['-loglevel', 'error', '-i', p, ...scale], 15_000))?.toString('base64') || null;
  if (!media.videoFile) return null;
  return (await runBinary('ffmpeg', ['-loglevel', 'error', '-ss', t.toFixed(2), '-i', path.join(dir, media.videoFile), '-frames:v', '1', ...scale], 15_000))?.toString('base64') || null;
}

/** "Edge 2: the move before is “Squat”, the move after is “Lunge”." */
function edgeHeading(e: Edge): string {
  const before = e.before ? `the move before is “${e.before.name}”` : 'there is no move before (only the start of this move)';
  const after = e.after ? `the move after is “${e.after.name}”` : 'there is no move after (only the end of this move)';
  return `Edge ${e.id}: ${before}, ${after}.`;
}

export type Ask = (content: Anthropic.Beta.BetaContentBlockParam[]) => Promise<{ edges: EdgeAnswer[] }>;

/**
 * The plan with its in-take clip edges placed more exactly (see the top of this file). Never fails the
 * import: anything that goes wrong leaves the clips as they were.
 */
export async function refineEdges<P extends { blocks: { exercises: { name: string; clipStartSec?: number | null; clipEndSec?: number | null }[] }[] }>(
  plan: P,
  media: Media,
  dir: string,
  ask: Ask | null,
  mode: EdgeMode = EDGE_MODE,
): Promise<P> {
  if (mode === 'off' || media.itemStarts?.length) return plan;
  try {
    const edges = findEdges(uniqueClips(plan), media.cuts, media.duration);
    if (!edges.length) return plan;
    const marks = await loadMarks(media, dir);
    const answers = new Map<number, { lastBefore: number | null; firstAfter: number | null }>();
    let stills = new Map<number, number[]>();
    if (mode === 'check' && ask) {
      stills = stillsForEdges(edges, stillTimes(media, edges));
      const content: Anthropic.Beta.BetaContentBlockParam[] = [];
      for (const e of edges) {
        const times = stills.get(e.id);
        if (!times) continue;
        content.push({ type: 'text', text: edgeHeading(e) });
        for (const t of times) {
          const data = await stillAt(media, dir, t);
          if (!data) continue;
          content.push({ type: 'text', text: `Edge ${e.id}, still at ${t}s` });
          content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
        }
      }
      if (content.some((c) => c.type === 'image')) {
        content.push({ type: 'text', text: 'For every edge, which still is the last of the move before, and which the first of the move after?' });
        for (const a of (await ask(content)).edges) answers.set(a.edge, a);
      }
    }
    // Unchecked (or the check had nothing to show), the main model's edges are read from the stills it saw.
    const checked = answers.size > 0;
    if (!checked) stills = new Map(edges.map((e) => [e.id, media.frames.map((f) => f.t).filter((t) => t >= e.from && t <= e.to)]));
    const placed = placeEdges(edges, answers, stills, marks, checked);
    console.log(`[edges] ${edges.length} in-take edge${edges.length === 1 ? '' : 's'}, ${marks.length} marks, ${answers.size} checked, ${placed.size} clip${placed.size === 1 ? '' : 's'} moved (${mode})`);
    return applyPlaced(plan, placed);
  } catch (e) {
    console.warn(`[edges] left as they were: ${(e as Error).message}`);
    return plan;
  }
}
