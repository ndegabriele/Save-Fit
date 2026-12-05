import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { cutsFromMarks, joinCuts, MARKS_DIR, pickStills } from '../src/media.ts';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

/** Marks as the phone takes them: 4 a second, 64 px wide, from a made-up video with these shots. */
async function marksOf(shots: string[], seconds: number[]): Promise<{ dir: string; times: number[] }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'marks-'));
  await mkdir(path.join(dir, MARKS_DIR));
  const inputs = shots.flatMap((s, i) => ['-f', 'lavfi', '-i', `${s}=size=360x640:rate=30,trim=duration=${seconds[i]}`]);
  const join = `${shots.map((_, i) => `[${i}:v]`).join('')}concat=n=${shots.length}:v=1:a=0,fps=4,scale=64:-2`;
  const r = spawnSync('ffmpeg', ['-v', 'error', ...inputs, '-filter_complex', join, '-q:v', '8', '-start_number', '0', path.join(dir, MARKS_DIR, '%04d.jpg')]);
  assert.equal(r.status, 0, String(r.stderr));
  const count = Math.round(seconds.reduce((a, b) => a + b, 0) * 4);
  return { dir, times: Array.from({ length: count }, (_, i) => (i + 0.5) * 0.25) };
}

test('a streamed post’s cuts are found in its marks, halfway between the two marks around each', { skip: !hasFfmpeg && 'needs ffmpeg' }, async () => {
  const { dir, times } = await marksOf(['testsrc2', 'mandelbrot', 'testsrc2'], [3, 2.5, 2]);
  try {
    assert.deepEqual(await cutsFromMarks(dir, times), [3, 5.5]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('one shot, or too few marks, has no cuts', { skip: !hasFfmpeg && 'needs ffmpeg' }, async () => {
  const { dir, times } = await marksOf(['testsrc2'], [4]);
  try {
    assert.deepEqual(await cutsFromMarks(dir, times), []);
    assert.deepEqual(await cutsFromMarks(dir, times.slice(0, 2)), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const stills = (times: number[]) => times.map((t, i) => ({ file: `frame_${i}.jpg`, t }));
const secondly = (n: number) => stills(Array.from({ length: n }, (_, i) => i + 0.5));

test('Claude sees a streamed post’s stills picked like a downloaded video’s frames: one per shot, then evenly inside longer shots', () => {
  // Six 5-second shots: two stills each, the ones nearest the middle of each half.
  const picked = pickStills(secondly(30), [5, 10, 15, 20, 25], 30, 24, 2);
  assert.deepEqual(picked.map((f) => f.t), [1.5, 3.5, 6.5, 8.5, 11.5, 13.5, 16.5, 18.5, 21.5, 23.5, 26.5, 28.5]);
  // One take with no cuts, a still every 2 s asked for.
  assert.equal(pickStills(secondly(30), [], 30, 24, 2).length, 15);
  // By default a short reel cut every 3 s shows Claude every still the phone sent, so no move falls between them.
  assert.equal(pickStills(secondly(14), [3, 6, 9, 12], 14).length, 14);
  // A longer one uses the whole budget, not one still per shot, and still sees every shot.
  const cuts = Array.from({ length: 13 }, (_, i) => (i + 1) * 3);
  const long = pickStills(secondly(40), cuts, 40);
  assert.equal(long.length, 24);
  const shots = new Set(long.map((f) => cuts.filter((c) => c <= f.t).length));
  assert.equal(shots.size, 14, 'every shot keeps a still');
  // Long videos stay within the cap.
  assert.ok(pickStills(secondly(40), [], 120).length <= 24);
  // Fewer stills than wanted: all of them, in order.
  assert.deepEqual(pickStills(stills([3, 1, 2]), [], 3).map((f) => f.t), [1, 2, 3]);
  assert.deepEqual(pickStills([], [], 10), []);
});

test('a picked still stays in the shot it stands for, even when one across the cut is nearer', () => {
  const picked = pickStills(stills([0.2, 1, 2, 3.2, 4.2, 5, 6, 7, 8, 9]), [3.9], 10, 4, 10);
  assert.deepEqual(picked.map((f) => f.t), [1, 3.2, 6, 9]);
});

test('where a carousel’s videos join is always a cut, and a found cut next to a join is that join', () => {
  assert.deepEqual(joinCuts([4.2, 12.1, 20], [12]), [4.2, 12, 20]);
  assert.deepEqual(joinCuts([], [0, 9.96, 21.5]), [10, 21.5]);
  assert.deepEqual(joinCuts([3, 8], []), [3, 8]);
});
