import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { findEdges, placeEdges, refineEdges, splitByMarks, stillsForEdges, uniqueClips, type Mark } from '../src/edges.ts';
import type { Media } from '../src/media.ts';

const squat = { name: 'Squat', start: 0.5, end: 4 };
const lunge = { name: 'Lunge', start: 6, end: 9.5 };

test('a move ending and the next starting in one take make one boundary', () => {
  const edges = findEdges([squat, lunge], [], 10);
  assert.equal(edges.length, 3);
  const pair = edges.find((e) => e.before && e.after)!;
  assert.deepEqual([pair.before?.name, pair.after?.name, pair.from, pair.to], ['Squat', 'Lunge', 2.5, 7.5]);
  // The squat starts at 0.5 in the video: a lone start, looked at from the very beginning.
  assert.ok(edges.some((e) => !e.before && e.after === squat));
});

test('edges on a cut are already exact and left alone', () => {
  assert.equal(findEdges([{ name: 'Squat', start: 0.12, end: 4.88 }, { name: 'Lunge', start: 5.12, end: 9.88 }], [5], 10).length, 0);
});

test('rounds that repeat a clip count it once', () => {
  const plan = { blocks: [{ exercises: [{ name: 'Squat', clipStartSec: 1, clipEndSec: 4 }] }, { exercises: [{ name: 'squat', clipStartSec: 1, clipEndSec: 4 }, { name: 'Row', clipStartSec: null, clipEndSec: null }] }] };
  assert.equal(uniqueClips(plan).length, 1);
});

const grey = (v: number): Uint8Array => new Uint8Array(16).fill(v);
// The picture is dark until 5 s, then bright.
const marks: Mark[] = Array.from({ length: 41 }, (_, i) => ({ t: i / 4, px: grey(i / 4 < 5 ? 20 : 220) }));

test('the marks say where the picture turns from one move to the other', () => {
  assert.deepEqual(splitByMarks(marks, 4, 6), { end: 4.75, start: 5 });
  assert.equal(splitByMarks([], 4, 6), null);
});

test('a rest between the moves stays out of both clips', () => {
  // Move A (dark) to 4 s, a rest (mid grey) to 6 s, move B (bright) after.
  const rest: Mark[] = Array.from({ length: 41 }, (_, i) => ({ t: i / 4, px: grey(i / 4 <= 4 ? 20 : i / 4 < 6 ? 120 : 220) }));
  assert.deepEqual(splitByMarks(rest, 4, 6.5), { end: 4, start: 6 });
});

test('a checked boundary moves both clips to where the moves meet', () => {
  const edges = findEdges([squat, lunge], [], 10).filter((e) => e.before && e.after);
  const stills = stillsForEdges(edges, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const placed = placeEdges(edges, new Map([[edges[0]!.id, { lastBefore: 4, firstAfter: 5 }]]), stills, marks);
  assert.deepEqual(placed.get(squat), { start: 0.5, end: 4.75 });
  assert.deepEqual(placed.get(lunge), { start: 5, end: 9.5 });
});

test('an answer naming a still it was never shown is ignored', () => {
  const edges = findEdges([squat, lunge], [], 10).filter((e) => e.before && e.after);
  const stills = stillsForEdges(edges, [3, 4, 6, 7]);
  const placed = placeEdges(edges, new Map([[edges[0]!.id, { lastBefore: 4.5, firstAfter: 9.9 }]]), stills, marks);
  assert.equal(placed.get(lunge)?.start, 5);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('one take filmed dark then bright: clips meet at the change, checked or not', { skip: !hasFfmpeg }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'edges-'));
  try {
    const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x141414:s=180x320:d=5:r=24', '-f', 'lavfi', '-i', 'color=c=0xdcdcdc:s=180x320:d=5:r=24', '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', path.join(dir, 'video.mp4')]);
    assert.equal(r.status, 0);
    const media: Media = { platform: 'other', title: null, caption: null, uploader: null, handle: null, duration: 10, videoFile: 'video.mp4', thumbnailFile: null, subtitles: null, frames: [1, 4, 6, 9].map((t) => ({ file: `f${t}.jpg`, t })), cuts: [] };
    const plan = { blocks: [{ exercises: [{ name: 'Squat', clipStartSec: 1, clipEndSec: 4 }, { name: 'Lunge', clipStartSec: 6, clipEndSec: 9 }] }] };
    const onlyMarks = await refineEdges(plan, media, dir, null, 'marks');
    assert.deepEqual(onlyMarks.blocks[0]!.exercises.map((e) => [e.clipStartSec, e.clipEndSec]), [[1, 4.75], [5, 9]]);
    let images = 0;
    const checked = await refineEdges(plan, media, dir, async (content) => {
      images = content.filter((c) => c.type === 'image').length;
      const boundary = content.find((c) => c.type === 'text' && c.text.includes('“Squat”') && c.text.includes('“Lunge”'));
      const id = Number((boundary as { text: string }).text.match(/Edge (\d+)/)![1]);
      return { edges: [{ edge: id, lastBefore: 4, firstAfter: 5 }] };
    }, 'check');
    assert.ok(images >= 4);
    assert.deepEqual(checked.blocks[0]!.exercises.map((e) => [e.clipStartSec, e.clipEndSec]), [[1, 4.75], [5, 9]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
