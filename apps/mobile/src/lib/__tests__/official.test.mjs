import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { officialName, officialOf, officialSource, postToFind, tiktokUri, withStreamVideo, youtubeId, youtubePostUrl, youtubeUri, tiktokFrameScript } from '../stream.ts';

test('a YouTube Short’s link, however it was shared, names its video', () => {
  for (const link of [
    'https://youtube.com/shorts/9AUMle8eARQ?is=80huvRoPX1TytPaX',
    'https://www.youtube.com/shorts/9AUMle8eARQ',
    'https://m.youtube.com/watch?v=9AUMle8eARQ&feature=share',
    'https://youtu.be/9AUMle8eARQ?si=abc',
  ])
    assert.equal(youtubeId(link), '9AUMle8eARQ', link);
  assert.equal(youtubeId('https://www.instagram.com/reel/ABC123/'), null);
  assert.equal(youtubeId(null), null);
  // Saved without the share's tracking, as a Short when it was one.
  assert.equal(youtubePostUrl('9AUMle8eARQ', 'https://youtube.com/shorts/9AUMle8eARQ?is=80huvRoPX1TytPaX'), 'https://www.youtube.com/shorts/9AUMle8eARQ');
  assert.equal(youtubePostUrl('9AUMle8eARQ', 'https://youtu.be/9AUMle8eARQ'), 'https://www.youtube.com/watch?v=9AUMle8eARQ');
});

test('a saved YouTube workout plays in YouTube’s own player, with nothing for the phone to find', () => {
  const source = { url: 'https://www.youtube.com/shorts/9AUMle8eARQ', streamed: true };
  assert.equal(postToFind(source), null);
  const playing = withStreamVideo(source, () => 'https://cdn.example/never.mp4');
  assert.equal(playing.videoUrl, youtubeUri('9AUMle8eARQ'));
  assert.deepEqual(officialOf(playing.videoUrl), { platform: 'youtube', id: '9AUMle8eARQ' });
});

test('the official players: which one a clip’s address names, and how it loads', () => {
  assert.deepEqual(officialOf(youtubeUri('9AUMle8eARQ')), { platform: 'youtube', id: '9AUMle8eARQ' });
  assert.deepEqual(officialOf(tiktokUri('7300000000000000001')), { platform: 'tiktok', id: '7300000000000000001' });
  assert.equal(officialOf('https://cdn.example/v.mp4'), null);
  assert.equal(officialOf(null), null);
  assert.deepEqual(officialSource({ platform: 'youtube', id: '9AUMle8eARQ' }), { platform: 'youtube', driver: 'youtube', id: '9AUMle8eARQ', bare: true });
  assert.deepEqual(officialSource({ platform: 'tiktok', id: '7300000000000000001' }), { platform: 'tiktok', driver: 'tiktok', id: '7300000000000000001', bare: true });
  assert.equal(officialName({ platform: 'youtube', id: 'x' }), 'YouTube');
  assert.equal(officialName({ platform: 'tiktok', id: 'x' }), 'TikTok');
});

/** A stand-in <video> in TikTok's player: its speed, and the events the helper listens to. */
const videoTag = (src) => {
  const on = {};
  return {
    currentSrc: src,
    src,
    currentTime: 2,
    duration: 30,
    paused: false,
    playbackRate: 1,
    defaultPlaybackRate: 1,
    getElementsByTagName: () => [],
    addEventListener: (type, f) => (on[type] ??= []).push(f),
    fire: (type) => (on[type] ?? []).forEach((f) => f()),
  };
};

/** Runs our helper in a stand-in frame: what it sends the app and our page, and how to talk to it. */
const inFrame = (host, { top = false, videos = [], files = [], read = true } = {}) => {
  const toApp = [];
  const toPage = [];
  const later = [];
  const every = [];
  const on = {};
  const tags = videos.map(videoTag);
  // Copied as a real postMessage copies it (and so it's an object of this test's own kind).
  const page = { postMessage: (m) => toPage.push(JSON.parse(JSON.stringify(m))) };
  const frame = {
    location: { hostname: host },
    document: { getElementsByTagName: (tag) => (tag === 'video' ? tags : []) },
    performance: { getEntriesByType: () => files.map(([name, initiatorType]) => ({ name, initiatorType })) },
    setTimeout: (f) => later.push(f),
    setInterval: (f) => every.push(f),
    addEventListener: (type, f) => (on[type] ??= []).push(f),
    webkit: { messageHandlers: { ReactNativeWebView: { postMessage: (s) => toApp.push(JSON.parse(s)) } } },
  };
  frame.window = frame;
  frame.top = top ? frame : page;
  frame.parent = top ? frame : page;
  vm.createContext(frame);
  vm.runInContext(tiktokFrameScript(read), frame);
  return {
    toApp,
    toPage,
    tags,
    /** Every look for the video's address, to the last. */
    lookAll: () => {
      for (let i = 0; i < 100 && later.length; i++) later.shift()();
    },
    /** One tick of its clock. */
    tick: () => every.forEach((f) => f()),
    /** A message from our page (or from someone else). */
    say: (data, source = page) => (on.message ?? []).forEach((f) => f({ data, source })),
  };
};

test('inside TikTok’s player, the helper sends the address its video plays from, once', () => {
  const plain = 'https://v16-webapp-prime.tiktok.com/video/tos/useast2a/abc/?mime_type=video_mp4&expire=1765000000';
  let f = inFrame('www.tiktok.com', { videos: [plain], files: [[plain, 'video'], ['https://www.tiktok.com/api/item', 'fetch']] });
  f.lookAll();
  assert.deepEqual(f.toApp, [{ type: 'frame-video', url: plain, how: 'its video element' }]);
  // Played in pieces: the files the player fetched are what our own player could try.
  const file = 'https://v19.tiktokcdn.com/abc/video.mp4?x=1';
  f = inFrame('www.tiktok.com', { videos: ['blob:https://www.tiktok.com/1'], files: [[file, 'xmlhttprequest']] });
  f.lookAll();
  assert.deepEqual(
    f.toApp.map((m) => m.how),
    ['its video plays in pieces', 'a file the player fetched (xmlhttprequest)'],
  );
  f = inFrame('www.tiktok.com');
  f.lookAll();
  assert.deepEqual(f.toApp, [{ type: 'frame-video', url: '', how: 'none in 20 s' }]);
  // Only the Streaming test asks for the address.
  f = inFrame('www.tiktok.com', { videos: [plain], read: false });
  f.lookAll();
  assert.deepEqual(f.toApp, []);
});

test('the helper plays TikTok’s video at the speed our page asks for, and keeps it there', () => {
  const f = inFrame('www.tiktok.com', { videos: ['https://v16-webapp-prime.tiktok.com/video/tos/a/'], read: false });
  const [video] = f.tags;
  f.tick();
  assert.deepEqual(f.toPage.at(-1), { type: 'time', t: 2, d: 30, paused: false, r: 1, 'x-wodstash': true });
  f.say({ 'x-wodstash': true, type: 'rate', r: 4 });
  assert.equal(video.playbackRate, 4);
  assert.equal(f.toPage.at(-1).r, 4);
  // TikTok's player sets its own speed back: ours goes back on.
  video.playbackRate = 1;
  video.fire('ratechange');
  assert.equal(video.playbackRate, 4);
  // Normal speed again: the helper lets TikTok's player be.
  f.say({ 'x-wodstash': true, type: 'rate', r: 1 });
  assert.equal(video.playbackRate, 1);
  video.playbackRate = 1.5;
  video.fire('ratechange');
  assert.equal(video.playbackRate, 1.5);
  // Nobody but our page sets its speed.
  f.say({ 'x-wodstash': true, type: 'rate', r: 8 }, {});
  f.say({ type: 'rate', r: 8 });
  assert.equal(video.playbackRate, 1.5);
});

test('the helper does nothing in our own page or in any other site’s frame', () => {
  for (const [host, top] of [
    ['wodstash.app', true],
    ['www.tiktok.com', true],
    ['ads.example.com', false],
    ['nottiktok.com', false],
  ]) {
    const f = inFrame(host, { top, videos: ['https://cdn.example/a.mp4'] });
    f.lookAll();
    f.tick();
    f.say({ 'x-wodstash': true, type: 'rate', r: 4 });
    assert.deepEqual([f.toApp, f.toPage, f.tags[0].playbackRate], [[], [], 1], host);
  }
});
