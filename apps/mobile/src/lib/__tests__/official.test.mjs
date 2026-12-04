import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { FRAME_VIDEO_READER, officialName, officialOf, officialSource, postToFind, tiktokUri, withStreamVideo, youtubeId, youtubePostUrl, youtubeUri } from '../stream.ts';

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

/** Runs the frame reader in a stand-in frame: what it sends the app, after all its looks. */
const readFrame = (host, { top = false, videos = [], files = [] } = {}) => {
  const sent = [];
  const later = [];
  const frame = {
    location: { hostname: host },
    document: { getElementsByTagName: (tag) => (tag === 'video' ? videos.map((src) => ({ currentSrc: src, getElementsByTagName: () => [] })) : []) },
    performance: { getEntriesByType: () => files.map(([name, initiatorType]) => ({ name, initiatorType })) },
    setTimeout: (f) => later.push(f),
    webkit: { messageHandlers: { ReactNativeWebView: { postMessage: (s) => sent.push(JSON.parse(s)) } } },
  };
  frame.window = frame;
  frame.top = top ? frame : {};
  vm.createContext(frame);
  vm.runInContext(FRAME_VIDEO_READER, frame);
  for (let i = 0; i < 100 && later.length; i++) later.shift()();
  return sent;
};

test('inside TikTok’s player, the frame reader sends the address its video plays from, once', () => {
  const plain = 'https://v16-webapp-prime.tiktok.com/video/tos/useast2a/abc/?mime_type=video_mp4&expire=1765000000';
  assert.deepEqual(readFrame('www.tiktok.com', { videos: [plain], files: [[plain, 'video'], ['https://www.tiktok.com/api/item', 'fetch']] }), [{ type: 'frame-video', url: plain, how: 'its video element' }]);
  // Played in pieces: the files the player fetched are what our own player could try.
  const file = 'https://v19.tiktokcdn.com/abc/video.mp4?x=1';
  assert.deepEqual(
    readFrame('www.tiktok.com', { videos: ['blob:https://www.tiktok.com/1'], files: [[file, 'xmlhttprequest']] }).map((m) => m.how),
    ['its video plays in pieces', 'a file the player fetched (xmlhttprequest)'],
  );
  assert.deepEqual(readFrame('www.tiktok.com'), [{ type: 'frame-video', url: '', how: 'none in 20 s' }]);
});

test('the frame reader does nothing in our own page or in any other site’s frame', () => {
  const video = { videos: ['https://cdn.example/a.mp4'] };
  assert.deepEqual(readFrame('savefit.app', { ...video, top: true }), []);
  assert.deepEqual(readFrame('www.tiktok.com', { ...video, top: true }), []);
  assert.deepEqual(readFrame('ads.example.com', video), []);
  assert.deepEqual(readFrame('nottiktok.com', video), []);
});
