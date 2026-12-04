import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksBlank, MAX_FRAMES, MAX_MARKS, playerTime, shotSpacing, shotsLine, snapSize, thinned } from '../player-shots.ts';

test('the player’s time moves on between its reports only while it plays', () => {
  assert.equal(playerTime({ t: 4, at: 1000, playing: true }, 1600), 4.6);
  assert.equal(playerTime({ t: 4, at: 1000, playing: false }, 1600), 4);
  // A report from a moment in the future (clocks differ by a hair) never moves it back.
  assert.equal(playerTime({ t: 4, at: 1700, playing: true }, 1600), 4);
});

test('snapshots that weigh what the empty box did are blank; a video’s are not', () => {
  const empty = 800;
  assert.equal(looksBlank([810, 820, 790, 805, 830], empty), true);
  assert.equal(looksBlank([2400, 3100, 2800, 900, 2600], empty), false);
  // A black start before the video shows (one in five) is fine.
  assert.equal(looksBlank([820, 2400, 3100, 2800, 2600], empty), false);
  assert.equal(looksBlank([], empty), true);
});

test('a snapshot asked for in points comes out the width wanted in pixels, shaped like the box', () => {
  const size = snapSize({ width: 180, height: 320 }, 64, 3);
  assert.ok(Math.abs(size.width * 3 - 64) < 1e-9);
  assert.ok(Math.abs(size.height / size.width - 320 / 180) < 1e-9);
});

test('marks every quarter second and stills every second, further apart in long videos', () => {
  assert.deepEqual(shotSpacing(30), { mark: 0.25, frame: 1 });
  assert.deepEqual(shotSpacing(120), { mark: 120 / MAX_MARKS, frame: 120 / MAX_FRAMES });
  assert.deepEqual(shotSpacing(0), { mark: 0.25, frame: 1 });
});

test('thinning keeps the first and last and spreads the rest evenly', () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(thinned(items, 4), [0, 3, 6, 9]);
  assert.equal(thinned(items, 20), items);
  assert.deepEqual(thinned(items, 1), [0]);
  assert.equal(thinned(Array.from({ length: 480 }, (_, i) => i), MAX_MARKS).length, MAX_MARKS);
});

test('one line says how the take went', () => {
  assert.equal(
    shotsLine({ frames: 29, marks: 118, reached: 29.4, duration: 31.2, why: 'to the end', markBytes: [2048, 3072, 1024], emptyBytes: 819 }),
    '29 stills and 118 marks over 0:29 of 0:31, to the end; marks 1.0 KB to 3.0 KB, middle 2.0 KB (the empty box 0.8 KB)',
  );
});
