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

test('timed formats say so on the round pill', async () => {
  const { roundsLabel } = await import('../format.ts');
  const b = (x) => ({ rounds: 1, restBetweenRoundsSec: 0, format: null, timeCapSec: null, everySec: null, ...x });
  assert.equal(roundsLabel(b({})), null);
  assert.equal(roundsLabel(b({ rounds: 3, restBetweenRoundsSec: 60 })), '3 rounds · 1 min rest');
  assert.equal(roundsLabel(b({ format: 'amrap', rounds: 8, timeCapSec: 1200 })), 'AMRAP 20 min · about 8 rounds');
  assert.equal(roundsLabel(b({ format: 'emom', rounds: 10, everySec: 180, timeCapSec: 1800 })), 'EMOM 30 min · every 3 min');
  assert.equal(roundsLabel(b({ format: 'emom', rounds: 12, everySec: 60 })), 'EMOM 12 min');
  assert.equal(roundsLabel(b({ format: 'for_time', timeCapSec: 900 })), 'For time · 15 min cap');
  assert.equal(roundsLabel(b({ format: 'tabata', rounds: 8 })), 'Tabata · 8 rounds');
});

test('a timed format keeps only the fields that fit it', async () => {
  const { normalizeFormat } = await import('../normalize.ts');
  assert.deepEqual(normalizeFormat({ format: 'amrap', timeCapSec: 1200, everySec: 60 }), { format: 'amrap', timeCapSec: 1200, everySec: null });
  assert.deepEqual(normalizeFormat({ format: 'emom', timeCapSec: 1800 }), { format: 'emom', timeCapSec: 1800, everySec: 60 });
  assert.deepEqual(normalizeFormat({ format: 'tabata', timeCapSec: 240 }), { format: 'tabata', timeCapSec: null, everySec: null });
  assert.deepEqual(normalizeFormat({ format: 'circuit', timeCapSec: 600 }), { format: null, timeCapSec: null, everySec: null });
  assert.deepEqual(normalizeFormat({}), { format: null, timeCapSec: null, everySec: null });
});
