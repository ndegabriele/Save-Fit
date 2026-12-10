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

test('a carousel: each move plays the whole video Claude named for it', async () => {
  const { slideClips, shotLabel } = await import('../src/convert.ts');
  const media = { itemStarts: [9, 17.6], duration: 25.2, cuts: [9, 17.6] };
  assert.equal(shotLabel(10, media), ' (video 2 of the post, 1s into it)');
  assert.equal(shotLabel(25.1, media), ' (video 3 of the post, 7.5s into it)');
  const plan = {
    blocks: [
      {
        exercises: [
          { name: 'Squat', clipVideo: 1, clipStartSec: null, clipEndSec: null },
          { name: 'Row', clipVideo: 2, clipStartSec: 3, clipEndSec: 5 },
          { name: 'Press', clipVideo: 3, clipStartSec: 18, clipEndSec: 22 },
          { name: 'Plank', clipVideo: null, clipStartSec: null, clipEndSec: null },
          { name: 'Lunge', clipVideo: 7, clipStartSec: null, clipEndSec: null },
        ],
      },
    ],
  };
  const [squat, row, press, plank, lunge] = slideClips(plan, media).blocks[0]!.exercises;
  assert.deepEqual([squat!.clipStartSec, squat!.clipEndSec], [0.05, 8.95]);
  // Times outside the named video: the whole video instead.
  assert.deepEqual([row!.clipStartSec, row!.clipEndSec], [9.05, 17.55]);
  // A video with several moves keeps Claude's times inside it.
  assert.deepEqual([press!.clipStartSec, press!.clipEndSec], [18, 22]);
  assert.equal(plank!.clipStartSec, null);
  assert.equal(lunge!.clipStartSec, null);
  // A short part of a video, as tidied against another move in it, is never widened to the whole video.
  const short = slideClips({ blocks: [{ exercises: [{ name: 'Curl', clipVideo: 1, clipStartSec: 2, clipEndSec: 2.78 }] }] }, media).blocks[0]!.exercises[0]!;
  assert.deepEqual([short.clipStartSec, short.clipEndSec], [2, 2.78]);
  // Not a carousel: nothing changes.
  assert.equal(slideClips(plan, { duration: 25 }), plan);
});

test('a move only one frame showed still gets a clip, around that frame', () => {
  const oneTake = { duration: 30, cuts: [], frames: [2, 4, 6, 8].map((t) => ({ t })) };
  assert.deepEqual(refineClip(4, 4, oneTake), { start: 3, end: 5 });
});
