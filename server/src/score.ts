import { exerciseKey } from './library.ts';
import type { WorkoutPlan } from './schema.ts';

/**
 * Field-by-field comparison of a model's workout with the reference one (Claude's, or a hand-checked
 * one). Exercises are paired by name (same exerciseKey, in order), then each field is checked on the
 * pairs. Every score is 0..1, higher is better.
 */
export interface Score {
  isWorkout: boolean;
  /** Exercise names: harmonic mean of how many we found and how many we got right. */
  names: number;
  /** Of the paired exercises: */
  mode: number;
  /** Reps or metres equal, or seconds within 10%. */
  amount: number;
  sets: number;
  /** Rest after each set within 5 seconds. */
  rest: number;
  perSide: number;
  /** Same number of blocks, and the same rounds block by block. */
  rounds: number;
  /** Average of all of the above. */
  overall: number;
}

type Ex = WorkoutPlan['blocks'][number]['exercises'][number] & { rounds: number };

const flat = (p: WorkoutPlan): Ex[] => p.blocks.flatMap((b) => b.exercises.map((e) => ({ ...e, rounds: b.rounds })));
const share = (hits: number, n: number) => (n ? hits / n : 1);

export function scorePlan(pred: WorkoutPlan, gold: WorkoutPlan): Score {
  if (pred.isWorkout !== gold.isWorkout || !gold.isWorkout) {
    const same = pred.isWorkout === gold.isWorkout ? 1 : 0;
    return { isWorkout: !!same, names: same, mode: same, amount: same, sets: same, rest: same, perSide: same, rounds: same, overall: same };
  }
  const want = flat(gold);
  const got = flat(pred);
  const pool = got.map((e) => ({ e, key: exerciseKey(e.name), used: false }));
  const pairs: [Ex, Ex][] = [];
  for (const g of want) {
    const key = exerciseKey(g.name);
    const hit = pool.find((p) => !p.used && p.key === key);
    if (hit) {
      hit.used = true;
      pairs.push([hit.e, g]);
    }
  }
  const recall = share(pairs.length, want.length);
  const precision = share(pairs.length, got.length);
  const names = recall + precision ? (2 * recall * precision) / (recall + precision) : 0;

  const count = (ok: (p: Ex, g: Ex) => boolean) => (pairs.length ? pairs.filter(([p, g]) => ok(p, g)).length / pairs.length : 0);
  const mode = count((p, g) => p.mode === g.mode);
  const amount = count((p, g) =>
    p.mode !== g.mode ? false : g.mode === 'reps' ? (p.reps ?? 0) === (g.reps ?? 0) : g.mode === 'distance' ? (p.distanceM ?? 0) === (g.distanceM ?? 0) : Math.abs((p.durationSec ?? 0) - (g.durationSec ?? 0)) <= Math.max(1, (g.durationSec ?? 0) * 0.1),
  );
  const sets = count((p, g) => p.sets === g.sets);
  const rest = count((p, g) => Math.abs(p.restSec - g.restSec) <= 5);
  const perSide = count((p, g) => p.perSide === g.perSide);

  const n = Math.max(pred.blocks.length, gold.blocks.length);
  let same = 0;
  for (let i = 0; i < Math.min(pred.blocks.length, gold.blocks.length); i++) if (pred.blocks.at(i)?.rounds === gold.blocks.at(i)?.rounds) same++;
  const rounds = share(same, n);

  const parts = [names, mode, amount, sets, rest, perSide, rounds];
  return { isWorkout: true, names, mode, amount, sets, rest, perSide, rounds, overall: parts.reduce((a, b) => a + b, 0) / parts.length };
}

export const SCORE_FIELDS = ['names', 'mode', 'amount', 'sets', 'rest', 'perSide', 'rounds', 'overall'] as const;

/** Mean of each field over many scores. */
export function averageScores(scores: Score[]): Record<(typeof SCORE_FIELDS)[number] | 'isWorkout', number> {
  const avg = (f: (s: Score) => number) => (scores.length ? scores.reduce((n, s) => n + f(s), 0) / scores.length : 0);
  return {
    isWorkout: avg((s) => (s.isWorkout ? 1 : 0)),
    ...(Object.fromEntries(SCORE_FIELDS.map((k) => [k, avg((s) => s[k])])) as Record<(typeof SCORE_FIELDS)[number], number>),
  };
}
