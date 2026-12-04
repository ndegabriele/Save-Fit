import assert from 'node:assert/strict';
import { test } from 'node:test';
import { officialName, officialOf, officialSource, postToFind, tiktokUri, withStreamVideo, youtubeId, youtubePostUrl, youtubeUri } from '../stream.ts';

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
