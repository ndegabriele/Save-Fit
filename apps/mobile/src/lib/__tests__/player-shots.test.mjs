import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksBlank, markWaitMs, MAX_AHEAD_S, MAX_FRAMES, MAX_MARKS, MIN_SNAP_MS, playerTime, shotSpacing, shotsLine, SHOTS_RATE, snapSize, thinned } from '../player-shots.ts';

test('the player’s time moves on between its reports only while it plays', () => {
  assert.equal(playerTime({ t: 4, at: 1000, playing: true }, 1600), 4.6);
  assert.equal(playerTime({ t: 4, at: 1000, playing: false }, 1600), 4);
  // A report from a moment in the future (clocks differ by a hair) never moves it back.
  assert.equal(playerTime({ t: 4, at: 1700, playing: true }, 1600), 4);
  // At double speed it moves on twice as fast.
  assert.equal(playerTime({ t: 4, at: 1000, playing: true, r: 2 }, 1400), 4.8);
  // A video that stalls never runs further ahead than a second of video past its last report.
  assert.equal(playerTime({ t: 4, at: 1000, playing: true, r: 4 }, 3000), 4 + MAX_AHEAD_S);
});

test('marks are spaced in video time, so a faster video waits less between them, but never too little', () => {
  assert.equal(markWaitMs(0.25, 1), 250);
  assert.equal(markWaitMs(0.25, 2), 125);
  assert.equal(markWaitMs(0.25, 4), MIN_SNAP_MS);
  assert.equal(markWaitMs(0.5, 0.5), 500);
  // YouTube's player plays at double speed for its stills (its most); TikTok's at four times, through our helper.
  assert.deepEqual(SHOTS_RATE, { tiktok: 4, youtube: 2 });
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
    shotsLine({ frames: 29, marks: 118, reached: 29.4, duration: 31.2, rate: 1, why: 'to the end', snapMs: 34.6, markBytes: [2048, 3072, 1024], emptyBytes: 819 }),
    '29 stills and 118 marks over 0:29 of 0:31, to the end; a snapshot took 35 ms; marks 1.0 KB to 3.0 KB, middle 2.0 KB (the empty box 0.8 KB)',
  );
  assert.match(shotsLine({ frames: 16, marks: 64, reached: 16, duration: 16.2, rate: 2, why: 'to the end', snapMs: 40, markBytes: [2048], emptyBytes: 819 }), /over 0:16 of 0:16 at 2×, to the end;/);
  // How fast the video really went: a player asked for 4× that only managed about 3×.
  assert.match(shotsLine({ frames: 23, marks: 57, reached: 23, duration: 23.5, rate: 4, why: 'to the end', snapMs: 40, markBytes: [2048], emptyBytes: 819, loopMs: 7600 }), /at 4×, to the end, in 7\.6 s \(3\.0× in fact\);/);
});

test('a move’s card keeps the import’s still nearest a moment into its clip', async () => {
  const { posterTime, stillForClip } = await import('../player-shots.ts');
  const stills = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((t) => ({ uri: `s${t}.jpg`, t }));
  assert.equal(posterTime({ start: 3, end: 9 }), 3.4);
  assert.equal(posterTime({ start: 3, end: 3.5 }), 3.25);
  assert.equal(stillForClip(stills, { start: 3, end: 9 })?.uri, 's3.jpg');
  assert.equal(stillForClip(stills, { start: 2.7, end: 6 })?.uri, 's3.jpg');
  // Nearer outside the clip, but one inside wins.
  assert.equal(stillForClip(stills, { start: 4.05, end: 4.9 })?.uri, 's4.jpg');
  assert.equal(stillForClip([{ uri: 'a', t: 3.9 }, { uri: 'b', t: 4.95 }], { start: 4, end: 4.9 })?.uri, 'a');
  // The stills stopped short of the clip.
  assert.equal(stillForClip(stills, { start: 20, end: 25 }), null);
  assert.equal(stillForClip([], { start: 0, end: 5 }), null);
});
