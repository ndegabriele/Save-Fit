import type { Block, Exercise, Workout } from './types';

/**
 * Turns a workout into the flat list of steps the player walks through.
 *
 * Order: block -> round -> exercise -> set -> side. A rest step follows each
 * set when the exercise has rest, and a round rest follows each round except
 * the last. Nothing rests after the final step of the workout.
 *
 * Timed parts follow their format:
 *  - Tabata: every move is 20 s of work then 10 s of rest, round after round.
 *  - EMOM: a new round starts on every interval (everySec) for the whole time (timeCapSec); after a
 *    round's work, the rest fills up to the next interval (worked out by the player as it goes, since
 *    rep moves take as long as they take). No other rests inside it.
 *  - AMRAP and For time: built like ordinary rounds; the player ends the part when its time cap is up,
 *    and an AMRAP starts its rounds over until then.
 */
export type Step =
  | {
      kind: 'work';
      key: string;
      blockIndex: number;
      block: Block;
      exercise: Exercise;
      round: number;
      rounds: number;
      set: number;
      sets: number;
      side: 'left' | 'right' | null;
      mode: Exercise['mode'];
      durationSec: number;
      reps: number;
      distanceM: number;
      /** First move of an EMOM interval: the interval's clock starts here. */
      intervalStart?: boolean;
      /**
       * Inside an EMOM or Tabata: the clock is already running, so no get-ready countdown. The part's first
       * move keeps its countdown (a 3-2-1 lead-in, as a gym clock gives), and the part's clock starts on "go".
       */
      noCountdown?: boolean;
    }
  | {
      kind: 'rest';
      key: string;
      blockIndex: number;
      block: Block;
      /** Seconds. For a rest that fills an EMOM interval, the estimate when every move is timed. */
      durationSec: number;
      label: string;
      /** What comes next, for the "up next" preview. */
      next: Exercise | null;
      /** The step that comes next (its part's video plays the preview). */
      nextStep?: Extract<Step, { kind: 'work' }> | null;
      /** EMOM: rest until this many seconds after the interval started (the player works it out). */
      fillTo?: number;
    };

type Work = Extract<Step, { kind: 'work' }>;

/** Rounds of an EMOM: its total time over its interval, or the rounds given when it has no total. */
export function emomRounds(block: Pick<Block, 'rounds' | 'timeCapSec' | 'everySec'>): number {
  const every = Math.max(1, block.everySec ?? 60);
  return block.timeCapSec ? Math.min(120, Math.max(1, Math.round(block.timeCapSec / every))) : Math.max(1, block.rounds);
}

/** A part the player stops when its time is up (AMRAP, For time with a cap). Seconds, or null. */
export function blockCapSec(block: Pick<Block, 'format' | 'timeCapSec'>): number | null {
  return (block.format === 'amrap' || block.format === 'for_time') && block.timeCapSec ? block.timeCapSec : null;
}

const TABATA_WORK = 20;
const TABATA_REST = 10;

export function buildSequence(workout: Pick<Workout, 'blocks'>): Step[] {
  const steps: Step[] = [];

  workout.blocks.forEach((block, blockIndex) => {
    const format = block.format ?? null;
    const rounds = format === 'emom' ? emomRounds(block) : Math.max(1, block.rounds);
    const work = (exercise: Exercise, round: number, set: number, sets: number, side: Work['side'], extra: Partial<Work> = {}): Work => ({
      kind: 'work',
      key: `${block.id}:${round}:${exercise.id}:${set}:${side ?? 'both'}`,
      blockIndex,
      block,
      exercise,
      round,
      rounds,
      set,
      sets,
      side,
      mode: exercise.mode,
      durationSec: Math.max(1, exercise.durationSec),
      reps: Math.max(1, exercise.reps),
      distanceM: Math.max(1, exercise.distanceM ?? 400),
      ...extra,
    });

    for (let round = 1; round <= rounds; round++) {
      if (format === 'tabata') {
        block.exercises.forEach((exercise, i) => {
          // One-sided moves alternate sides each round, so both sides get the same work.
          const side = exercise.perSide ? (round % 2 === 1 ? 'left' : 'right') : null;
          const leadIn = round === 1 && i === 0;
          steps.push(work(exercise, round, 1, 1, side, { mode: 'time', durationSec: TABATA_WORK, noCountdown: !leadIn }));
          steps.push({ kind: 'rest', key: `${block.id}:${round}:${exercise.id}:rest`, blockIndex, block, durationSec: TABATA_REST, label: 'Rest', next: null });
        });
        continue;
      }
      if (format === 'emom') {
        const every = Math.max(1, block.everySec ?? 60);
        let timed = 0;
        let first = true;
        for (const exercise of block.exercises) {
          const sets = Math.max(1, exercise.sets);
          for (let set = 1; set <= sets; set++) {
            for (const side of exercise.perSide ? (['left', 'right'] as const) : [null]) {
              const w = work(exercise, round, set, sets, side, { noCountdown: !(first && round === 1), ...(first ? { intervalStart: true } : {}) });
              first = false;
              if (w.mode === 'time') timed += w.durationSec;
              steps.push(w);
            }
          }
        }
        steps.push({
          kind: 'rest',
          key: `${block.id}:${round}:interval-rest`,
          blockIndex,
          block,
          durationSec: Math.max(0, every - timed),
          label: round < rounds ? 'Next round' : 'Rest',
          next: null,
          fillTo: every,
        });
        continue;
      }
      block.exercises.forEach((exercise) => {
        const sets = Math.max(1, exercise.sets);
        for (let set = 1; set <= sets; set++) {
          const sides: ('left' | 'right' | null)[] = exercise.perSide ? ['left', 'right'] : [null];
          for (const side of sides) steps.push(work(exercise, round, set, sets, side));
          if (exercise.restSec > 0) {
            steps.push({
              kind: 'rest',
              key: `${block.id}:${round}:${exercise.id}:${set}:rest`,
              blockIndex,
              block,
              durationSec: exercise.restSec,
              label: 'Rest',
              next: null,
            });
          }
        }
      });
      if (round < rounds && block.restBetweenRoundsSec > 0) {
        steps.push({
          kind: 'rest',
          key: `${block.id}:${round}:round-rest`,
          blockIndex,
          block,
          durationSec: block.restBetweenRoundsSec,
          label: `Round ${round} done`,
          next: null,
        });
      }
    }
  });

  // Drop rests that end the workout, merge back-to-back rests (set rest
  // followed by round rest) into the longer one, then fill "next".
  const cleaned: Step[] = [];
  for (const step of steps) {
    const prev = cleaned[cleaned.length - 1];
    if (step.kind === 'rest' && prev?.kind === 'rest') {
      // An EMOM's interval rest is never swapped for another: it keeps the interval on time.
      if (prev.fillTo === undefined && (step.fillTo !== undefined || step.durationSec > prev.durationSec)) cleaned[cleaned.length - 1] = step;
      continue;
    }
    cleaned.push(step);
  }
  while (cleaned.length && cleaned[cleaned.length - 1]?.kind === 'rest') cleaned.pop();

  for (let i = 0; i < cleaned.length; i++) {
    const step = cleaned[i];
    if (step?.kind !== 'rest') continue;
    const nextWork = cleaned.slice(i + 1).find((s): s is Work => s.kind === 'work');
    step.next = nextWork ? nextWork.exercise : null;
    step.nextStep = nextWork ?? null;
  }
  return cleaned;
}

/** Rough seconds of a work step: ~3 s per rep is a common coaching estimate; ~0.3 s per metre is an easy run or row (400 m ≈ 2 min). */
function workSeconds(s: Pick<Work, 'mode' | 'durationSec' | 'reps' | 'distanceM'>): number {
  return s.mode === 'time' ? s.durationSec : s.mode === 'distance' ? Math.round(s.distanceM * 0.3) : s.reps * 3;
}

/** Rough duration of an exercise including its rests, in seconds. */
export function exerciseSeconds(ex: Exercise): number {
  const sides = ex.perSide ? 2 : 1;
  const work = workSeconds({ mode: ex.mode, durationSec: ex.durationSec, reps: ex.reps, distanceM: ex.distanceM ?? 400 });
  return Math.max(1, ex.sets) * (work * sides + ex.restSec);
}

/**
 * How long a workout takes, from the same steps the player runs (merged rests, no rest at the end), so
 * the library, the workout page and the calendar agree with the player. Countdowns aren't counted.
 * A part with a time limit takes that long (AMRAP, EMOM) or at most that long (For time).
 */
export function workoutSeconds(workout: Pick<Workout, 'blocks'>): number {
  const steps = buildSequence(workout);
  const perBlock = new Map<number, number>();
  for (const s of steps) perBlock.set(s.blockIndex, (perBlock.get(s.blockIndex) ?? 0) + (s.kind === 'work' ? workSeconds(s) : s.durationSec));
  let total = 0;
  workout.blocks.forEach((b, i) => {
    const est = perBlock.get(i) ?? 0;
    if (b.format === 'emom') total += emomRounds(b) * Math.max(1, b.everySec ?? 60);
    else if (b.format === 'amrap' && b.timeCapSec) total += b.timeCapSec;
    else if (b.format === 'for_time' && b.timeCapSec) total += Math.min(b.timeCapSec, est);
    else total += est;
  });
  return total;
}

/** One part on its own (see workoutSeconds). */
export function blockSeconds(block: Block): number {
  return workoutSeconds({ blocks: [block] });
}

export function workoutMinutes(workout: Pick<Workout, 'blocks'>): number {
  return Math.max(1, Math.round(workoutSeconds(workout) / 60));
}

export function exerciseCount(workout: Pick<Workout, 'blocks'>): number {
  return workout.blocks.reduce((sum, b) => sum + b.exercises.length, 0);
}
