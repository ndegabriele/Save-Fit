/**
 * The posts model-test runs on, shared with the answer-checking page (gold.ts) so both see the same
 * ones: downloaded imports on this Mac that have a saved example, every one you checked first, then
 * one per coach in turn.
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { cleanSourceUrl, framesDir, loadExamples, type Example } from '../src/dataset.ts';

export const creatorOf = (input: string) => input.match(/^Creator: (.+)$/m)?.[1]?.trim() ?? '?';

/**
 * A post to test: its downloaded video (bulk imports on this Mac), or else the stills the live server
 * kept with its example (dataset/frames/<id>, copied from the server), which are the stills Claude saw.
 */
export interface TestPost { ex: Example; video: string | null; frames: { file: string; t: number }[]; job: string }

/** Below this many kept stills an example from the server isn't worth testing on. */
const MIN_FRAMES = 6;

export async function pickTestPosts(dataDir: string, limit: number): Promise<{ picked: TestPost[]; byLink: Map<string, Example> }> {
  // Saved examples by link (with your fixes applied where you made one), and the downloaded imports that have one.
  const byLink = new Map<string, Example>();
  for (const ex of await loadExamples(dataDir, { corrections: true })) if (ex.sourceUrl && ex.label.isWorkout) byLink.set(ex.sourceUrl, ex);
  const jobsDir = path.join(dataDir, 'jobs');
  const found: TestPost[] = [];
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
        found.push({ ex, video, frames: [], job: id });
      }
    } catch {
      // A job without its details can't be matched to its example.
    }
  }
  // Imports from the live server (no video here, only their kept stills).
  for (const ex of byLink.values()) {
    if (seen.has(ex.id) || (ex.frameFiles?.length ?? 0) < MIN_FRAMES) continue;
    const dir = framesDir(dataDir, ex.id);
    const frames = (ex.frameFiles ?? []).map((f) => ({ file: path.join(dir, f.file), t: f.t })).filter((f) => existsSync(f.file));
    if (frames.length < MIN_FRAMES) continue;
    seen.add(ex.id);
    found.push({ ex, video: null, frames, job: `ex-${ex.id}` });
  }
  // Every post you checked first (so the same posts stay in the test once checked), then one per
  // coach in turn, newest first.
  const newest = (a: TestPost, b: TestPost) => b.ex.createdAt - a.ex.createdAt;
  const picked: TestPost[] = found.filter((f) => f.ex.corrected).sort(newest).slice(0, limit);
  const byCoach = new Map<string, TestPost[]>();
  for (const f of found.filter((x) => !x.ex.corrected).sort(newest)) {
    const k = creatorOf(f.ex.input);
    byCoach.set(k, [...(byCoach.get(k) ?? []), f]);
  }
  while (picked.length < limit && [...byCoach.values()].some((l) => l.length)) for (const l of byCoach.values()) if (l.length && picked.length < limit) picked.push(l.shift()!);
  return { picked, byLink };
}

/** Names you marked "also OK" on the checking page, by post link, then by the name in your answer. */
export type Aliases = Record<string, Record<string, string[]>>;
export const aliasesFile = (dataDir: string) => path.join(dataDir, 'dataset', 'gold-aliases.json');
export async function loadAliases(dataDir: string): Promise<Aliases> {
  try {
    return JSON.parse(await readFile(aliasesFile(dataDir), 'utf8')) as Aliases;
  } catch {
    return {};
  }
}
