import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { hasOwnNotes, postKey, readCached, shareInFlight, writeCached } from '../src/post-cache.ts';

test('postKey gives one key per post, whatever link it was shared with', () => {
  const ig = 'instagram:DAbc123';
  assert.equal(postKey('https://www.instagram.com/reel/DAbc123/?igsh=xyz'), ig);
  assert.equal(postKey('https://instagram.com/p/DAbc123'), ig);
  assert.equal(postKey('https://www.instagram.com/reels/DAbc123/'), ig);
  assert.equal(postKey('https://www.instagram.com/coach/reel/DAbc123/'), ig);
  assert.equal(postKey('https://www.tiktok.com/@coach/video/7345?_t=1&_r=1'), 'tiktok:7345');
  assert.equal(postKey('https://youtube.com/shorts/abc_DEF?si=share'), 'youtube:abc_DEF');
  assert.equal(postKey('https://www.youtube.com/watch?v=abc_DEF&t=3'), 'youtube:abc_DEF');
  assert.equal(postKey('https://youtu.be/abc_DEF'), 'youtube:abc_DEF');
  assert.equal(postKey('https://m.facebook.com/reel/123/?mibextid=x'), 'facebook.com/reel/123');
  assert.equal(postKey('https://www.facebook.com/watch/?v=111&mibextid=x'), 'facebook.com/watch?v=111');
  assert.notEqual(postKey('https://www.facebook.com/watch/?v=111'), postKey('https://www.facebook.com/watch/?v=222'));
  assert.equal(postKey('https://www.facebook.com/story.php?story_fbid=5&id=7'), 'facebook.com/story.php?story_fbid=5&id=7');
  assert.equal(postKey('https://www.facebook.com/watch/'), null);
  assert.equal(postKey('https://www.instagram.com/coach/'), null);
  assert.equal(postKey('not a link'), null);
  assert.equal(postKey(null), null);
});

test('hasOwnNotes ignores a note that is only the link again', () => {
  assert.equal(hasOwnNotes(null), false);
  assert.equal(hasOwnNotes('  https://www.instagram.com/reel/x/  '), false);
  assert.equal(hasOwnNotes('use 12kg https://www.instagram.com/reel/x/'), true);
});

test('a cached answer is reused only for the same version, while fresh, and when the new read is no richer', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'post-cache-'));
  try {
    const input = { frames: 20, photos: 0, caption: true };
    await writeCached(dir, 'instagram:A', 'v1', input, { title: 'Legs' }, 1_000);
    assert.deepEqual(await readCached(dir, 'instagram:A', 'v1', input, 2_000), { title: 'Legs' });
    assert.deepEqual(await readCached(dir, 'instagram:A', 'v1', { frames: 12, photos: 0, caption: false }, 2_000), { title: 'Legs' });
    assert.equal(await readCached(dir, 'instagram:A', 'v2', input, 2_000), null, 'new prompt or model');
    assert.equal(await readCached(dir, 'instagram:B', 'v1', input, 2_000), null, 'other post');
    assert.equal(await readCached(dir, 'instagram:A', 'v1', { ...input, frames: 24 }, 2_000), null, 'more stills');
    assert.equal(await readCached(dir, 'instagram:A', 'v1', { ...input, photos: 3 }, 2_000), null, 'photos it lacked');
    assert.equal(await readCached(dir, 'instagram:A', 'v1', input, 1_000 + 61 * 86_400_000), null, 'too old');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('POST_CACHE=off turns the cache off', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'post-cache-'));
  process.env.POST_CACHE = 'off';
  try {
    const input = { frames: 1, photos: 0, caption: true };
    await writeCached(dir, 'k', 'v', input, 1);
    assert.equal(await readCached(dir, 'k', 'v', input), null);
  } finally {
    delete process.env.POST_CACHE;
    await rm(dir, { recursive: true, force: true });
  }
});

test('imports of the same post at the same time share one run', async () => {
  let runs = 0;
  const run = () => new Promise<number>((r) => setTimeout(() => r(++runs), 10));
  const some = { frames: 10, photos: 0, caption: true };
  const [a, b] = await Promise.all([shareInFlight('p', some, run), shareInFlight('p', { ...some, frames: 8 }, run)]);
  assert.equal(runs, 1);
  assert.equal(a, b);
  assert.equal(await shareInFlight('p', some, run), 2, 'a later import runs again');
});

test('an import that sees more of the post than the one running runs on its own', async () => {
  let runs = 0;
  const run = () => new Promise<number>((r) => setTimeout(() => r(++runs), 10));
  const some = { frames: 10, photos: 0, caption: true };
  const [a, b] = await Promise.all([shareInFlight('q', some, run), shareInFlight('q', { ...some, photos: 4 }, run)]);
  assert.equal(runs, 2);
  assert.notEqual(a, b);
});

test('convertToWorkout answers a post seen before from the cache, without the AI', async () => {
  const { CACHE_VERSION, convertToWorkout } = await import('../src/convert.ts');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'post-cache-'));
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const media = { platform: 'instagram', title: null, caption: 'Legs', uploader: null, handle: null, duration: 30, videoFile: null, thumbnailFile: null, subtitles: null, frames: [], cuts: [] } as never;
    await writeCached(dir, 'instagram:ABC', CACHE_VERSION, { frames: 0, photos: 0, caption: true }, { title: 'Cached legs', isWorkout: true });
    const w = await convertToWorkout(media, dir, null, 'https://www.instagram.com/reel/ABC/?igsh=1', null, dir);
    assert.equal(w.title, 'Cached legs');
    // With the user's own notes the cache is skipped, so without a key it fails.
    await assert.rejects(convertToWorkout(media, dir, 'only 3 rounds', 'https://www.instagram.com/reel/ABC/', null, dir), /API key/);
  } finally {
    if (saved) process.env.ANTHROPIC_API_KEY = saved;
    await rm(dir, { recursive: true, force: true });
  }
});
