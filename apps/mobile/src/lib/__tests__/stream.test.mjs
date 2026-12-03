import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commandScript, firstLink, GENERIC_DRIVER, instagramCode, isTikTokShort, resolveInstagramShare, resolveTikTokShort, streamExpiry, streamSource, tiktokId, tiktokPage, youtubePage } from '../stream.ts';

test('finds the link inside shared text', () => {
  assert.equal(firstLink('Leg day 🔥 https://www.instagram.com/reel/DAbc123xyz/?igsh=abc, save it!'), 'https://www.instagram.com/reel/DAbc123xyz/?igsh=abc');
  assert.equal(firstLink('no link here'), null);
});

test('Instagram posts play from their own page, or their embed when asked', () => {
  assert.deepEqual(streamSource('https://www.instagram.com/reel/DAbc123xyz/?igsh=abc'), {
    platform: 'instagram',
    driver: 'generic',
    id: 'DAbc123xyz',
    url: 'https://www.instagram.com/reel/DAbc123xyz/',
  });
  assert.equal(streamSource('https://www.instagram.com/reel/DAbc123xyz/?igsh=abc', 'embed')?.url, 'https://www.instagram.com/reel/DAbc123xyz/embed/');
  assert.equal(streamSource('https://instagram.com/p/C9_x-Yz/', 'embed')?.url, 'https://www.instagram.com/p/C9_x-Yz/embed/');
  assert.equal(streamSource('https://www.instagram.com/coach/reels/DAbc123xyz/')?.url, 'https://www.instagram.com/reel/DAbc123xyz/');
  assert.deepEqual(instagramCode('https://www.instagram.com/tv/XYZ_12/'), { kind: 'p', code: 'XYZ_12' });
  assert.equal(instagramCode('https://example.com/reel/XYZ/'), null);
});

test('Instagram share links are kept as they are until we know the post', () => {
  assert.deepEqual(streamSource('https://www.instagram.com/share/_q6lBNBKa'), { platform: 'instagram', driver: 'generic', id: null, url: 'https://www.instagram.com/share/_q6lBNBKa' });
});

test('a share link resolves through its redirect, or the address in its page', async () => {
  const redirected = async () => ({ url: 'https://www.instagram.com/reel/DgEAvuFN4VI/?igsh=xyz', text: async () => '' });
  assert.deepEqual(await resolveInstagramShare('https://www.instagram.com/share/_q6lBNBKa', redirected), { kind: 'reel', code: 'DgEAvuFN4VI' });
  const inPage = async () => ({ url: 'https://www.instagram.com/share/_q6lBNBKa', text: async () => '<link rel="canonical" href="https:\\/\\/www.instagram.com\\/reel\\/DgEAvuFN4VI\\/">' });
  assert.deepEqual(await resolveInstagramShare('https://www.instagram.com/share/_q6lBNBKa', inPage), { kind: 'reel', code: 'DgEAvuFN4VI' });
  const login = async () => ({ url: 'https://www.instagram.com/accounts/login/?next=%2Freel%2FDgEAvuFN4VI%2F%3Figsh%3Dxyz', text: async () => '' });
  assert.deepEqual(await resolveInstagramShare('https://www.instagram.com/share/_q6lBNBKa', login), { kind: 'reel', code: 'DgEAvuFN4VI' });
  const offline = async () => {
    throw new Error('offline');
  };
  assert.equal(await resolveInstagramShare('https://www.instagram.com/share/_q6lBNBKa', offline), null);
});

test('TikTok and YouTube use their official players', () => {
  assert.deepEqual(streamSource('https://www.tiktok.com/@coach/video/7301234567890123456?lang=en'), { platform: 'tiktok', driver: 'tiktok', id: '7301234567890123456' });
  assert.deepEqual(streamSource('https://youtu.be/dQw4w9WgXcQ?t=30'), { platform: 'youtube', driver: 'youtube', id: 'dQw4w9WgXcQ' });
  assert.equal(streamSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5')?.driver, 'youtube');
  assert.equal(streamSource('https://youtube.com/shorts/dQw4w9WgXcQ')?.driver, 'youtube');
  assert.equal(streamSource('https://m.youtube.com/watch?v=dQw4w9WgXcQ')?.driver, 'youtube');
  assert.equal(streamSource('https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ#t=4')?.driver, 'youtube');
  assert.equal(streamSource('https://www.youtube.com/watch?v=short')?.driver, 'generic');
});

test('other links, and short links we cannot read, load their own page', () => {
  assert.deepEqual(streamSource('https://vm.tiktok.com/ZMabc123/'), { platform: 'web', driver: 'generic', url: 'https://vm.tiktok.com/ZMabc123/' });
  assert.equal(streamSource('https://www.facebook.com/reel/123456789')?.driver, 'generic');
  assert.equal(streamSource('just words'), null);
});

test('a signed stream address says when it stops working', () => {
  assert.equal(streamExpiry('https://scontent.cdninstagram.com/v/t66/x.mp4?oh=abc&oe=6939A1B2')?.toISOString(), new Date(0x6939a1b2 * 1000).toISOString());
  assert.equal(streamExpiry('https://example.com/video.mp4'), null);
});

test('commands reach the page as one line of script', () => {
  assert.equal(commandScript({ type: 'seek', t: 3.5 }), 'window.__sf && window.__sf.cmd({"type":"seek","t":3.5}); true;');
});

test('the scripts we put into pages are valid JavaScript, with their regex escapes intact', () => {
  assert.doesNotThrow(() => new Function(GENERIC_DRIVER));
  for (const html of [youtubePage('dQw4w9WgXcQ'), tiktokPage('7301234567890123456')]) {
    for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(code));
  }
  // Inside a template string a lone backslash vanishes: \s must reach the page as \s, not s.
  assert.ok(GENERIC_DRIVER.includes('.replace(/\\s+/g'));
  assert.ok(!GENERIC_DRIVER.includes('.replace(/s+/g'));
});

test('TikTok addresses give their video id, and short links are spotted', () => {
  assert.equal(tiktokId('https://www.tiktok.com/@coach/video/7301234567890123456?is_from_webapp=1'), '7301234567890123456');
  assert.equal(tiktokId('https://m.tiktok.com/v/7301234567890123456.html'), '7301234567890123456');
  assert.equal(tiktokId('https://www.tiktok.com/player/v1/7301234567890123456'), '7301234567890123456');
  assert.equal(tiktokId('https://www.tiktok.com/@coach'), null);
  assert.ok(isTikTokShort('https://vm.tiktok.com/ZNdAbC123/'));
  assert.ok(isTikTokShort('https://www.tiktok.com/t/ZTAbC123/'));
  assert.ok(!isTikTokShort('https://www.tiktok.com/@coach/video/7301234567890123456'));
});

test('a TikTok plays in its official player, or from its own page when asked', () => {
  assert.deepEqual(streamSource('https://www.tiktok.com/@coach/video/7301234567890123456?lang=en', 'post', 'page'), {
    platform: 'tiktok',
    driver: 'generic',
    id: '7301234567890123456',
    url: 'https://www.tiktok.com/@coach/video/7301234567890123456',
  });
  assert.equal(streamSource('https://m.tiktok.com/v/7301234567890123456.html')?.driver, 'tiktok');
  const direct = streamSource('https://www.tiktok.com/@coach/video/7301234567890123456', 'post', 'direct');
  assert.equal(direct?.driver, 'generic');
  assert.ok(direct && 'url' in direct && direct.url.startsWith('https://www.tiktok.com/player/v1/7301234567890123456?autoplay=1&muted=1'));
});

test('a TikTok short link resolves through its redirect, or the id in its page', async () => {
  const redirected = async () => ({ url: 'https://www.tiktok.com/@coach/video/7301234567890123456?_r=1&_t=abc', text: async () => '' });
  assert.deepEqual(await resolveTikTokShort('https://vm.tiktok.com/ZNdAbC123/', redirected), { id: '7301234567890123456', url: 'https://www.tiktok.com/@coach/video/7301234567890123456' });
  const inPage = async () => ({ url: 'https://vm.tiktok.com/ZNdAbC123/', text: async () => '{"canonical":"https:\\u002F\\u002Fwww.tiktok.com\\u002F@coach\\u002Fvideo\\u002F7301234567890123456"}' });
  assert.deepEqual(await resolveTikTokShort('https://vm.tiktok.com/ZNdAbC123/', inPage), { id: '7301234567890123456', url: 'https://vm.tiktok.com/ZNdAbC123/' });
  const offline = async () => {
    throw new Error('offline');
  };
  assert.equal(await resolveTikTokShort('https://vm.tiktok.com/ZNdAbC123/', offline), null);
});
