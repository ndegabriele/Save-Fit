import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { WorkoutPlan } from './schema.ts';

/**
 * Training and test data for the small in-app model. Every Claude import saves one example:
 * the post as text (what a small model will see) and Claude's plan (the answer to learn).
 * Files live in DATA_DIR/dataset, one JSON per import. Set DATASET=off to stop recording.
 * Only derived text is kept, never video or frames.
 */
export interface Example {
  id: string;
  createdAt: number;
  sourceUrl: string | null;
  /** The post as text: caption, creator, scene cuts, subtitles (see describePost). */
  input: string;
  /** How many frames Claude also saw. The small model sees none of them. */
  frames: number;
  /** Which model wrote the label. */
  model: string;
  label: WorkoutPlan;
}

export type Split = 'train' | 'valid' | 'test';

/** Each example always lands in the same split (by id), so test examples never leak into training. */
export function splitOf(id: string): Split {
  const n = (createHash('sha256').update(id).digest()[0] ?? 0) / 256;
  return n < 0.8 ? 'train' : n < 0.9 ? 'valid' : 'test';
}

export const datasetDir = (dataDir: string) => path.join(dataDir, 'dataset');

export async function recordExample(dataDir: string, e: Omit<Example, 'id' | 'createdAt'>): Promise<void> {
  if (process.env.DATASET === 'off' || !e.label.isWorkout) return;
  try {
    const dir = datasetDir(dataDir);
    await mkdir(dir, { recursive: true });
    const example: Example = { id: randomUUID(), createdAt: Date.now(), ...e };
    await writeFile(path.join(dir, `${example.id}.json`), JSON.stringify(example, null, 2));
  } catch (err) {
    // Recording must never break an import.
    console.warn(`[dataset] couldn't save example: ${(err as Error).message}`);
  }
}

export async function loadExamples(dataDir: string): Promise<Example[]> {
  const dir = datasetDir(dataDir);
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json')).sort();
  const out: Example[] = [];
  for (const f of files) {
    try {
      out.push(JSON.parse(await readFile(path.join(dir, f), 'utf8')) as Example);
    } catch {
      console.warn(`[dataset] skipped unreadable ${f}`);
    }
  }
  return out.sort((a, b) => a.createdAt - b.createdAt);
}
