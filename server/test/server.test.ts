import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toDraft } from '../src/jobs.ts';
import { detectPlatform, vttToText } from '../src/media.ts';

test('detectPlatform', () => {
  assert.equal(detectPlatform('https://www.instagram.com/reel/abc/'), 'instagram');
  assert.equal(detectPlatform('https://vm.tiktok.com/xyz'), 'tiktok');
  assert.equal(detectPlatform('https://youtu.be/1'), 'youtube');
  assert.equal(detectPlatform('nonsense'), 'other');
});

test('vttToText strips timing and repeated lines', () => {
  const vtt = 'WEBVTT\n\n00:00.000 --> 00:01.000\n<c>Three rounds</c>\n\n00:01.000 --> 00:02.000\nThree rounds\n\n00:02.000 --> 00:03.000\n40 seconds on';
  assert.equal(vttToText(vtt), 'Three rounds 40 seconds on');
});

test('toDraft builds media urls, credits and clips', () => {
  const draft = toDraft(
    {
      isWorkout: true, notWorkoutReason: null, title: 'Legs', category: 'strength', difficulty: 'beginner',
      creatorName: null, creatorHandle: null, equipment: [], targetMuscles: [], tips: [], assumptions: [],
      blocks: [{ title: 'Main', kind: 'main', rounds: 3, restBetweenRoundsSec: 60, exercises: [{
        name: 'Squat', mode: 'reps', durationSec: null, reps: 12, sets: 1, restSec: 0, perSide: false,
        steps: ['a'], cues: [], commonMistakes: [], equipment: [],
        clipStartSec: 2, clipEndSec: 6 }] }],
    },
    { platform: 'instagram', title: null, caption: null, uploader: 'Maya', handle: 'maya.moves', duration: 30, videoFile: 'video.mp4', thumbnailFile: 'video.jpg', subtitles: null, frames: [] },
    { id: 'job1', url: 'https://www.instagram.com/reel/abc/' },
  );
  assert.equal(draft.creators[0]?.name, 'Maya');
  assert.equal(draft.creators[0]?.handle, '@maya.moves');
  assert.equal(draft.source.videoUrl, '/media/job1/video.mp4');
  assert.deepEqual(draft.blocks[0]?.exercises[0]?.clip, { start: 2, end: 6 });
  assert.equal(draft.blocks[0]?.exercises[0]?.durationSec, undefined);
});

test('SSRF guard blocks private and metadata addresses', async () => {
  const { isPrivateIp, assertPublicUrl } = await import('../src/net.ts');
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.5', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  assert.equal(isPrivateIp('8.8.8.8'), false);
  await assert.rejects(assertPublicUrl('http://169.254.169.254/latest/meta-data'));
  await assert.rejects(assertPublicUrl('http://localhost:8787/'));
  await assert.rejects(assertPublicUrl('file:///etc/passwd'));
});

test('isHandle keeps usernames and drops numeric/channel ids', async () => {
  const { isHandle } = await import('../src/media.ts');
  assert.equal(isHandle('maya.moves'), true);
  assert.equal(isHandle('@coach_laura'), true);
  assert.equal(isHandle('1234567890'), false);
  assert.equal(isHandle('UCabcdefghijklmnopqrstuv'), false);
  assert.equal(isHandle('Has Spaces'), false);
});

test('parseWorkout accepts JSON with prose around it and fills defaults', async () => {
  const { parseWorkout } = await import('../src/convert.ts');
  const json = {
    isWorkout: true, title: 'Legs', category: 'strength', difficulty: 'beginner',
    blocks: [{ title: 'Main', kind: 'main', rounds: 3, restBetweenRoundsSec: 60, exercises: [{ name: 'Squat', mode: 'reps', reps: 10, sets: 1, restSec: 30, perSide: false }] }],
  };
  const ok = parseWorkout(`Here you go:\n${JSON.stringify(json)}\n`);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.workout.blocks[0]!.exercises[0]!.steps, []);
  const bad = parseWorkout('{"isWorkout": true}');
  assert.equal(bad.ok, false);
});

test('frameTimes: one frame per short shot, every few seconds in long ones, capped', async () => {
  const { frameTimes } = await import('../src/media.ts');
  assert.deepEqual(frameTimes(20, [5, 10, 15], 24, 3), [2.5, 7.5, 12.5, 17.5]);
  assert.equal(frameTimes(30, [], 24, 3).length, 10);
  const long = frameTimes(600, [], 24, 3).length;
  assert.ok(long <= 24 && long >= 18, String(long));
  assert.equal(frameTimes(2, [], 24, 3).length, 4);
  const many = frameTimes(60, Array.from({ length: 59 }, (_, i) => i + 1), 24, 3);
  assert.equal(many.length, 24);
  assert.deepEqual([...many].sort((a, b) => a - b), many);
});

test('exerciseKey matches plurals, case and punctuation', async () => {
  const { exerciseKey } = await import('../src/library.ts');
  assert.equal(exerciseKey('Dumbbell Romanian Deadlifts'), exerciseKey('dumbbell romanian deadlift'));
  assert.equal(exerciseKey('Romanian Deadlift (Dumbbell)'), exerciseKey('Dumbbell Romanian Deadlifts'));
  assert.equal(exerciseKey('Cat-Cow Stretch'), exerciseKey('cat cow'));
  assert.notEqual(exerciseKey('Push-Ups (knees)'), exerciseKey('push ups'));
  assert.equal(exerciseKey('Cross'), 'cross');
});

test('library remembers entries across loads', async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { lookup, remember, exerciseKey } = await import('../src/library.ts');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lib-'));
  await remember(dir, [{ name: 'Goblet Squat', steps: ['a', 'b', 'c'], cues: ['Chest up'], commonMistakes: [], model: 'm', savedAt: 1 }]);
  const hits = await lookup(dir, ['goblet squats', 'Lunge']);
  assert.equal(hits.size, 1);
  assert.deepEqual(hits.get(exerciseKey('Goblet Squat'))?.cues, ['Chest up']);
});

test('toDraft keeps clip times for a streamed post, with no video or picture of ours', () => {
  const draft = toDraft(
    {
      isWorkout: true, notWorkoutReason: null, title: 'Legs', category: 'strength', difficulty: 'beginner',
      creatorName: null, creatorHandle: null, equipment: [], targetMuscles: [], tips: [], assumptions: [],
      blocks: [{ title: 'Main', kind: 'main', rounds: 3, restBetweenRoundsSec: 60, exercises: [{
        name: 'Squat', mode: 'reps', durationSec: null, reps: 12, sets: 1, restSec: 0, perSide: false,
        steps: ['a'], cues: [], commonMistakes: [], equipment: [],
        clipStartSec: 2, clipEndSec: 6 }] }],
    },
    { platform: 'instagram', title: null, caption: 'Legs', uploader: null, handle: 'maya.moves', duration: 30, videoFile: null, thumbnailFile: null, subtitles: null, frames: [{ file: 'frame_000.jpg', t: 3 }], cuts: [], streamed: true },
    { id: 'job1', url: 'https://www.instagram.com/reel/abc/' },
  );
  assert.deepEqual(draft.source, { url: 'https://www.instagram.com/reel/abc/', streamed: true, creator: draft.creators[0] });
  assert.equal('videoUrl' in draft.source, false);
  assert.equal('thumbnailUrl' in draft.source, false);
  assert.equal(draft.creators[0]?.handle, '@maya.moves');
  assert.deepEqual(draft.blocks[0]?.exercises[0]?.clip, { start: 2, end: 6 });
  assert.equal((draft.blocks[0]?.source as { streamed?: boolean }).streamed, true);
});

test('a streamed photo post has no clips, whatever the model says: there is no video', () => {
  const draft = toDraft(
    {
      isWorkout: true, notWorkoutReason: null, title: 'Legs', category: 'strength', difficulty: 'beginner',
      creatorName: null, creatorHandle: null, equipment: [], targetMuscles: [], tips: [], assumptions: [],
      blocks: [{ title: 'Main', kind: 'main', rounds: 3, restBetweenRoundsSec: 60, exercises: [{
        name: 'Squat', mode: 'reps', durationSec: null, reps: 12, sets: 1, restSec: 0, perSide: false,
        steps: ['a'], cues: [], commonMistakes: [], equipment: [],
        clipStartSec: 0, clipEndSec: 1 }] }],
    },
    { platform: 'tiktok', title: null, caption: 'Legs', uploader: null, handle: 'maya.moves', duration: null, videoFile: null, thumbnailFile: null, subtitles: null, frames: [], cuts: [], streamed: true, photos: [{ file: 'photo_00.jpg' }] },
    { id: 'job2', url: 'https://www.tiktok.com/@maya.moves/photo/7350000000000000000' },
  );
  assert.equal(draft.blocks[0]?.exercises[0]?.clip, null);
  assert.equal(draft.source.streamed, true);
});

test('a streamed import is checked before anything is charged or stored', async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const { default: app } = await import('../src/index.ts');
    const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], 'f.jpg', { type: 'image/jpeg' });
    const send = async (fill: (f: FormData) => void) => {
      const form = new FormData();
      fill(form);
      const res = await app.request('/v1/imports/stream', { method: 'POST', body: form });
      return { status: res.status, error: ((await res.json()) as { error?: string }).error ?? '' };
    };
    assert.match((await send((f) => f.append('caption', 'Legs'))).error, /link/);
    assert.match((await send((f) => (f.append('url', 'https://www.instagram.com/reel/abc/'), f.append('frames', jpeg()), f.append('times', '[]')))).error, /time/);
    assert.match((await send((f) => (f.append('url', 'https://www.instagram.com/reel/abc/'), f.append('frames', jpeg()), f.append('times', '[-1]')))).error, /time/);
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'f.png', { type: 'image/png' });
    assert.match((await send((f) => (f.append('url', 'https://www.instagram.com/reel/abc/'), f.append('frames', png), f.append('times', '[1]')))).error, /JPEG/);
    assert.match((await send((f) => f.append('url', 'https://www.instagram.com/reel/abc/'))).error, /caption or some stills/);
    // Marks (tiny stills for finding the cuts) need their times too, and must be JPEG.
    assert.match((await send((f) => (f.append('url', 'https://www.instagram.com/reel/abc/'), f.append('caption', 'Legs'), f.append('marks', jpeg()), f.append('markTimes', '[]')))).error, /mark needs its time/);
    assert.match((await send((f) => (f.append('url', 'https://www.instagram.com/reel/abc/'), f.append('caption', 'Legs'), f.append('marks', png), f.append('markTimes', '[0.1]')))).error, /Marks must be JPEG/);
    // A carousel's photos must be JPEG, and its videos' start times a list.
    assert.match((await send((f) => (f.append('url', 'https://www.instagram.com/p/abc/'), f.append('photos', png)))).error, /Photos must be JPEG/);
    assert.match((await send((f) => (f.append('url', 'https://www.instagram.com/p/abc/'), f.append('caption', 'Legs'), f.append('itemStarts', '12')))).error, /videos start at/);
    // Photos alone are enough to write a workout from.
    assert.match((await send((f) => (f.append('url', 'https://www.instagram.com/p/abc/'), f.append('photos', jpeg())))).error, /Claude API key/);
    // Everything in order: it gets as far as needing a Claude key (no key in tests), so nothing ran.
    const ok = await send((f) => {
      f.append('url', 'https://www.instagram.com/reel/abc/');
      f.append('caption', '3 rounds: 10 squats');
      f.append('frames', jpeg());
      f.append('frames', jpeg());
      f.append('times', '[1.24, 4]');
      f.append('marks', jpeg());
      f.append('marks', jpeg());
      f.append('marks', jpeg());
      f.append('markTimes', '[0.125, 0.375, 0.625]');
      f.append('photos', jpeg());
      f.append('itemStarts', '[3]');
    });
    assert.equal(ok.status, 400);
    assert.match(ok.error, /Claude API key/);
  } finally {
    if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
  }
});
