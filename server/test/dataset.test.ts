import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { cleanSourceUrl, correctionsDir, dayOf, loadExamples, recordCorrection, recordExample, type CorrectionInput } from '../src/dataset.ts';
import type { WorkoutPlan } from '../src/schema.ts';

const plan: WorkoutPlan = {
  isWorkout: true,
  title: 'Kettlebell Finisher',
  category: 'strength',
  difficulty: 'advanced',
  equipment: ['Kettlebell'],
  targetMuscles: [],
  tips: [],
  assumptions: [],
  blocks: [
    {
      title: 'Finisher',
      kind: 'finisher',
      rounds: 1,
      restBetweenRoundsSec: 0,
      exercises: [{ name: 'Halo', mode: 'reps', reps: 10, sets: 1, restSec: 0, perSide: false, equipment: [] }],
    },
  ],
};

test('share tracking is dropped from links', () => {
  assert.equal(cleanSourceUrl('https://www.instagram.com/reel/ABC/?igsh=MXyz123'), 'https://www.instagram.com/reel/ABC/');
  assert.equal(cleanSourceUrl('https://www.tiktok.com/@coach/video/123?_t=8abc&_r=1'), 'https://www.tiktok.com/@coach/video/123');
  assert.equal(cleanSourceUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=tracker'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(cleanSourceUrl('not a link'), null);
});

test('examples keep the day only and a clean link', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ds-'));
  await recordExample(dir, { input: 'x', frames: 0, model: 'm', label: plan, sourceUrl: 'https://www.instagram.com/reel/ABC/?igsh=me' });
  const [ex] = await loadExamples(dir);
  assert.equal(ex!.sourceUrl, 'https://www.instagram.com/reel/ABC/');
  assert.equal(ex!.createdAt, dayOf(Date.now()));
  assert.equal(ex!.createdAt % 86_400_000, 0);
});

test("a user's fix replaces the moves and numbers, not the title", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ds-'));
  await recordExample(dir, { input: 'x', frames: 0, model: 'm', label: plan, sourceUrl: 'https://www.instagram.com/reel/ABC/' });
  const fix: CorrectionInput = {
    url: 'https://www.instagram.com/reel/ABC/?igsh=someone',
    category: 'strength',
    difficulty: 'intermediate',
    equipment: ['Kettlebell'],
    blocks: [
      {
        title: 'Finisher',
        kind: 'finisher',
        rounds: 1,
        restBetweenRoundsSec: 0,
        exercises: [
          {
            name: 'Kettlebell Halo',
            mode: 'reps',
            durationSec: null,
            reps: 5,
            distanceM: null,
            sets: 1,
            restSec: 0,
            perSide: true,
            equipment: ['Kettlebell'],
            clipStartSec: null,
            clipEndSec: null,
          },
        ],
      },
    ],
  };
  assert.equal(await recordCorrection(dir, fix), true);
  const saved = JSON.parse(await readFile(path.join(correctionsDir(dir), (await readdir(correctionsDir(dir)))[0]!), 'utf8'));
  assert.equal(saved.sourceUrl, 'https://www.instagram.com/reel/ABC/');
  assert.equal('url' in saved, false);
  const [ex] = await loadExamples(dir);
  assert.equal(ex!.corrected, true);
  assert.equal(ex!.label.title, 'Kettlebell Finisher');
  assert.equal(ex!.label.difficulty, 'intermediate');
  assert.equal(ex!.label.blocks[0]!.exercises[0]!.reps, 5);
  assert.equal(ex!.label.blocks[0]!.exercises[0]!.perSide, true);
  const [raw] = await loadExamples(dir, { corrections: false });
  assert.equal(raw!.label.blocks[0]!.exercises[0]!.reps, 10);
});
