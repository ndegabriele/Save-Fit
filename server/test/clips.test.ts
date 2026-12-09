import assert from 'node:assert/strict';
import { test } from 'node:test';
import { refineClip, refineClips } from '../src/clips.ts';
import { shotLabel } from '../src/convert.ts';

const media = { duration: 30, cuts: [10, 20], frames: [1.5, 4.5, 7.5, 11.5, 14.5, 17.5, 21.5, 24.5, 27.5].map((t) => ({ t })) };

test('an edge just past a cut is pulled onto it, a frame inside', () => {
  assert.deepEqual(refineClip(10.8, 19.4, media), { start: 10.12, end: 19.88 });
});

test('an edge that leaks a sliver of the next shot is trimmed back', () => {
  // Claude ended at 21: one second into the next move's shot.
  assert.deepEqual(refineClip(11.5, 21, media), { start: 10.12, end: 19.88 });
});

test('a start between a frame of another move and a cut moves onto the cut', () => {
  // Frames at 7.5 (previous move) and 11.5: the cut at 10 is where this move starts.
  assert.equal(refineClip(11.5, 17.5, media)!.start, 10.12);
});

test('an edge far from cuts in a one-take video is left alone', () => {
  assert.deepEqual(refineClip(3, 8, { duration: 30, cuts: [], frames: media.frames }), { start: 3, end: 8 });
});

test('clips of different moves do not overlap', () => {
  const plan = { blocks: [{ exercises: [
    { name: 'Squat', clipStartSec: 2, clipEndSec: 9 },
    { name: 'Lunge', clipStartSec: 6, clipEndSec: 9.5 },
  ] }] };
  const out = refineClips(plan, { duration: 30, cuts: [], frames: [] });
  assert.equal(out.blocks[0]!.exercises[0]!.clipEndSec, 5.88);
  assert.equal(out.blocks[0]!.exercises[1]!.clipStartSec, 6);
});

test('frames are labelled with their shot', () => {
  assert.equal(shotLabel(12, media), ' (shot 2: 10s to 20s)');
  assert.equal(shotLabel(25, media), ' (shot 3: 20s to 30s)');
  assert.equal(shotLabel(5, { cuts: [], duration: 30 }), '');
});
