import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExerciseCoaching } from './schema.ts';

/**
 * The exercise library: how to do each exercise (3 short steps, 2 cues, 1 mistake to avoid),
 * saved the first time any import meets it. That part doesn't depend on the video,
 * so a squat costs AI tokens once and every later workout with a squat gets it for free.
 * Stored as one JSON file in DATA_DIR. Delete an entry (or the file) to have it written again.
 */

export interface LibraryEntry extends ExerciseCoaching {
  name: string;
  model: string;
  savedAt: number;
}

let entries: Map<string, LibraryEntry> | null = null;
let file = '';
let writing: Promise<void> = Promise.resolve();

// Words that don't change which movement it is ("Cat-Cow Stretch" is "Cat Cow").
const FILLER = new Set(['the', 'a', 'an', 'with', 'and', 'to', 'of', 'exercise', 'stretch', 'stretching', 'pose', 'hold', 'movement', 'drill', 'flow', 'variation']);

/**
 * "Dumbbell Romanian Deadlifts", "dumbbell romanian deadlift" and "Romanian Deadlift (Dumbbell)"
 * are the same exercise: lower case, singular, no filler words, in any order.
 */
export function exerciseKey(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[()]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .filter((w) => w && !FILLER.has(w));
  return [...new Set(words)].sort().join(' ') || name.toLowerCase().trim();
}

async function load(dataDir: string): Promise<Map<string, LibraryEntry>> {
  // v2 (2026-12-01): much shorter how-tos without muscles, easier/harder or breathing. The old
  // exercise-library.json is left alone and each exercise is written once more, short.
  const target = path.join(dataDir, 'exercise-library-v2.json');
  if (entries && file === target) return entries;
  file = target;
  entries = new Map();
  try {
    const list = JSON.parse(await readFile(file, 'utf8')) as LibraryEntry[];
    for (const e of list) if (e?.name && Array.isArray(e.steps) && e.steps.length) entries.set(exerciseKey(e.name), e);
  } catch {}
  return entries;
}

export async function lookup(dataDir: string, names: string[]): Promise<Map<string, LibraryEntry>> {
  const lib = await load(dataDir);
  const found = new Map<string, LibraryEntry>();
  for (const n of names) {
    const hit = lib.get(exerciseKey(n));
    if (hit) found.set(exerciseKey(n), hit);
  }
  return found;
}

/** Adds entries and writes the file (atomically, one write at a time). */
export async function remember(dataDir: string, list: LibraryEntry[]): Promise<void> {
  if (!list.length) return;
  const lib = await load(dataDir);
  for (const e of list) lib.set(exerciseKey(e.name), e);
  const snapshot = JSON.stringify([...lib.values()], null, 1);
  writing = writing.then(async () => {
    await mkdir(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, snapshot);
    await rename(tmp, file);
  }).catch((e) => console.warn('[library] save failed', e));
  await writing;
}
