/**
 * Score every answer saved by earlier model-test runs against the workouts you checked by hand
 * (npm run gold). Free and instant: no model is asked again.
 *
 *   npm run rescore
 *   npm run rescore -- --rounds   # also, post by post: your blocks and rounds next to every model's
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

const { values } = parseArgs({ options: { data: { type: 'string', default: process.env.DATA_DIR || './data' }, rounds: { type: 'boolean', default: false }, since: { type: 'string' } } });
const dataDir = path.resolve(values.data!);

const gold = new Map((await loadExamples(dataDir, { corrections: true })).filter((e) => e.corrected).map((e) => [e.id, e]));
if (!gold.size) {
  console.error('No checked answers yet: run npm run gold first.');
  process.exit(1);
}
const aliases = await loadAliases(dataDir);

type Result = { plan?: WorkoutPlan; cost?: number; seconds?: number };
/** A workout's blocks in short: "main x3 (4 moves) + finisher x1 (2 moves)". */
const fmt = (b: WorkoutPlan['blocks'][number]) => (b.format ? ` ${b.format.toUpperCase()}${b.timeCapSec ? ` ${Math.round(b.timeCapSec / 60)} min` : ''}${b.format === 'emom' && b.everySec && b.everySec !== 60 ? ` every ${b.everySec}s` : ''}` : '');
const shape = (p: WorkoutPlan) => p.blocks.map((b) => `${b.kind}${fmt(b)} x${b.rounds} (${b.exercises.length} move${b.exercises.length === 1 ? '' : 's'})`).join(' + ');
const shapesByPost = new Map<string, Map<string, string[]>>();
const dir = path.join(dataDir, 'eval');
// --since 2026-12-15T14: only runs started then or later (file names carry the start time, with - for : and .).
const files = (await readdir(dir).catch(() => [] as string[]))
  .filter((f) => /^model-test-.*\.json$/.test(f))
  .filter((f) => !values.since || f.slice('model-test-'.length) >= values.since.replace(/[:.]/g, '-'))
  .sort();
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
      const shapes = shapesByPost.get(row.id) ?? new Map<string, string[]>();
      const sh = shape(r.plan);
      shapes.set(sh, [...(shapes.get(sh) ?? []), name]);
      shapesByPost.set(row.id, shapes);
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

if (values.rounds) {
  const HINT = /\b(rounds?|rds|sets?|x ?\d+|\d+ ?x|emom|amrap|tabata|every minute|minutes?|mins?|times|repeat|circuit|superset)\b/i;
  const tally = (names: string[]) => [...names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map<string, number>())].map(([n, k]) => (k > 1 ? `${n} x${k}` : n)).join(', ');
  let sameBlocks = 0;
  let otherBlocks = 0;
  let total = 0;
  console.log('\n=== Rounds, post by post (your answer first, then each different answer and who gave it) ===');
  for (const ex of gold.values()) {
    const shapes = shapesByPost.get(ex.id);
    if (!shapes) continue;
    console.log(`\n${ex.input.match(/^Creator: (.+)$/m)?.[1] ?? '?'}  ${ex.sourceUrl ?? ''}`);
    let section = 'post';
    const hints: string[] = [];
    for (const line of ex.input.split('\n')) {
      if (/^Caption:/.test(line)) section = 'caption';
      else if (/^On-screen text/.test(line)) section = 'on screen';
      else if (/^(Spoken|What the user says)/.test(line)) section = 'speech';
      else if (/^Text on the post's photos/.test(line)) section = 'photo text';
      else if (HINT.test(line) && !/^(Scene cuts|Video length|Link|Platform)/.test(line)) hints.push(`  [${section}] ${line.trim().slice(0, 110)}`);
    }
    console.log(hints.length ? hints.slice(0, 8).join('\n') : '  (no text about rounds, sets or time in the caption, speech or on-screen text)');
    const mine = shape(ex.label);
    console.log(`  YOURS     ${mine}`);
    for (const [sh, names] of [...shapes].sort((a, b) => b[1].length - a[1].length)) {
      const ok = sh === mine;
      console.log(`  ${ok ? 'same     ' : 'DIFFERENT'} ${sh}  <- ${tally(names)}`);
      if (!ok) {
        total += names.length;
        const p = sh.split(' + ').length;
        if (p === ex.label.blocks.length) sameBlocks += names.length;
        else otherBlocks += names.length;
      }
    }
  }
  console.log(`\nOf ${total} answers that differ from yours: ${sameBlocks} have the same blocks with other rounds or moves, ${otherBlocks} split the workout into a different number of blocks.`);
}
