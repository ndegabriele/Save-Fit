/**
 * Scores the local model against the saved dataset (Claude's answers), field by field.
 *
 *   npm run eval -- --label qwen3-0.6b            # model already running in llama-server
 *   npm run eval -- --label smollm2-360m --limit 20 --url http://127.0.0.1:8081
 *
 * Prints one summary line per run and keeps the details in DATA_DIR/eval/:
 *   <label>-<time>.json  every example's answer and score
 *   summary.csv          one line per run, to compare models side by side
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { framesDir, loadExamples, splitOf, type Example } from '../src/dataset.ts';
import { askLocal, expandPlan, LOCAL_URL, toMini } from '../src/local.ts';
import { averageScores, SCORE_FIELDS, scorePlan, type Score } from '../src/score.ts';

const { values } = parseArgs({
  options: {
    label: { type: 'string', default: process.env.LOCAL_LLM_MODEL || 'local' },
    url: { type: 'string', default: LOCAL_URL },
    limit: { type: 'string' },
    // all (default) for an untrained model; test for a fine-tuned one, so it's scored on workouts it never saw.
    split: { type: 'string', default: 'all' },
    data: { type: 'string', default: process.env.DATA_DIR || './data' },
    // For vision models: send up to this many saved frames with each post (0 = text only).
    frames: { type: 'string', default: '0' },
  },
});

const dataDir = path.resolve(values.data!);
const maxFrames = Number(values.frames) || 0;
const examples = (await loadExamples(dataDir))
  .filter((ex) => values.split === 'all' || splitOf(ex.id) === values.split)
  // A vision test only makes sense on examples that kept their frames.
  .filter((ex) => !maxFrames || ex.frameFiles?.length)
  .slice(0, values.limit ? Number(values.limit) : undefined);
if (!examples.length) {
  console.error(
    maxFrames
      ? 'No examples with saved frames. New imports save them; for older ones run npm run reread-dataset.'
      : `No examples in ${path.join(dataDir, 'dataset')}. Import some workouts with the Claude engine first: each one is saved as an example.`,
  );
  process.exit(1);
}

console.log(`Scoring "${values.label}"${maxFrames ? ` with up to ${maxFrames} frames each` : ''} at ${values.url} on ${examples.length} example${examples.length === 1 ? '' : 's'}...`);
const rows: { id: string; sourceUrl: string | null; ms: number; outputTokens: number | null; error?: string; score: Score; answer?: unknown; expected?: unknown }[] = [];
const zero: Score = { isWorkout: false, names: 0, mode: 0, amount: 0, sets: 0, rest: 0, perSide: 0, rounds: 0, overall: 0 };

for (const [i, ex] of examples.entries()) {
  try {
    const r = await askLocal(ex.input, { url: values.url, images: maxFrames ? await loadFrames(ex, maxFrames) : undefined });
    const score = scorePlan(expandPlan(r.plan, { uploader: null, handle: null }), ex.label);
    rows.push({ id: ex.id, sourceUrl: ex.sourceUrl, ms: r.ms, outputTokens: r.outputTokens, score, answer: r.plan, expected: toMini(ex.label) });
    console.log(`  ${i + 1}/${examples.length} overall ${pct(score.overall)}  names ${pct(score.names)}  ${(r.ms / 1000).toFixed(1)}s`);
  } catch (e) {
    const error = (e as Error).message;
    rows.push({ id: ex.id, sourceUrl: ex.sourceUrl, ms: 0, outputTokens: null, error, score: zero });
    console.log(`  ${i + 1}/${examples.length} failed: ${error}`);
    if (/isn't reachable/.test(error)) break;
  }
}

const avg = averageScores(rows.map((r) => r.score));
const times = rows.filter((r) => !r.error).map((r) => r.ms).sort((a, b) => a - b);
const median = times.length ? times[Math.floor(times.length / 2)] : 0;
const failed = rows.filter((r) => r.error).length;

console.log(`\n${values.label}: overall ${pct(avg.overall)} | ${SCORE_FIELDS.filter((k) => k !== 'overall').map((k) => `${k} ${pct(avg[k])}`).join(' | ')}`);
console.log(`median ${(median / 1000).toFixed(1)}s per import, ${failed} failed of ${rows.length}`);

const outDir = path.join(dataDir, 'eval');
await mkdir(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
await writeFile(path.join(outDir, `${values.label.replace(/[^\w.-]+/g, '_')}-${stamp}.json`), JSON.stringify({ label: values.label, url: values.url, average: avg, medianMs: median, rows }, null, 2));
const csv = path.join(outDir, 'summary.csv');
const header = ['time', 'label', 'examples', 'failed', 'medianSec', ...SCORE_FIELDS].join(',');
const line = [new Date().toISOString(), values.label, rows.length, failed, (median / 1000).toFixed(2), ...SCORE_FIELDS.map((k) => avg[k].toFixed(3))].join(',');
const existing = await readFile(csv, 'utf8').catch(() => '');
await writeFile(csv, `${existing || `${header}\n`}${line}\n`);
console.log(`Saved details in ${outDir}`);

function pct(n: number) {
  return `${Math.round(n * 100)}%`;
}

/** Up to n saved frames, spread evenly over the video. */
async function loadFrames(ex: Example, n: number) {
  const all = ex.frameFiles ?? [];
  const step = all.length / Math.min(n, all.length);
  const picked = Array.from({ length: Math.min(n, all.length) }, (_, i) => all[Math.floor(i * step)]!);
  return Promise.all(picked.map(async (f) => ({ t: f.t, data: await readFile(path.join(framesDir(dataDir, ex.id), f.file)) })));
}
