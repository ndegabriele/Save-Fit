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

test('a timed part shows its clock as a gym clock does: For time counts up, the rest count down', async () => {
  const { partClockLabel, repClockText } = await import('../format.ts');
  assert.equal(partClockLabel({ format: 'amrap', sec: 462, countsUp: false, capSec: null }, 3), 'AMRAP · 7:42 left · Round 3');
  assert.equal(partClockLabel({ format: 'emom', sec: 490, countsUp: false, capSec: null }, 1), 'EMOM · 8:10 left');
  assert.equal(partClockLabel({ format: 'tabata', sec: 160, countsUp: false, capSec: null }, 1), 'Tabata · 2:40 left');
  assert.equal(partClockLabel({ format: 'for_time', sec: 192.6, countsUp: true, capSec: 720 }, 1), 'For time · 3:12 · 12:00 cap');
  assert.equal(partClockLabel({ format: 'for_time', sec: 59.9, countsUp: true, capSec: null }, 1), 'For time · 0:59');
  // The clock under a rep move.
  assert.equal(repClockText({ intervalLeft: 41.2, partClock: null, repElapsed: 5 }), '0:42 left');
  assert.equal(repClockText({ intervalLeft: null, partClock: { format: 'amrap', sec: 61.5, countsUp: false }, repElapsed: 5 }), '1:02 left');
  assert.equal(repClockText({ intervalLeft: null, partClock: { format: 'for_time', sec: 75.9, countsUp: true }, repElapsed: 5 }), '1:15');
  assert.equal(repClockText({ intervalLeft: null, partClock: null, repElapsed: 7.4 }), '0:07');
});
