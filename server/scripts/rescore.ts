/**
 * Score every answer saved by earlier model-test runs against the workouts you checked by hand
 * (npm run gold). Free and instant: no model is asked again.
 *
 *   npm run rescore
 *
 * Every run of a setting counts, so a setting tried several times shows its average and how much it
 * moved from run to run. Sonnet's "today" answers count as sonnet:medium.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadExamples } from '../src/dataset.ts';
import type { WorkoutPlan } from '../src/schema.ts';
import { averageScores, scorePlan, type Score } from '../src/score.ts';
import { loadAliases } from './test-posts.ts';

const { values } = parseArgs({ options: { data: { type: 'string', default: process.env.DATA_DIR || './data' } } });
const dataDir = path.resolve(values.data!);

const gold = new Map((await loadExamples(dataDir, { corrections: true })).filter((e) => e.corrected).map((e) => [e.id, e]));
if (!gold.size) {
  console.error('No checked answers yet: run npm run gold first.');
  process.exit(1);
}
const aliases = await loadAliases(dataDir);

type Result = { plan?: WorkoutPlan; cost?: number; seconds?: number };
const dir = path.join(dataDir, 'eval');
const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => /^model-test-.*\.json$/.test(f)).sort();
const per = new Map<string, { scores: Score[]; byRun: Map<string, number[]>; cost: number[]; seconds: number[]; posts: Set<string> }>();
for (const f of files) {
  let run: { rows?: { id: string; results?: Record<string, Result> }[] };
  try {
    run = JSON.parse(await readFile(path.join(dir, f), 'utf8'));
  } catch {
    continue;
  }
  for (const row of run.rows ?? []) {
    const ex = gold.get(row.id);
    if (!ex) continue;
    for (const [raw, r] of Object.entries(row.results ?? {})) {
      if (!r?.plan?.blocks) continue;
      const name = raw === 'today' ? 'sonnet:medium' : raw;
      const s = scorePlan(r.plan, ex.label, { aliases: aliases[ex.sourceUrl ?? ''] ?? {}, byPosition: true });
      const p = per.get(name) ?? { scores: [] as Score[], byRun: new Map<string, number[]>(), cost: [] as number[], seconds: [] as number[], posts: new Set<string>() };
      p.scores.push(s);
      p.byRun.set(f, [...(p.byRun.get(f) ?? []), s.overall]);
      if (typeof r.cost === 'number') p.cost.push(r.cost);
      if (typeof r.seconds === 'number') p.seconds.push(r.seconds);
      p.posts.add(row.id);
      per.set(name, p);
    }
  }
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const avg = (ns: number[]) => (ns.length ? ns.reduce((s, n) => s + n, 0) / ns.length : 0);
console.log(`Against your ${gold.size} checked workouts, every saved answer from ${files.length} model-test runs:\n`);
const lines = [...per.entries()].map(([name, p]) => ({ name, p, a: averageScores(p.scores) })).sort((x, y) => y.a.overall - x.a.overall);
for (const { name, p, a } of lines) {
  const runs = [...p.byRun.values()].map(avg);
  const spread = runs.length > 1 ? `, runs ${pct(Math.min(...runs))}-${pct(Math.max(...runs))}` : '';
  console.log(`${name.padEnd(22)} overall ${pct(a.overall)}, names ${pct(a.names)}, amounts ${pct(a.amount)}, sets ${pct(a.sets)}, rounds ${pct(a.rounds)}, per side ${pct(a.perSide)}, $${avg(p.cost).toFixed(4)} per import, ${avg(p.seconds).toFixed(0)} s  (${p.scores.length} answers on ${p.posts.size} posts, ${runs.length} run${runs.length === 1 ? '' : 's'}${spread})`);
}
console.log('\nNames count as right when they match your answer or one of your "also OK" names. Moves with other names still have their numbers checked against the move in the same place.');
