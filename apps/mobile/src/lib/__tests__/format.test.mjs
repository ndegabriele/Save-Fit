import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distanceLabel, exerciseMeta, workLabel } from '../format.ts';

test('distance labels read as metres, then kilometres', () => {
  assert.equal(distanceLabel(50), '50 m');
  assert.equal(distanceLabel(400), '400 m');
  assert.equal(distanceLabel(1000), '1 km');
  assert.equal(distanceLabel(1500), '1.5 km');
  assert.equal(distanceLabel(21100), '21 km');
});

test('exercise meta shows distance instead of reps', () => {
  const base = { durationSec: 40, reps: 10, sets: 1, restSec: 0, perSide: false };
  assert.equal(workLabel({ ...base, mode: 'distance', distanceM: 400 }), '400 m');
  assert.equal(exerciseMeta({ ...base, mode: 'distance', distanceM: 250, sets: 3, restSec: 60, steps: [] }), '3 × 250 m · 1 min rest');
});
