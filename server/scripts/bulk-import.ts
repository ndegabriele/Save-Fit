/**
 * Imports a list of reels with Claude, one after another, to grow the training set.
 *
 *   npm run bulk-import -- links.txt
 *
 * links.txt holds the links, one per line (anything else in the file is ignored, so a pasted
 * note or chat export works too). Links already in the dataset are skipped, so the same file
 * can be run again after adding more. Each finished import is saved as a training example
 * (data/dataset), with its frames and on-screen text, exactly like an import from the app.
 * The workouts are not added to the app's library.
 *
 * Needs ANTHROPIC_API_KEY in server/.env. Runs 3 at a time (PARALLEL=1..4; CONCURRENCY=3 lets the
 * server actually run 3). Ctrl + C stops it; run it again to carry on.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadExamples } from '../src/dataset.ts';
import { createJob, DATA_DIR, getJob } from '../src/jobs.ts';

const file = process.argv[2];
if (!file) {
  console.error('Give it a file of links: npm run bulk-import -- links.txt');
  process.exit(1);
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error('Add ANTHROPIC_API_KEY=sk-ant-... to server/.env first.');
  process.exit(1);
}
if (process.env.IMPORT_ENGINE === 'local' || process.env.DATASET === 'off') {
  console.error('Bulk import is for collecting Claude examples: unset IMPORT_ENGINE=local and DATASET=off.');
  process.exit(1);
}

/** The same reel can be shared with different tracking parameters, so compare without them. */
function linkKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

const text = await readFile(path.resolve(file), 'utf8');
const links = (text.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []).map((l) => l.replace(/[.,;]+$/, ''));
const done = new Set((await loadExamples(DATA_DIR)).map((ex) => (ex.sourceUrl ? linkKey(ex.sourceUrl) : '')));
const unique = [...new Map(links.map((l) => [linkKey(l), l])).values()];
const todo = unique.filter((l) => !done.has(linkKey(l)));

console.log(`${unique.length} different links in ${file}: ${unique.length - todo.length} already in the dataset, ${todo.length} to import.`);
let ok = 0;
let failed = 0;
const started = Date.now();
// Several at once: most of an import is waiting on the download and on Claude, not on the Mac.
// The server's own job queue caps how many really run together (CONCURRENCY, default 2).
const PARALLEL = Math.max(1, Math.min(4, Number(process.env.PARALLEL || 3)));
let next = 0;
let finished = 0;
let stop = false;
async function worker() {
  while (!stop && next < todo.length) {
    const url = todo[next++]!;
    const job = await createJob(url, null, process.env.ANTHROPIC_API_KEY, null, null, null, true);
    let current = job;
    while (current.status === 'pending') {
      await new Promise((r) => setTimeout(r, 2000));
      current = (await getJob(job.id)) ?? { ...current, status: 'failed', error: 'Job disappeared.' };
    }
    if (current.status === 'done') ok++;
    else failed++;
    finished++;
    const what = current.status === 'done' ? `saved: ${(current.workout as { title?: string } | undefined)?.title ?? 'workout'}` : `skipped: ${current.error}`;
    console.log(`  ${finished}/${todo.length} ${what}  ${url}`);
    if (/API key was rejected|out of credit/.test(current.error ?? '')) {
      if (!stop) console.error('Stopping: fix the key or credit, then run it again.');
      stop = true;
    }
  }
}
await Promise.all(Array.from({ length: PARALLEL }, worker));
const mins = ((Date.now() - started) / 60000).toFixed(1);
const total = (await loadExamples(DATA_DIR)).length;
console.log(`\nDone in ${mins} min: ${ok} saved, ${failed} skipped. The dataset now has ${total} examples.`);
console.log('Next: npm run export-dataset, then retrain (docs/LOCAL-MODEL.md).');
