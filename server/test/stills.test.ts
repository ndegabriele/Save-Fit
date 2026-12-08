import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropRepeats, pictureChange } from '../src/media.ts';

const pic = (v: number) => new Uint8Array(16).fill(v);

test('pictureChange is 0 for the same picture and 1 for black vs white', () => {
  assert.equal(pictureChange(pic(10), pic(10)), 0);
  assert.equal(pictureChange(pic(0), pic(255)), 1);
});

test('dropRepeats keeps the first still of every shot and every real change', () => {
  const frames = [
    { t: 0, sig: pic(100) },
    { t: 1, sig: pic(101) }, // same picture: dropped
    { t: 2, sig: pic(160) }, // changed: kept
    { t: 3, sig: pic(161) }, // same: dropped
    { t: 4, sig: pic(161) }, // new shot (cut at 4): kept
    { t: 5, sig: pic(161) },
  ];
  assert.deepEqual(dropRepeats(frames, [4], 0.05, 10).map((f) => f.t), [0, 2, 4]);
});

test('dropRepeats never leaves a gap longer than maxGap', () => {
  const frames = Array.from({ length: 10 }, (_, t) => ({ t, sig: pic(50) }));
  assert.deepEqual(dropRepeats(frames, [], 0.05, 4).map((f) => f.t), [0, 4, 8]);
});
