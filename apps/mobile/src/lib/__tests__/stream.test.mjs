import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commandScript, firstLink, streamSource } from '../stream.ts';

test('finds the link inside shared text', () => {
  assert.equal(firstLink('Leg day 🔥 https://www.instagram.com/reel/DAbc123xyz/?igsh=abc, save it!'), 'https://www.instagram.com/reel/DAbc123xyz/?igsh=abc');
  assert.equal(firstLink('no link here'), null);
});

test('Instagram posts and reels play from their public embed page', () => {
  assert.deepEqual(streamSource('https://www.instagram.com/reel/DAbc123xyz/?igsh=abc'), {
    platform: 'instagram',
    driver: 'generic',
    id: 'DAbc123xyz',
    url: 'https://www.instagram.com/reel/DAbc123xyz/embed/',
  });
  assert.equal(streamSource('https://instagram.com/p/C9_x-Yz/')?.url, 'https://www.instagram.com/p/C9_x-Yz/embed/');
  assert.equal(streamSource('https://www.instagram.com/coach/reels/DAbc123xyz/')?.url, 'https://www.instagram.com/reel/DAbc123xyz/embed/');
});

test('TikTok and YouTube use their official players', () => {
  assert.deepEqual(streamSource('https://www.tiktok.com/@coach/video/7301234567890123456?lang=en'), { platform: 'tiktok', driver: 'tiktok', id: '7301234567890123456' });
  assert.deepEqual(streamSource('https://youtu.be/dQw4w9WgXcQ?t=30'), { platform: 'youtube', driver: 'youtube', id: 'dQw4w9WgXcQ' });
  assert.equal(streamSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5')?.driver, 'youtube');
  assert.equal(streamSource('https://youtube.com/shorts/dQw4w9WgXcQ')?.driver, 'youtube');
  assert.equal(streamSource('https://m.youtube.com/watch?v=dQw4w9WgXcQ')?.driver, 'youtube');
});

test('other links, and short links we cannot read, load their own page', () => {
  assert.deepEqual(streamSource('https://vm.tiktok.com/ZMabc123/'), { platform: 'web', driver: 'generic', url: 'https://vm.tiktok.com/ZMabc123/' });
  assert.equal(streamSource('https://www.facebook.com/reel/123456789')?.driver, 'generic');
  assert.equal(streamSource('just words'), null);
});

test('commands reach the page as one line of script', () => {
  assert.equal(commandScript({ type: 'seek', t: 3.5 }), 'window.__sf && window.__sf.cmd({"type":"seek","t":3.5}); true;');
});
