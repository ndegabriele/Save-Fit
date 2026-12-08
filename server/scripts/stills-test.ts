/**
 * Does Claude need every still? Re-runs saved imports with the stills a streamed import sends today
 * (one a second, picked per shot, at most 24) and with repeat stills dropped (dropRepeats), and compares
 * the workouts and the cost. Each post is also run twice with today's stills, to see how much Claude's
 * answer changes by itself, so a difference with fewer stills can be told apart from normal variation.
 *
 *   npm run stills-test                 # 15 posts, about $2 of Claude usage
 *   npm run stills-test -- --dry        # no Claude at all: only how many stills each setting keeps
 *   npm run stills-test -- --limit 8 --threshold 0.04 --gap 4
 *   npm run stills-test -- --width 384  # keep every still, but smaller (instead of dropping repeats)
 *
 * Uses the imports downloaded on this Mac (data/jobs/<id>/video.mp4) that have a saved example in
 * data/dataset (bulk imports do). Needs ANTHROPIC_API_KEY in server/.env and ffmpeg.
 * Prints a summary and keeps the details in data/eval/stills-test-<time>.json.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type Anthropic from '@anthropic-ai/sdk';
import { refineClips } from '../src/clips.ts';
import { askJson, type Call, claudeClient, EFFORT, logCost, MODEL, SYSTEM_PROMPT, shotLabel } from '../src/convert.ts';
import { cleanSourceUrl, loadExamples, type Example } from '../src/dataset.ts';
import { exerciseKey } from '../src/library.ts';
import { dropRepeats, pickStills } from '../src/media.ts';
import { PlanSchema, type WorkoutPlan } from '../src/schema.ts';
import { averageScores, scorePlan, type Score } from '../src/score.ts';

const { values } = parseArgs({
  options: {
    data: { type: 'string', default: process.env.DATA_DIR || './data' },
    limit: { type: 'string', default: '15' },
    threshold: { type: 'string', default: '0.05' },
    gap: { type: 'string', default: '4' },
    // Instead of dropping repeats, send every still at this width (px) in the "fewer" run.
    width: { type: 'string' },
    dry: { type: 'boolean', default: false },
    // Skip the second run with today's stills (cheaper, but no measure of normal variation).
    'no-repeat': { type: 'boolean', default: false },
  },
});
const dataDir = path.resolve(values.data!);
const limit = Number(values.limit) || 15;
const threshold = Number(values.threshold);
const gap = Number(values.gap);
const width = values.width ? Number(values.width) : null;
const SIG_W = 32;
const SIG_H = 32;

function run(cmd: string, args: string[]): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args);
    const out: Buffer[] = [];
    let err = '';
    p.stdout.on('data', (d: Buffer) => out.push(d));
    p.stderr.on('data', (d: Buffer) => (err += d.toString()));
    p.on('error', (e) => resolve({ code: -1, stdout: Buffer.alloc(0), stderr: e.message }));
    p.on('close', (code) => resolve({ code: code ?? -1, stdout: Buffer.concat(out), stderr: err }));
  });
}

async function duration(video: string): Promise<number | null> {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', video]);
  const d = Number(r.stdout.toString().trim());
  return r.code === 0 && d > 0 ? d : null;
}

/** One 512 px still a second, like the phone takes from its player. */
async function stillsEverySecond(video: string, dir: string): Promise<{ file: string; t: number }[]> {
  const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-an', '-vf', 'fps=1,scale=512:-2', '-q:v', '5', path.join(dir, 's_%03d.jpg')]);
  if (r.code !== 0) throw new Error(`ffmpeg couldn't read the video: ${r.stderr.slice(-200)}`);
  const files = (await readdir(dir)).filter((f) => /^s_\d+\.jpg$/.test(f)).sort();
  return files.map((file, i) => ({ file, t: i }));
}

/** Smaller copies of the stills (same times), for the --width run. */
async function shrink(frames: { file: string; t: number }[], dir: string, w: number): Promise<{ file: string; t: number }[]> {
  return Promise.all(
    frames.map(async (f) => {
      const file = `w${w}_${f.file}`;
      const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(dir, f.file), '-vf', `scale=${w}:-2`, '-q:v', '5', path.join(dir, file)]);
      if (r.code !== 0) throw new Error(`couldn't shrink ${f.file}`);
      return { file, t: f.t };
    }),
  );
}

/** A tiny grey copy of a still, to tell whether the picture changed. */
async function signature(file: string): Promise<Uint8Array> {
  const r = await run('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', `scale=${SIG_W}:${SIG_H},format=gray`, '-f', 'rawvideo', '-']);
  if (r.code !== 0 || r.stdout.length !== SIG_W * SIG_H) throw new Error(`couldn't read ${path.basename(file)}`);
  return new Uint8Array(r.stdout);
}

function cutsFrom(input: string): number[] {
  const m = input.match(/Scene cuts at \(s\): ([^\n]+)/);
  return m ? m[1]!.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n)) : [];
}

const creatorOf = (input: string) => input.match(/^Creator: (.+)$/m)?.[1]?.trim() ?? '?';

/** The same request a streamed import makes, with the post's saved text and the given stills. */
async function ask(client: Anthropic, ex: Example, frames: { file: string; t: number }[], dir: string, clipMedia: { duration: number | null; cuts: number[] }) {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [{ type: 'text', text: ex.input || 'No caption available.' }];
  for (const f of frames) {
    content.push({ type: 'text', text: `Frame at ${f.t}s${shotLabel(f.t, clipMedia)}` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: (await readFile(path.join(dir, f.file))).toString('base64') } });
  }
  content.push({ type: 'text', text: 'Turn this into a structured workout.' });
  const calls: Call[] = [];
  const started = Date.now();
  const plan = await askJson(client, { model: MODEL, system: SYSTEM_PROMPT, content, schema: PlanSchema, effort: EFFORT, maxTokens: 16000, serverFallback: true }, calls);
  const refined = refineClips(plan, { ...clipMedia, frames });
  const cost = logCost(calls, `${(ex.sourceUrl ?? '').replace(/^https?:\/\/(www\.)?/, '').slice(0, 50)} (${frames.length} stills)`);
  return {
    plan: refined as WorkoutPlan,
    cost,
    inputTokens: calls.reduce((n, c) => n + c.input + (c.cacheRead ?? 0), 0),
    outputTokens: calls.reduce((n, c) => n + c.output, 0),
    seconds: (Date.now() - started) / 1000,
  };
}

type Ex = WorkoutPlan['blocks'][number]['exercises'][number];
const moves = (p: WorkoutPlan): Ex[] => p.blocks.flatMap((b) => b.exercises);

/** Moves in `a` with no move of the same name in `b`. */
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
    if (e.clipStartSec != null && e.clipEndSec != null && o.clipStartSec != null && o.clipEndSec != null) {
      diffs.push((Math.abs(e.clipStartSec - o.clipStartSec) + Math.abs(e.clipEndSec - o.clipEndSec)) / 2);
    }
  }
  return diffs.length ? diffs.reduce((s, d) => s + d, 0) / diffs.length : null;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const usd = (n: number) => `$${n.toFixed(3)}`;
const avg = (ns: number[]) => (ns.length ? ns.reduce((s, n) => s + n, 0) / ns.length : 0);

// Saved examples by link, and the downloaded imports on this Mac that have one.
const byLink = new Map<string, Example>();
for (const ex of await loadExamples(dataDir, { corrections: false })) if (ex.sourceUrl && ex.label.isWorkout) byLink.set(ex.sourceUrl, ex);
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

// Spread the posts over as many coaches as possible: one per coach in turn.
const byCoach = new Map<string, { ex: Example; video: string }[]>();
for (const f of found.sort((a, b) => b.ex.createdAt - a.ex.createdAt)) {
  const k = creatorOf(f.ex.input);
  byCoach.set(k, [...(byCoach.get(k) ?? []), f]);
}
const picked: { ex: Example; video: string }[] = [];
while (picked.length < limit && [...byCoach.values()].some((l) => l.length)) for (const l of byCoach.values()) if (l.length && picked.length < limit) picked.push(l.shift()!);

console.log(`${found.length} downloaded imports have a saved example; testing ${picked.length} from ${new Set(picked.map((p) => creatorOf(p.ex.input))).size} coaches.`);
console.log(
  width
    ? `"Fewer" run = every still of today, but ${width} px wide instead of 512.\n`
    : `Fewer stills = first still of every shot, then only when the picture changes by over ${threshold} (or every ${gap} s at least).\n`,
);

const client = values.dry ? null : claudeClient();
const rows: Record<string, unknown>[] = [];
const scoresFewer: Score[] = [];
const scoresAgain: Score[] = [];
const sweep = [0.03, 0.05, 0.08, 0.12];
const sweepKept: number[][] = sweep.map(() => []);
const stillsNow: number[] = [];
const stillsFewer: number[] = [];
const costNow: number[] = [];
const costFewer: number[] = [];
const driftFewer: number[] = [];
const driftAgain: number[] = [];

for (const [i, { ex, video }] of picked.entries()) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'stills-test-'));
  const label = `${i + 1}/${picked.length} ${creatorOf(ex.input)} ${ex.sourceUrl ?? ''}`;
  try {
    const d = await duration(video);
    const cuts = cutsFrom(ex.input);
    const all = await stillsEverySecond(video, dir);
    const now = pickStills(all, cuts, d, 24, 1);
    const signed = await Promise.all(now.map(async (f) => ({ ...f, sig: await signature(path.join(dir, f.file)) })));
    const fewer = width ? await shrink(now, dir, width) : dropRepeats(signed, cuts, threshold, gap).map(({ sig: _sig, ...f }) => f);
    sweep.forEach((t, k) => sweepKept[k]!.push(dropRepeats(signed, cuts, t, gap).length));
    stillsNow.push(now.length);
    stillsFewer.push(fewer.length);
    console.log(`${label}\n  ${d ? Math.round(d) : '?'} s, ${cuts.length + 1} shots: ${now.length} stills today, ${fewer.length} ${width ? `at ${width} px` : 'with repeats dropped'}`);
    if (!client) {
      rows.push({ id: ex.id, sourceUrl: ex.sourceUrl, stillsNow: now.length, stillsFewer: fewer.length, keptTimes: fewer.map((f) => f.t) });
      continue;
    }
    const clipMedia = { duration: d, cuts };
    const a = await ask(client, ex, now, dir, clipMedia);
    const again = values['no-repeat'] ? null : await ask(client, ex, now, dir, clipMedia);
    const b = await ask(client, ex, fewer, dir, clipMedia);
    const sFewer = scorePlan(b.plan, a.plan);
    scoresFewer.push(sFewer);
    costNow.push(a.cost);
    costFewer.push(b.cost);
    const df = clipDrift(a.plan, b.plan);
    if (df != null) driftFewer.push(df);
    let line = `  fewer vs today: overall ${pct(sFewer.overall)}, names ${pct(sFewer.names)}, cost ${usd(a.cost)} → ${usd(b.cost)}`;
    if (again) {
      const sAgain = scorePlan(again.plan, a.plan);
      scoresAgain.push(sAgain);
      const da = clipDrift(a.plan, again.plan);
      if (da != null) driftAgain.push(da);
      line += `  |  today run twice: overall ${pct(sAgain.overall)}, names ${pct(sAgain.names)}`;
    }
    console.log(line);
    const lost = missing(a.plan, b.plan);
    const added = missing(b.plan, a.plan);
    if (lost.length || added.length) console.log(`  moves only with today's stills: ${lost.join(', ') || 'none'}; only with fewer: ${added.join(', ') || 'none'}`);
    if (again) {
      const lostAgain = missing(a.plan, again.plan);
      if (lostAgain.length) console.log(`  (run twice, the second run also differed: ${lostAgain.join(', ')})`);
    }
    rows.push({
      id: ex.id,
      sourceUrl: ex.sourceUrl,
      stillsNow: now.length,
      stillsFewer: fewer.length,
      keptTimes: fewer.map((f) => f.t),
      today: a,
      todayAgain: again,
      fewer: b,
      scoreFewer: sFewer,
      scoreAgain: scoresAgain.at(-1) ?? null,
      onlyToday: lost,
      onlyFewer: added,
    });
  } catch (e) {
    console.log(`${label}\n  failed: ${(e as Error).message}`);
    rows.push({ id: ex.id, sourceUrl: ex.sourceUrl, error: (e as Error).message });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

console.log('\n=== Summary ===');
console.log(`Stills per post: ${avg(stillsNow).toFixed(1)} today → ${avg(stillsFewer).toFixed(1)} with repeats dropped (${pct(1 - avg(stillsFewer) / Math.max(1, avg(stillsNow)))} fewer)`);
console.log(`Other settings (stills kept on average): ${sweep.map((t, k) => `${t} → ${avg(sweepKept[k]!).toFixed(1)}`).join(', ')}`);
if (scoresFewer.length) {
  const f = averageScores(scoresFewer);
  console.log(`Cost per import: ${usd(avg(costNow))} today → ${usd(avg(costFewer))} ${width ? `at ${width} px` : "with fewer stills"}`);
  console.log(`${width ? `${width} px` : "Fewer"} vs today:        overall ${pct(f.overall)}, names ${pct(f.names)}, amounts ${pct(f.amount)}, sets ${pct(f.sets)}, rounds ${pct(f.rounds)}, clip edges moved ${avg(driftFewer).toFixed(1)} s`);
  if (scoresAgain.length) {
    const a = averageScores(scoresAgain);
    console.log(`Today's stills, twice:   overall ${pct(a.overall)}, names ${pct(a.names)}, amounts ${pct(a.amount)}, sets ${pct(a.sets)}, rounds ${pct(a.rounds)}, clip edges moved ${avg(driftAgain).toFixed(1)} s`);
    console.log('If the two lines are close, fewer stills changed the workouts no more than Claude changes them by itself.');
  }
}

const outDir = path.join(dataDir, 'eval');
await mkdir(outDir, { recursive: true });
const out = path.join(outDir, `stills-test-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
await writeFile(out, JSON.stringify({ threshold, gap, model: MODEL, effort: EFFORT, rows }, null, 2));
console.log(`\nDetails: ${out}`);
