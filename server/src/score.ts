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

const share = (hits: number, n: number) => (n ? hits / n : 1);

export interface ScoreOptions {
  /** Other accepted names for a reference move, by the reference name (a hand-checked answer's "also OK"). */
  aliases?: Record<string, string[]>;
  /**
   * Also pair moves whose names differ by their place in the same block, so their numbers are still
   * compared ("Kettlebell Halo" vs "Kneeling Kettlebell Halo"). Names are scored on name matches only.
   */
  byPosition?: boolean;
}

type Paired = Ex & { block: number; at: number };
const flatAt = (p: WorkoutPlan): Paired[] => p.blocks.flatMap((b, block) => b.exercises.map((e, at) => ({ ...e, rounds: b.rounds, block, at })));

/** Pairs of (model's move, reference move): same name (or an accepted alias) first, then by place if asked. */
export function pairMoves(pred: WorkoutPlan, gold: WorkoutPlan, opts: ScoreOptions = {}): { pairs: [Paired, Paired][]; named: number; got: number; want: number } {
  const want = flatAt(gold);
  const pool = flatAt(pred).map((e) => ({ e, key: exerciseKey(e.name), used: false }));
  const aliasKeys = new Map(Object.entries(opts.aliases ?? {}).map(([k, v]) => [exerciseKey(k), new Set(v.map(exerciseKey))]));
  const pairs: [Paired, Paired][] = [];
  const open: Paired[] = [];
  for (const g of want) {
    const key = exerciseKey(g.name);
    const ok = (k: string) => k === key || Boolean(aliasKeys.get(key)?.has(k));
    const hit = pool.find((p) => !p.used && ok(p.key));
    if (hit) {
      hit.used = true;
      pairs.push([hit.e, g]);
    } else open.push(g);
  }
  const named = pairs.length;
  if (opts.byPosition) {
    for (const g of open) {
      const same = pool.filter((p) => !p.used && p.e.block === g.block);
      const hit = same.find((p) => p.e.at === g.at) ?? same[0];
      if (hit) {
        hit.used = true;
        pairs.push([hit.e, g]);
      }
    }
  }
  return { pairs, named, got: pool.length, want: want.length };
}

export function scorePlan(pred: WorkoutPlan, gold: WorkoutPlan, opts: ScoreOptions = {}): Score {
  if (pred.isWorkout !== gold.isWorkout || !gold.isWorkout) {
    const same = pred.isWorkout === gold.isWorkout ? 1 : 0;
    return { isWorkout: !!same, names: same, mode: same, amount: same, sets: same, rest: same, perSide: same, rounds: same, overall: same };
  }
  const { pairs, named, got, want } = pairMoves(pred, gold, opts);
  const recall = share(named, want);
  const precision = share(named, got);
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
  for (let i = 0; i < Math.min(pred.blocks.length, gold.blocks.length); i++) if (sameRounds(pred.blocks[i]!, gold.blocks[i]!)) same++;
  const rounds = share(same, n);

  const parts = [names, mode, amount, sets, rest, perSide, rounds];
  return { isWorkout: true, names, mode, amount, sets, rest, perSide, rounds, overall: parts.reduce((a, b) => a + b, 0) / parts.length };
}

/**
 * A block's rounds match. An answer saved before timed formats existed (no format key) compares rounds only.
 * Otherwise the format must match too, and an AMRAP is judged by its time cap, not by the estimated rounds.
 */
function sameRounds(p: WorkoutPlan['blocks'][number], g: WorkoutPlan['blocks'][number]): boolean {
  if (g.format === undefined) return p.rounds === g.rounds;
  if ((p.format ?? null) !== (g.format ?? null)) return false;
  const capOk = !g.timeCapSec || Math.abs((p.timeCapSec ?? 0) - g.timeCapSec) <= g.timeCapSec * 0.1;
  if (g.format === 'amrap') return capOk;
  if (g.format === 'emom') return capOk && (p.everySec ?? 60) === (g.everySec ?? 60);
  return p.rounds === g.rounds && capOk;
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
