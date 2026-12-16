import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { WorkoutPlan } from './schema.ts';

/**
 * Training and test data for the small in-app model. Every Claude import saves one example:
 * the post as text (what a small model will see) and Claude's plan (the answer to learn).
 * Files live in DATA_DIR/dataset, one JSON per import. Set DATASET=off to stop recording.
 * Only imports the user agreed to share are kept (the app's "Help improve imports"), and nothing in an
 * example points back to them: no account, device, IP address or notes, a link without its share
 * tracking, and the day only. Never the user's own videos.
 */
export interface Example {
  id: string;
  /** The day it was saved (midnight UTC), never the exact time. */
  createdAt: number;
  sourceUrl: string | null;
  /** The post as text: caption, creator, scene cuts, subtitles (see describePost). */
  input: string;
  /** How many frames Claude also saw. The small model sees none of them. */
  frames: number;
  /** Which model wrote the label. */
  model: string;
  label: WorkoutPlan;
  /** Frames kept for vision-model tests, in dataset/frames/<id>/ (512px JPEGs with their times). */
  frameFiles?: { file: string; t: number }[];
  /** Set when a user's fix replaced Claude's label (see applyCorrections). */
  corrected?: boolean;
}

/** Midnight UTC of the day `ms` falls on: examples keep the day, never the time. */
export const dayOf = (ms: number) => Math.floor(ms / 86_400_000) * 86_400_000;

/**
 * A post's address without its share tracking (Instagram's igsh, TikTok's _t/_r and the like can name
 * who shared it): host and path only, plus YouTube's video id.
 */
export function cleanSourceUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const v = /(^|\.)youtube\.com$/i.test(u.hostname) ? u.searchParams.get('v') : null;
    return `${u.protocol}//${u.host}${u.pathname}${v ? `?v=${encodeURIComponent(v)}` : ''}`;
  } catch {
    return null;
  }
}

export type Split = 'train' | 'valid' | 'test';

/** Up to n of an example's saved frames, spread evenly over the video. */
export function pickFrames(ex: Example, n: number): { file: string; t: number }[] {
  const all = ex.frameFiles ?? [];
  const count = Math.min(n, all.length);
  const step = all.length / Math.max(1, count);
  return Array.from({ length: count }, (_, i) => all[Math.floor(i * step)]!);
}

/** Each example always lands in the same split (by id), so test examples never leak into training. */
export function splitOf(id: string): Split {
  const n = (createHash('sha256').update(id).digest()[0] ?? 0) / 256;
  return n < 0.8 ? 'train' : n < 0.9 ? 'valid' : 'test';
}

export const datasetDir = (dataDir: string) => path.join(dataDir, 'dataset');

export const framesDir = (dataDir: string, id: string) => path.join(datasetDir(dataDir), 'frames', id);

/** Copies an import's frames next to its example, so vision models can be tested on it later. */
export async function saveFrames(dataDir: string, id: string, from: string, frames: { file: string; t: number }[]): Promise<{ file: string; t: number }[]> {
  if (process.env.DATASET_FRAMES === 'off' || !frames.length) return [];
  const dir = framesDir(dataDir, id);
  await mkdir(dir, { recursive: true });
  const kept: { file: string; t: number }[] = [];
  for (const [i, f] of frames.entries()) {
    const file = `${String(i).padStart(2, '0')}.jpg`;
    try {
      await copyFile(path.join(from, f.file), path.join(dir, file));
      kept.push({ file, t: f.t });
    } catch {
      // A missing frame only means one less image for the test.
    }
  }
  return kept;
}

export async function recordExample(
  dataDir: string,
  e: Omit<Example, 'id' | 'createdAt' | 'frameFiles'>,
  frames?: { dir: string; frames: { file: string; t: number }[] },
): Promise<void> {
  if (process.env.DATASET === 'off' || !e.label.isWorkout) return;
  try {
    const dir = datasetDir(dataDir);
    await mkdir(dir, { recursive: true });
    const id = randomUUID();
    const frameFiles = frames ? await saveFrames(dataDir, id, frames.dir, frames.frames) : [];
    const example: Example = { id, createdAt: dayOf(Date.now()), ...e, sourceUrl: cleanSourceUrl(e.sourceUrl), ...(frameFiles.length ? { frameFiles } : {}) };
    await writeFile(path.join(dir, `${example.id}.json`), JSON.stringify(example, null, 2));
  } catch (err) {
    // Recording must never break an import.
    console.warn(`[dataset] couldn't save example: ${(err as Error).message}`);
  }
}

async function readJsonDir<T>(dir: string): Promise<T[]> {
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json')).sort();
  const out: T[] = [];
  for (const f of files) {
    try {
      out.push(JSON.parse(await readFile(path.join(dir, f), 'utf8')) as T);
    } catch {
      console.warn(`[dataset] skipped unreadable ${f}`);
    }
  }
  return out;
}

/** Examples, oldest first. By default users' fixes replace Claude's label for the same post. */
export async function loadExamples(dataDir: string, { corrections = true } = {}): Promise<Example[]> {
  const examples = (await readJsonDir<Example>(datasetDir(dataDir))).sort((a, b) => a.createdAt - b.createdAt);
  return corrections ? applyCorrections(examples, await readJsonDir<Correction>(correctionsDir(dataDir))) : examples;
}

/**
 * A user's fix of an imported workout, sent by the app when they edit one with "Help improve imports"
 * on. Anonymous like the examples: the post's link, the workout's numbers and moves, the day. No title
 * (it's the user's own text), no account.
 */
const num = (max: number) => z.number().finite().min(0).max(max);
export const CorrectionBody = z.object({
  url: z.string().url().max(2048),
  category: z.enum(['strength', 'hiit', 'cardio', 'mobility', 'core', 'mixed']),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  equipment: z.array(z.string().max(60)).max(30),
  blocks: z
    .array(
      z.object({
        title: z.string().max(80),
        kind: z.enum(['warmup', 'main', 'circuit', 'finisher', 'cooldown']),
        rounds: num(100),
        restBetweenRoundsSec: num(3600),
        format: z.enum(['amrap', 'emom', 'for_time', 'tabata']).nullish(),
        timeCapSec: num(4 * 3600).nullish(),
        everySec: num(3600).nullish(),
        exercises: z
          .array(
            z.object({
              name: z.string().min(1).max(80),
              mode: z.enum(['time', 'reps', 'distance']),
              durationSec: num(36_000).nullable(),
              reps: num(10_000).nullable(),
              distanceM: num(100_000).nullable(),
              sets: num(100),
              restSec: num(3600),
              perSide: z.boolean(),
              equipment: z.array(z.string().max(60)).max(10),
              clipStartSec: num(36_000).nullable(),
              clipEndSec: num(36_000).nullable(),
            }),
          )
          .min(1)
          .max(40),
      }),
    )
    .min(1)
    .max(12),
});
export type CorrectionInput = z.infer<typeof CorrectionBody>;
export interface Correction extends Omit<CorrectionInput, 'url'> {
  id: string;
  createdAt: number;
  sourceUrl: string;
}

export const correctionsDir = (dataDir: string) => path.join(datasetDir(dataDir), 'corrections');

export async function recordCorrection(dataDir: string, input: CorrectionInput): Promise<boolean> {
  const sourceUrl = cleanSourceUrl(input.url);
  if (process.env.DATASET === 'off' || !sourceUrl) return false;
  const { url: _url, ...rest } = input;
  const correction: Correction = { id: randomUUID(), createdAt: dayOf(Date.now()), sourceUrl, ...rest };
  await mkdir(correctionsDir(dataDir), { recursive: true });
  await writeFile(path.join(correctionsDir(dataDir), `${correction.id}.json`), JSON.stringify(correction, null, 2));
  return true;
}

/** The newest fix of each post replaces Claude's moves and numbers; title, coach and tips stay Claude's. */
export function applyCorrections(examples: Example[], corrections: Correction[]): Example[] {
  const latest = new Map<string, Correction>();
  // Keyed by the clean link on both sides: a fix saved with a share-tracking query (?igsh=…) still applies.
  for (const c of [...corrections].sort((a, b) => a.createdAt - b.createdAt)) latest.set(cleanSourceUrl(c.sourceUrl) ?? c.sourceUrl, c);
  return examples.map((ex) => {
    const fix = ex.sourceUrl ? latest.get(cleanSourceUrl(ex.sourceUrl) ?? '') : undefined;
    if (!fix) return ex;
    const label: WorkoutPlan = { ...ex.label, category: fix.category, difficulty: fix.difficulty, equipment: fix.equipment, blocks: fix.blocks };
    return { ...ex, label, corrected: true };
  });
}
