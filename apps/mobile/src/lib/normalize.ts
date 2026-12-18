import type { Block, BlockFormat, BlockKind, Category, Creator, Difficulty, Exercise, SourceItem, Workout } from './types';

/**
 * Every imported workout has the same shape, so every workout page looks the same.
 * The server prompt asks for exactly these counts; this trims anything extra.
 */
export const SHAPE = { steps: 3, cues: 2, mistakes: 1, tips: 3, targets: 4 } as const;
/** Most rounds a part can have (a 30-round workout must keep its 30). */
export const MAX_ROUNDS = 60;

// Same names as BLOCK_LABEL in format.ts (kept here so this file has no runtime imports and runs in the node tests).
const PART_NAME: Record<BlockKind, string> = { warmup: 'Warm-up', main: 'Main set', circuit: 'Circuit', finisher: 'Finisher', cooldown: 'Cool-down' };

/**
 * The server sends a workout "draft" shaped like Workout but without ids and
 * with possibly missing / null fields. This makes it safe to store and play.
 */
export type WorkoutDraft = Partial<Omit<Workout, 'blocks'>> & {
  blocks?: (Partial<Omit<Block, 'exercises'>> & { exercises?: Partial<Exercise>[] })[];
};

const CATS: Category[] = ['strength', 'hiit', 'cardio', 'mobility', 'core', 'mixed'];
const DIFFS: Difficulty[] = ['beginner', 'intermediate', 'advanced'];
const KINDS: BlockKind[] = ['warmup', 'main', 'circuit', 'finisher', 'cooldown'];
const FORMATS: BlockFormat[] = ['amrap', 'emom', 'for_time', 'tabata'];

/** A part's timed format, its time cap and EMOM interval, only when they make sense together. */
export function normalizeFormat(b: { format?: unknown; timeCapSec?: unknown; everySec?: unknown }): Pick<Block, 'format' | 'timeCapSec' | 'everySec'> {
  const format = FORMATS.includes(b.format as BlockFormat) ? (b.format as BlockFormat) : null;
  if (!format) return { format: null, timeCapSec: null, everySec: null };
  const cap = typeof b.timeCapSec === 'number' && b.timeCapSec > 0 ? int(b.timeCapSec, 0, 30, 4 * 3600) : null;
  const every = format === 'emom' ? int(b.everySec, 60, 15, 1800) : null;
  return { format, timeCapSec: format === 'tabata' ? null : cap, everySec: every };
}

const int = (v: unknown, fallback: number, min = 0, max = 10_000) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.min(max, Math.max(min, n));
};
const strs = (v: unknown, max = Infinity): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim()))].slice(0, max)
    : [];
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function normalizeExercise(e: Partial<Exercise>, newId: () => string): Exercise {
  const mode = e.mode === 'reps' || e.mode === 'distance' ? e.mode : 'time';
  const item = e.clip?.item;
  const clip =
    e.clip && typeof e.clip.start === 'number' && typeof e.clip.end === 'number' && e.clip.end > e.clip.start
      ? { start: e.clip.start, end: e.clip.end, ...(typeof item === 'number' && Number.isInteger(item) && item >= 0 ? { item } : {}) }
      : null;
  return {
    id: e.id ?? newId(),
    name: e.name?.trim() || 'Exercise',
    mode,
    durationSec: int(e.durationSec, 40, 5, 3600),
    reps: int(e.reps, 10, 1, 500),
    distanceM: int(e.distanceM, 400, 1, 100_000),
    sets: int(e.sets, 1, 1, 20),
    restSec: int(e.restSec, mode === 'time' ? 20 : mode === 'distance' ? 30 : 45, 0, 600),
    perSide: Boolean(e.perSide),
    steps: strs(e.steps, SHAPE.steps),
    cues: strs(e.cues, SHAPE.cues),
    commonMistakes: strs(e.commonMistakes, SHAPE.mistakes),
    equipment: strs(e.equipment),
    clip,
  };
}

type Side = 'left' | 'right';
const LIMB = '(?:\\s+(?:side|leg|arm|hand|foot))?';
const SIDE_PATTERNS = [
  // "Halo Lunge (Right)", "Lunge [L]", "Lunge (left leg)"
  new RegExp(`\\s*[(\\[]\\s*(left|right|l|r)${LIMB}\\s*[)\\]]\\s*$`, 'i'),
  // "Halo Lunge - Right", "Lunge: left side"
  new RegExp(`\\s*[-–—:,]\\s*(left|right)${LIMB}\\s*$`, 'i'),
  // "Lunge left leg", "Lunge on the right side"
  /\s+(?:on\s+the\s+)?(left|right)\s+(?:side|leg|arm|hand|foot)\s*$/i,
  // "Right - Halo Lunge", "Left side: Lunge"
  new RegExp(`^\\s*(left|right)${LIMB}\\s*[-–—:]\\s*`, 'i'),
];

/** Splits a side off an exercise name: the player shows LEFT / RIGHT itself, so names never carry one. */
export function splitSide(name: string): { base: string; side: Side | null } {
  for (const re of SIDE_PATTERNS) {
    const m = name.match(re);
    if (m?.[1]) {
      const base = name.replace(re, '').trim();
      if (base) return { base, side: m[1].toLowerCase().startsWith('l') ? 'left' : 'right' };
    }
  }
  return { base: name, side: null };
}

/**
 * Names without sides, and the same move done left then right (two entries) becomes one
 * each-side exercise, so the workout and the player's LEFT / RIGHT never disagree.
 */
export function mergeSides(exercises: Exercise[]): Exercise[] {
  const out: Exercise[] = [];
  for (let i = 0; i < exercises.length; i++) {
    const cur = exercises[i]!;
    const a = splitSide(cur.name);
    const next = exercises[i + 1];
    const b = next ? splitSide(next.name) : null;
    if (a.side && b?.side && b.side !== a.side && a.base.toLowerCase() === b.base.toLowerCase()) {
      out.push({ ...cur, name: a.base, perSide: true });
      i++;
      continue;
    }
    out.push(a.side ? { ...cur, name: a.base } : cur);
  }
  return out;
}

export function normalizeDraft(
  draft: WorkoutDraft,
  base: Pick<Workout, 'id' | 'createdAt'> & Partial<Workout>,
  newId: () => string,
  now: number,
): Workout {
  const blocks: Block[] = (draft.blocks ?? [])
    .map((b) => ({
      id: b.id ?? newId(),
      title: '',
      kind: KINDS.includes(b.kind as BlockKind) ? (b.kind as BlockKind) : 'main',
      rounds: int(b.rounds, 1, 1, MAX_ROUNDS),
      restBetweenRoundsSec: int(b.restBetweenRoundsSec, 0, 0, 900),
      ...normalizeFormat(b),
      exercises: mergeSides((b.exercises ?? []).map((e) => normalizeExercise(e, newId))),
      source: b.source ?? null,
    }))
    .filter((b) => b.exercises.length > 0);
  // Standard part names ("Warm-up", "Circuit"), lettered when a kind repeats ("Circuit A", "Circuit B").
  for (const b of blocks) {
    const same = blocks.filter((x) => x.kind === b.kind);
    b.title = same.length > 1 ? `${PART_NAME[b.kind]} ${String.fromCharCode(65 + same.indexOf(b))}` : PART_NAME[b.kind];
  }
  // "You'll need" is exactly what the exercises use, so the two never disagree.
  const gear = strs(blocks.flatMap((b) => b.exercises.flatMap((e) => e.equipment)));

  return {
    ...base,
    title: draft.title?.trim() || base.title || 'Saved workout',
    category: CATS.includes(draft.category as Category) ? (draft.category as Category) : 'mixed',
    difficulty: DIFFS.includes(draft.difficulty as Difficulty) ? (draft.difficulty as Difficulty) : 'intermediate',
    creators: (draft.creators ?? []).filter((c) => c && (c.name || c.handle)),
    equipment: gear.length ? gear : strs(draft.equipment),
    targetMuscles: strs(draft.targetMuscles, SHAPE.targets),
    blocks,
    tips: strs(draft.tips, SHAPE.tips),
    assumptions: strs(draft.assumptions),
    source: { ...(base.source ?? {}), ...(draft.source ?? {}) },
    status: 'ready',
    jobId: null,
    jobStage: null,
    error: null,
    updatedAt: now,
    timesCompleted: base.timesCompleted ?? 0,
  };
}

/**
 * The workout with a picture for each of its coaches who has none: one the phone kept for a streamed
 * post (the server never asks the platform for it). A coach's own picture is never replaced.
 */
export function withAvatar(w: Workout, avatarUrl: string): Workout {
  const give = (c: Creator): Creator => (c.avatarUrl ? c : { ...c, avatarUrl });
  return {
    ...w,
    creators: w.creators.map(give),
    source: w.source?.creator ? { ...w.source, creator: give(w.source.creator) } : w.source,
    blocks: w.blocks.map((b) => (b.source?.creator ? { ...b, source: { ...b.source, creator: give(b.source.creator) } } : b)),
  };
}

/**
 * A streamed post's coach as the phone read them from the post (a Facebook page names its owner; the
 * server never asks the platform). The post's owner is who gets the credit, so their name and handle
 * win over the import's guess (a caption that thanks another coach can mislead it), and their picture
 * fills in where there's none.
 */
export function withCreator(w: Workout, read: { name?: string | null; handle?: string | null; avatarUrl?: string | null }): Workout {
  const name = read.name?.trim() || null;
  const give = (c: Creator): Creator => {
    let out = c;
    if (read.avatarUrl && !out.avatarUrl) out = { ...out, avatarUrl: read.avatarUrl };
    if (name && (out.name !== name || (read.handle && out.handle !== read.handle))) out = { ...out, name, handle: read.handle || null };
    return out;
  };
  return {
    ...w,
    creators: w.creators.map(give),
    source: w.source?.creator ? { ...w.source, creator: give(w.source.creator) } : w.source,
    blocks: w.blocks.map((b) => (b.source?.creator ? { ...b, source: { ...b.source, creator: give(b.source.creator) } } : b)),
  };
}

const r2 = (t: number) => Math.round(t * 100) / 100;

/**
 * A streamed carousel's workout as it's kept: each part that comes from the post knows its items (so
 * nothing looks for a video a post of pictures doesn't have), and each clip, which the import timed
 * along the post's videos played one after another, moves to the video it was cut from (`item`), with
 * its times in that video. A clip running past the end of its video stops there.
 */
export function withItems(w: Workout, url: string, items: SourceItem[]): Workout {
  const videos = items.flatMap((it, i) => (it.kind === 'video' && (it.d ?? 0) > 0 ? [{ i, d: it.d as number }] : []));
  const starts: number[] = [];
  let total = 0;
  for (const v of videos) {
    starts.push(total);
    total += v.d;
  }
  const place = (clip: Exercise['clip']): Exercise['clip'] => {
    if (!clip || clip.item != null || !videos.length) return clip;
    let k = videos.findIndex((v, j) => clip.start < starts[j]! + v.d - 0.05);
    if (k < 0) k = videos.length - 1;
    const start = Math.max(0, clip.start - starts[k]!);
    const end = Math.min(videos[k]!.d, clip.end - starts[k]!);
    return end - start >= 0.3 ? { start: r2(start), end: r2(end), item: videos[k]!.i } : null;
  };
  const mine = (s: Block['source']) => Boolean(s?.streamed && s.url === url);
  const whole = mine(w.source);
  return {
    ...w,
    source: whole ? { ...w.source, items } : w.source,
    blocks: w.blocks.map((b) =>
      mine(b.source) || (!b.source && whole)
        ? { ...b, source: b.source ? { ...b.source, items } : b.source, exercises: b.exercises.map((e) => ({ ...e, clip: place(e.clip) })) }
        : b,
    ),
  };
}
