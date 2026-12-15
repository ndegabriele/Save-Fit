/**
 * Which model and effort should turn posts into workouts? Re-runs saved imports through several
 * settings and compares each workout with today's (Sonnet 5.5, medium effort, 24 stills at 448 px).
 * Today's setting also runs twice, so a difference can be told apart from how much Claude's answer
 * changes by itself. Where you fixed a workout in the app (a saved correction), each setting is also
 * scored against your fix.
 *
 *   npm run model-test                       # 15 posts, the settings below, about $1.50
 *   npm run model-test -- --limit 8
 *   npm run model-test -- --configs haiku:high,haiku:high:40
 *   npm run model-test -- --save-few-shot    # also keeps the worked examples as data/few-shot.json
 *
 * A setting is model:effort[:stills][:flags]. model is sonnet, haiku, opus or a full model id; stills
 * is how many stills it sees at most (default 24; the phone sends up to 40). flags, joined with +:
 *   ex  worked examples from your other saved posts in the instructions (see fewShotText)
 *   x2  ask twice; if the two answers differ, ask Sonnet instead (see plansAgree)
 *   tune  extra rules for smaller models, aimed at the mistakes they made in earlier runs (TUNE below)
 * Google's models (GEMINI_API_KEY in .env, see scripts/gemini.ts): "gemini" is Gemini Flash, "gemini-lite"
 * the newest Flash-Lite, or a full id such as gemini-3.8-flash. effort sets their thinking level.
 * Other companies' models through OpenRouter (OPENROUTER_API_KEY, see scripts/openrouter.ts): luna, qwen-vl,
 * qwen-vl-flash, mistral, nova, or or/<openrouter id>.
 *
 * Uses the imports downloaded on this Mac (data/jobs/<id>/video.mp4) that have a saved example in
 * data/dataset (bulk imports do). Needs ANTHROPIC_API_KEY in server/.env and ffmpeg.
 * Prints a summary and keeps the details in data/eval/model-test-<time>.json.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type Anthropic from '@anthropic-ai/sdk';
import { refineClips } from '../src/clips.ts';
import { askPlan, type Call, claudeClient, type FewShot, fewShotText, logCost, shotLabel, SYSTEM_PROMPT } from '../src/convert.ts';
import { askGemini, resolveGemini } from './gemini.ts';
import { askOpenRouter, isOpenRouter, resolveOpenRouter } from './openrouter.ts';
import { cleanSourceUrl, loadExamples, type Example } from '../src/dataset.ts';
import { exerciseKey } from '../src/library.ts';
import { pickStills, stillForClaude } from '../src/media.ts';
import type { WorkoutPlan } from '../src/schema.ts';
import { averageScores, scorePlan, type Score } from '../src/score.ts';

const { values } = parseArgs({
  options: {
    data: { type: 'string', default: process.env.DATA_DIR || './data' },
    limit: { type: 'string', default: '15' },
    configs: { type: 'string', default: 'sonnet:medium,haiku:medium,gemini:low,gemini:medium,gemini-lite:low,gemini-lite:medium' },
    examples: { type: 'string', default: '4' },
    'save-few-shot': { type: 'boolean', default: false },
  },
});
const dataDir = path.resolve(values.data!);
const limit = Number(values.limit) || 15;

const MODELS: Record<string, string> = { sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', opus: 'claude-opus-5-5' };
type Effort = 'low' | 'medium' | 'high';
interface Config { name: string; model: string; effort: Effort; stills: number; examples: boolean; check: boolean; tune: boolean }
const parseConfig = (s: string): Config => {
  const [m = 'sonnet', e = 'medium', n = '24', f = ''] = s.trim().split(':');
  if (!['low', 'medium', 'high'].includes(e)) throw new Error(`effort must be low, medium or high: ${s}`);
  const flags = f.split('+');
  const other = (MODELS[m] ?? m).startsWith('gemini') || isOpenRouter(MODELS[m] ?? m);
  if (other && flags.includes('x2')) throw new Error(`x2 only works with Claude models: ${s}`);
  if (!other && flags.includes('tune')) throw new Error(`tune only works with Gemini and OpenRouter models: ${s}`);
  return { name: s.trim(), model: MODELS[m] ?? m, effort: e as Effort, stills: Number(n) || 24, examples: flags.includes('ex'), check: flags.includes('x2'), tune: flags.includes('tune') };
};
const TODAY = parseConfig('sonnet:medium');
const configs = values.configs!.split(',').filter(Boolean).map(parseConfig);

function run(cmd: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args);
    let out = '';
    let err = '';
    p.stdout.on('data', (d: Buffer) => (out += d.toString()));
    p.stderr.on('data', (d: Buffer) => (err += d.toString()));
    p.on('error', (e) => resolve({ code: -1, stdout: '', stderr: e.message }));
    p.on('close', (code) => resolve({ code: code ?? -1, stdout: out, stderr: err }));
  });
}

async function duration(video: string): Promise<number | null> {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', video]);
  const d = Number(r.stdout.trim());
  return r.code === 0 && d > 0 ? d : null;
}

/** One 512 px still a second, like the phone takes from its player. */
async function stillsEverySecond(video: string, dir: string): Promise<{ file: string; t: number }[]> {
  const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-an', '-vf', 'fps=1,scale=512:-2', '-q:v', '5', path.join(dir, 's_%03d.jpg')]);
  if (r.code !== 0) throw new Error(`ffmpeg couldn't read the video: ${r.stderr.slice(-200)}`);
  const files = (await readdir(dir)).filter((f) => /^s_\d+\.jpg$/.test(f)).sort();
  return files.map((file, i) => ({ file, t: i }));
}

const cutsFrom = (input: string): number[] => {
  const m = input.match(/Scene cuts at \(s\): ([^\n]+)/);
  return m ? m[1]!.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n)) : [];
};
const creatorOf = (input: string) => input.match(/^Creator: (.+)$/m)?.[1]?.trim() ?? '?';

/**
 * Extra rules for smaller models (the "tune" flag), written from Luna's, Terra's and Haiku's misses on
 * the 15 test reels: short names that drop the position, and wrong round or rep counts.
 */
const TUNE = `

Extra care (read before answering):
- Names: keep every word that says how the move is done: position (Kneeling, Half-Kneeling, Standing, Seated, Lying), arms or sides (Single-Arm, Two-Handed, Alternating, Double), and grip or stance (Close-Grip, Sumo). "Kneeling Kettlebell Halo" is a different move from "Kettlebell Halo". Use the most common English name for the move, equipment first after those words.
- Rounds: before answering, look for a round or set count in the caption and in every frame: on-screen text like "3 rounds", "x3", "3 sets", "Round 2/4", a timer or counter. If the same list of moves is shown more than once, count how many times. Only use 1 round when nothing says otherwise.
- Reps and times: take each number from the caption or on-screen text for that move. Don't round, guess or reuse another move's number. If a move shows "10/side" or "each side", keep 10 and mark it per side.
- Check before answering: every number in your answer should come from the post. Fix any that don't.`;

const geminiIds: Record<string, string> = {};
const routerIds: Record<string, string> = {};

/** The same request a streamed import makes (stills shrunk as the server does), with one setting. */
async function ask(client: Anthropic, ex: Example, frames: { file: string; t: number }[], dir: string, clipMedia: { duration: number | null; cuts: number[] }, c: Config) {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [{ type: 'text', text: ex.input || 'No caption available.' }];
  for (const f of frames) {
    content.push({ type: 'text', text: `Frame at ${f.t}s${shotLabel(f.t, clipMedia)}` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await stillForClaude(path.join(dir, f.file)) } });
  }
  content.push({ type: 'text', text: 'Turn this into a structured workout.' });
  const started = Date.now();
  const label = `${c.name} ${(ex.sourceUrl ?? '').replace(/^https?:\/\/(www\.)?/, '').slice(0, 40)} (${frames.length} stills)`;
  if (c.model.startsWith('gemini')) {
    const model = (geminiIds[c.model] ??= await resolveGemini(c.model));
    const g = await askGemini(model, c.effort, SYSTEM_PROMPT + (c.examples ? fewShotText(fewShot) : '') + (c.tune ? TUNE : ''), content);
    console.log(`[cost] ${label}: ${model}, ${g.input.toLocaleString('en-US')} in + ${g.output.toLocaleString('en-US')} out tokens ${g.priced ? `≈ $${g.cost.toFixed(4)}` : '(no price for this model)'}`);
    return { plan: refineClips(g.plan, { ...clipMedia, frames }) as WorkoutPlan, cost: g.cost, escalated: false, outputTokens: g.output, seconds: (Date.now() - started) / 1000 };
  }
  if (isOpenRouter(c.model)) {
    const model = (routerIds[c.model] ??= await resolveOpenRouter(c.model));
    const g = await askOpenRouter(model, c.effort, SYSTEM_PROMPT + (c.examples ? fewShotText(fewShot) : '') + (c.tune ? TUNE : ''), content);
    console.log(`[cost] ${label}: ${model}, ${g.input.toLocaleString('en-US')} in + ${g.output.toLocaleString('en-US')} out tokens ≈ $${g.cost.toFixed(4)}`);
    return { plan: refineClips(g.plan, { ...clipMedia, frames }) as WorkoutPlan, cost: g.cost, escalated: false, outputTokens: g.output, seconds: (Date.now() - started) / 1000 };
  }
  const calls: Call[] = [];
  // No escalation unless the setting asks for the two-answer check: we want to see each model on its own.
  const plan = await askPlan(client, content, calls, { model: c.model, effort: c.effort, escalate: c.check ? MODELS.sonnet! : null, examples: c.examples ? fewShot : [], check: c.check });
  const escalated = calls.some((x) => /sonnet/.test(x.model)) && !/sonnet/.test(c.model);
  const cost = logCost(calls, label);
  return { plan: refineClips(plan, { ...clipMedia, frames }) as WorkoutPlan, cost, escalated, outputTokens: calls.reduce((n, x) => n + x.output, 0), seconds: (Date.now() - started) / 1000 };
}

type Ex = WorkoutPlan['blocks'][number]['exercises'][number];
const moves = (p: WorkoutPlan): Ex[] => p.blocks.flatMap((b) => b.exercises);
function missing(a: WorkoutPlan, b: WorkoutPlan): string[] {
  const pool = moves(b).map((e) => exerciseKey(e.name));
  const out: string[] = [];
  for (const e of moves(a)) {
    const i = pool.indexOf(exerciseKey(e.name));
    if (i >= 0) pool.splice(i, 1);
    else out.push(e.name);
  }
  return out;
}
/** Average seconds the clip edges moved, over moves found in both with a clip in both. */
function clipDrift(a: WorkoutPlan, b: WorkoutPlan): number | null {
  const pool = moves(b);
  const diffs: number[] = [];
  for (const e of moves(a)) {
    const i = pool.findIndex((o) => exerciseKey(o.name) === exerciseKey(e.name));
    if (i < 0) continue;
    const o = pool.splice(i, 1)[0]!;
    if (e.clipStartSec != null && e.clipEndSec != null && o.clipStartSec != null && o.clipEndSec != null) diffs.push((Math.abs(e.clipStartSec - o.clipStartSec) + Math.abs(e.clipEndSec - o.clipEndSec)) / 2);
  }
  return diffs.length ? diffs.reduce((s, d) => s + d, 0) / diffs.length : null;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const usd = (n: number) => `$${n.toFixed(4)}`;
const avg = (ns: number[]) => (ns.length ? ns.reduce((s, n) => s + n, 0) / ns.length : 0);

// Saved examples by link (with your fixes applied where you made one), and the downloaded imports that have one.
const byLink = new Map<string, Example>();
for (const ex of await loadExamples(dataDir, { corrections: true })) if (ex.sourceUrl && ex.label.isWorkout) byLink.set(ex.sourceUrl, ex);
const jobsDir = path.join(dataDir, 'jobs');
const found: { ex: Example; video: string }[] = [];
const seen = new Set<string>();
for (const id of await readdir(jobsDir).catch(() => [] as string[])) {
  const video = path.join(jobsDir, id, 'video.mp4');
  if (!existsSync(video)) continue;
  try {
    const job = JSON.parse(await readFile(path.join(jobsDir, id, 'job.json'), 'utf8')) as { url?: string | null };
    const link = cleanSourceUrl(job.url ?? null);
    const ex = link ? byLink.get(link) : undefined;
    if (ex && !seen.has(ex.id)) {
      seen.add(ex.id);
      found.push({ ex, video });
    }
  } catch {
    // A job without its details can't be matched to its example.
  }
}
if (!found.length) {
  console.error(`No downloaded imports with a saved example in ${dataDir}. Run this in server/ on the Mac that ran the bulk imports.`);
  process.exit(1);
}
// Posts you fixed first, then one per coach in turn.
const byCoach = new Map<string, { ex: Example; video: string }[]>();
for (const f of found.sort((a, b) => Number(Boolean(b.ex.corrected)) - Number(Boolean(a.ex.corrected)) || b.ex.createdAt - a.ex.createdAt)) {
  const k = creatorOf(f.ex.input);
  byCoach.set(k, [...(byCoach.get(k) ?? []), f]);
}
const picked: { ex: Example; video: string }[] = [];
while (picked.length < limit && [...byCoach.values()].some((l) => l.length)) for (const l of byCoach.values()) if (l.length && picked.length < limit) picked.push(l.shift()!);
// Worked examples: other saved posts (never one being tested), different coaches and kinds of
// workout, your fixed ones first, not too long, at least one with several rounds.
const testIds = new Set(picked.map((p) => p.ex.id));
const testLinks = new Set(picked.map((p) => p.ex.sourceUrl));
const pool = [...byLink.values()]
  .filter((e) => !testIds.has(e.id) && !testLinks.has(e.sourceUrl) && e.input.length < 3000)
  .filter((e) => { const n = e.label.blocks.reduce((k, b) => k + b.exercises.length, 0); return n >= 3 && n <= 10; })
  .sort((a, b) => Number(Boolean(b.corrected)) - Number(Boolean(a.corrected)) || b.createdAt - a.createdAt);
const fewShot: FewShot[] = [];
const usedCoaches = new Set<string>();
const usedKinds = new Set<string>();
const take = (e: Example) => { fewShot.push({ input: e.input, label: e.label }); usedCoaches.add(creatorOf(e.input)); usedKinds.add(e.label.category); };
const wanted = Number(values.examples) || 0;
const rounds = pool.find((e) => e.label.blocks.some((b) => b.rounds > 1));
if (rounds && wanted) take(rounds);
for (const e of pool) if (fewShot.length < wanted && !usedKinds.has(e.label.category) && !usedCoaches.has(creatorOf(e.input)) && !fewShot.some((f) => f.input === e.input)) take(e);
for (const e of pool) if (fewShot.length < wanted && !usedCoaches.has(creatorOf(e.input)) && !fewShot.some((f) => f.input === e.input)) take(e);
console.log(`Worked examples for "ex" settings: ${fewShot.length} (${[...usedCoaches].join(', ')}).`);
if (values['save-few-shot']) {
  await writeFile(path.join(dataDir, 'few-shot.json'), JSON.stringify(fewShot, null, 2));
  console.log(`Saved them as ${path.join(dataDir, 'few-shot.json')} (what the server uses with Haiku).`);
}
console.log(`Testing ${picked.length} posts from ${new Set(picked.map((p) => creatorOf(p.ex.input))).size} coaches, ${picked.filter((p) => p.ex.corrected).length} with your fixes.`);
console.log(`Settings: today (${TODAY.name}, 24 stills) vs ${configs.map((c) => c.name).join(', ')}\n`);

const client = claudeClient();
const per = new Map<string, { scores: Score[]; fixScores: Score[]; cost: number[]; seconds: number[]; drift: number[]; failed: number; escalated: number }>();
// 'today' is the reference run; a setting named like today's (sonnet:medium) is its second run.
for (const k of ['today', ...configs.map((c) => c.name)]) per.set(k, { scores: [], fixScores: [], cost: [], seconds: [], drift: [], failed: 0, escalated: 0 });
const rows: Record<string, unknown>[] = [];

for (const [i, { ex, video }] of picked.entries()) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'model-test-'));
  console.log(`${i + 1}/${picked.length} ${creatorOf(ex.input)} ${ex.sourceUrl ?? ''}${ex.corrected ? ' (fixed by you)' : ''}`);
  const row: Record<string, unknown> = { id: ex.id, sourceUrl: ex.sourceUrl, results: {} };
  try {
    const d = await duration(video);
    const cuts = cutsFrom(ex.input);
    const all = await stillsEverySecond(video, dir);
    const clipMedia = { duration: d, cuts };
    const stillsFor = (n: number) => pickStills(all, cuts, d, n, 1);
    const today = await ask(client, ex, stillsFor(24), dir, clipMedia, TODAY);
    const t = per.get('today')!;
    t.cost.push(today.cost);
    t.seconds.push(today.seconds);
    if (ex.corrected) t.fixScores.push(scorePlan(today.plan, ex.label));
    (row.results as Record<string, unknown>).today = today;
    for (const c of configs) {
      const k = c.name;
      const r = per.get(k)!;
      try {
        const out = await ask(client, ex, stillsFor(c.stills), dir, clipMedia, c);
        const s = scorePlan(out.plan, today.plan);
        r.scores.push(s);
        r.cost.push(out.cost);
        r.seconds.push(out.seconds);
        if (out.escalated) r.escalated++;
        const drift = clipDrift(today.plan, out.plan);
        if (drift != null) r.drift.push(drift);
        if (ex.corrected) r.fixScores.push(scorePlan(out.plan, ex.label));
        const lost = missing(today.plan, out.plan);
        const added = missing(out.plan, today.plan);
        console.log(`  ${k.padEnd(18)} overall ${pct(s.overall)}, names ${pct(s.names)}, rounds ${pct(s.rounds)}, ${usd(out.cost)}, ${out.seconds.toFixed(0)} s${out.escalated ? ', asked Sonnet' : ''}${lost.length || added.length ? `  (only today: ${lost.join(', ') || '-'}; only here: ${added.join(', ') || '-'})` : ''}`);
        (row.results as Record<string, unknown>)[k] = { ...out, score: s, onlyToday: lost, onlyHere: added };
      } catch (e) {
        r.failed++;
        console.log(`  ${k.padEnd(18)} failed: ${(e as Error).message}`);
        (row.results as Record<string, unknown>)[k] = { error: (e as Error).message };
      }
    }
  } catch (e) {
    console.log(`  failed: ${(e as Error).message}`);
    row.error = (e as Error).message;
  } finally {
    rows.push(row);
    await rm(dir, { recursive: true, force: true });
  }
}

console.log('\n=== Summary (each setting compared with today\'s workout) ===');
const t = per.get('today')!;
console.log(`today (sonnet:medium)   ${usd(avg(t.cost))} per import, ${avg(t.seconds).toFixed(0)} s`);
for (const c of configs) {
  const r = per.get(c.name)!;
  if (!r.scores.length) continue;
  const a = averageScores(r.scores);
  const fix = r.fixScores.length ? `, vs your fixes ${pct(averageScores(r.fixScores).overall)}` : '';
  console.log(`${c.name.padEnd(22)}  overall ${pct(a.overall)}, names ${pct(a.names)}, amounts ${pct(a.amount)}, sets ${pct(a.sets)}, rounds ${pct(a.rounds)}, clip edges moved ${avg(r.drift).toFixed(1)} s, ${usd(avg(r.cost))} per import (${pct(avg(r.cost) / Math.max(1e-9, avg(t.cost)))} of today), ${avg(r.seconds).toFixed(0)} s${r.escalated ? `, Sonnet asked on ${r.escalated} of ${r.scores.length}` : ''}${r.failed ? `, ${r.failed} failed` : ''}${fix}`);
}
if (t.fixScores.length) console.log(`today vs your fixes     overall ${pct(averageScores(t.fixScores).overall)}`);
if (configs.some((c) => c.name === TODAY.name)) console.log(`\nThe ${TODAY.name} line is today's setting run again: a setting that scores about as well changes the workouts no more than Claude does by itself.`);

const outDir = path.join(dataDir, 'eval');
await mkdir(outDir, { recursive: true });
const out = path.join(outDir, `model-test-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
await writeFile(out, JSON.stringify({ configs: [TODAY, ...configs], fewShot, rows }, null, 2));
console.log(`\nDetails: ${out}`);
