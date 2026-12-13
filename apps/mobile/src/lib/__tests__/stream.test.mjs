import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addressLine,
  captionFromHtml,
  commandScript,
  decodeEntities,
  dropStreamAddresses,
  firstLink,
  CAPTURE_HOOK,
  GENERIC_DRIVER,
  POST_READER,
  imageFromHtml,
  instagramCaption,
  instagramCode,
  instagramHandle,
  isStreamed,
  isTikTokShort,
  metaFromHtml,
  postPlatform,
  postToFind,
  readInstagramShare,
  resolveInstagramShare,
  resolveTikTokShort,
  streamExpiry,
  streamFrameTimes,
  streamMarkTimes,
  streamSource,
  tiktokHandle,
  tiktokId,
  tiktokIdOf,
  tiktokInfo,
  tiktokInfoPages,
  tiktokInfoUrl,
  tiktokPage,
  tiktokPhotoId,
  tiktokPlayerUrl,
  tiktokPost,
  tiktokUri,
  tiktokVideoPost,
  withStreamVideo,
  youtubePage,
} from '../stream.ts';

/** A fetch answer whose body is this text (what tiktokInfo reads). */
const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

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

test('a share link with reel/ or p/ in it is still a share link, not the post', () => {
  assert.equal(instagramCode('https://www.instagram.com/share/reel/BAPW8USKI2'), null);
  assert.equal(instagramCode('https://www.instagram.com/share/p/BAPW8USKI2/'), null);
  assert.deepEqual(streamSource('https://www.instagram.com/share/reel/BAPW8USKI2'), { platform: 'instagram', driver: 'generic', id: null, url: 'https://www.instagram.com/share/reel/BAPW8USKI2' });
  assert.deepEqual(instagramCode('https://www.instagram.com/someone/reel/DgfIUToJEEU/'), { kind: 'reel', code: 'DgfIUToJEEU' });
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

test('reading a share link says what Instagram answered, for the Streaming test', async () => {
  const wall = async () => ({ status: 200, url: 'https://www.instagram.com/accounts/login/?next=%2Fshare%2FBAluwsBPN4%2F', text: async () => '<html></html>' });
  const read = await readInstagramShare('https://www.instagram.com/share/BAluwsBPN4', wall);
  assert.equal(read.post, null);
  assert.equal(read.line, '200, ended at www.instagram.com/accounts/login/ (then to /share/BAluwsBPN4/), 0 KB, nothing in it names the post');
  const redirected = async () => ({ status: 200, url: 'https://www.instagram.com/p/DAbc123xyz/?igsh=xyz', text: async () => '' });
  assert.deepEqual(await readInstagramShare('https://www.instagram.com/share/BAluwsBPN4', redirected), { post: { kind: 'p', code: 'DAbc123xyz' }, line: '200, ended at www.instagram.com/p/DAbc123xyz/' });
  assert.equal((await readInstagramShare('https://www.instagram.com/share/BAluwsBPN4', async () => Promise.reject(new Error('offline')))).line, 'couldn’t load it: offline');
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
  assert.deepEqual(await resolveTikTokShort('https://vm.tiktok.com/ZNdAbC123/', redirected), { kind: 'video', id: '7301234567890123456', url: 'https://www.tiktok.com/@coach/video/7301234567890123456' });
  const inPage = async () => ({ url: 'https://vm.tiktok.com/ZNdAbC123/', text: async () => '{"canonical":"https:\\u002F\\u002Fwww.tiktok.com\\u002F@coach\\u002Fvideo\\u002F7301234567890123456"}' });
  assert.deepEqual(await resolveTikTokShort('https://vm.tiktok.com/ZNdAbC123/', inPage), { kind: 'video', id: '7301234567890123456', url: 'https://vm.tiktok.com/ZNdAbC123/' });
  // A photo post: its own address, not the videos the page links to.
  const photo = async () => ({ url: 'https://www.tiktok.com/@coach/photo/7301234567890123999?_r=1', text: async () => '' });
  assert.deepEqual(await resolveTikTokShort('https://vm.tiktok.com/ZNdAbC123/', photo), { kind: 'photo', id: '7301234567890123999', url: 'https://www.tiktok.com/@coach/photo/7301234567890123999' });
  const named = async () => ({
    url: 'https://vm.tiktok.com/ZNdAbC123/',
    text: async () => '<meta property="og:url" content="https://www.tiktok.com/@coach/photo/7301234567890123999"><a href="https://www.tiktok.com/@other/video/7301234567890000001">',
  });
  assert.deepEqual(await resolveTikTokShort('https://vm.tiktok.com/ZNdAbC123/', named), { kind: 'photo', id: '7301234567890123999', url: 'https://www.tiktok.com/@coach/photo/7301234567890123999' });
  const offline = async () => {
    throw new Error('offline');
  };
  assert.equal(await resolveTikTokShort('https://vm.tiktok.com/ZNdAbC123/', offline), null);
});

test("TikTok's embed info is asked for each page we know the video by, then the bare id", () => {
  assert.deepEqual(tiktokInfoPages('7301234567890123456', ['https://www.tiktok.com/@coach/video/7301234567890123456?_r=1&_t=abc', 'https://vm.tiktok.com/ZNdAbC123/', null]), [
    'https://www.tiktok.com/@coach/video/7301234567890123456',
    'https://vm.tiktok.com/ZNdAbC123/',
    'https://www.tiktok.com/@/video/7301234567890123456',
  ]);
  assert.deepEqual(tiktokInfoPages('7301234567890123456', ['https://www.tiktok.com/@/video/7301234567890123456']), ['https://www.tiktok.com/@/video/7301234567890123456']);
  assert.equal(tiktokInfoUrl('https://www.tiktok.com/@coach/video/1'), 'https://www.tiktok.com/oembed?url=https%3A%2F%2Fwww.tiktok.com%2F%40coach%2Fvideo%2F1');
});

test("TikTok's embed info gives the caption, cover and author, from the first page that answers", async () => {
  const cover = 'https://p16-sign-va.tiktokcdn.com/obj/cover.jpeg?x-expires=1733400000&x-signature=abc';
  const asked = [];
  const get = async (url) => {
    asked.push(url);
    if (asked.length === 1) return answer(400, {});
    return answer(200, { title: 'GET SHREDDED ABS #kettlebell', thumbnail_url: cover, thumbnail_width: 576, thumbnail_height: 1024, author_unique_id: 'coach', author_name: 'Coach' });
  };
  const { info, tried } = await tiktokInfo(['https://www.tiktok.com/@coach/video/1', 'https://www.tiktok.com/@/video/1'], get);
  assert.deepEqual(info, { caption: 'GET SHREDDED ABS #kettlebell', cover, coverWidth: 576, coverHeight: 1024, author: 'coach', page: 'https://www.tiktok.com/@/video/1' });
  assert.deepEqual(tried, ['https://www.tiktok.com/@coach/video/1: 400', 'https://www.tiktok.com/@/video/1: found']);
  assert.equal(asked[0], tiktokInfoUrl('https://www.tiktok.com/@coach/video/1'));
  // What it did say is kept, so a test on the phone shows why.
  const empty = async () => answer(200, { title: '', provider_name: 'TikTok' });
  assert.deepEqual(await tiktokInfo(['https://a/'], empty), { info: null, tried: ['https://a/: answered with no caption or cover (it has title, provider_name)'] });
  const page = async () => answer(200, '<html>Verify you are human</html>');
  assert.deepEqual(await tiktokInfo(['https://a/'], page), { info: null, tried: ['https://a/: answered with something other than JSON (<html>Verify you are human</html>)'] });
  const offline = async () => {
    throw new Error('offline');
  };
  assert.deepEqual(await tiktokInfo(['https://a/'], offline), { info: null, tried: ['https://a/: offline'] });
});

test('TikTok addresses say when they stop working too', () => {
  assert.equal(streamExpiry('https://p16-sign-va.tiktokcdn.com/obj/cover.jpeg?x-expires=1733400000&x-signature=abc')?.getTime(), 1733400000 * 1000);
  assert.equal(streamExpiry('https://v16-webapp-prime.tiktok.com/video/tos/x/?a=1988&expire=1733400000&l=abc')?.getTime(), 1733400000 * 1000);
  assert.equal(streamExpiry('https://p16-sign-va.tiktokcdn.com/obj/cover.jpeg?x-expires=soon'), null);
});

test('reads a caption and picture from a page the way a link preview does', () => {
  const html = `<head><meta property="og:image" content="https://cdn.example/cover.jpg?a=1&amp;b=2" />
<meta name='description' content='Coach&#39;s pick: 3 &times; 10' /><meta property="og:description" content="Leg day &quot;burner&quot; &#x1F525;"></head>`;
  assert.equal(captionFromHtml(html), 'Leg day "burner" 🔥');
  assert.equal(imageFromHtml(html), 'https://cdn.example/cover.jpg?a=1&b=2');
  assert.equal(metaFromHtml(html, 'description'), 'Coach\'s pick: 3 &times; 10');
  assert.equal(captionFromHtml('<meta name="description" content="It\'s a squat">'), "It's a squat");
  assert.equal(captionFromHtml('<title>No meta</title>'), null);
  // The dot in a name is a dot, not any character.
  assert.equal(metaFromHtml('<meta property="ogXimage" content="x">', 'og.image'), null);
});

test("Instagram's page description gives the caption and the coach's handle", () => {
  const d = '1,204 likes, 31 comments - maya.moves on May 2, 2026: "Leg day:\n1. Squats 3x10\n2. Lunges".';
  assert.equal(instagramCaption(d), 'Leg day:\n1. Squats 3x10\n2. Lunges');
  assert.equal(instagramHandle(d), 'maya.moves');
  assert.equal(instagramCaption('12K likes, 3 comments - a_b.c on January 15, 2026: \u201cHi "there"\u201d.'), 'Hi "there"');
  assert.equal(instagramCaption('Just a caption'), 'Just a caption');
  // Instagram's page escapes its description twice: decoded, the caption comes out of its counts again.
  const escaped = '4,222 likes, 34 comments - yacinlakehall on November 24, 2026: &#34;4 Rounds circuit, it&#39;s 12 min&#34;.';
  assert.equal(instagramCaption(decodeEntities(escaped)), '4 Rounds circuit, it\'s 12 min');
  assert.equal(decodeEntities('A &amp; B &quot;C&quot; &#x1F525;'), 'A & B "C" 🔥');
  assert.equal(instagramCaption(''), null);
  assert.equal(instagramHandle('Just a caption'), null);
});

test("a TikTok address names the coach when it has their handle", () => {
  assert.equal(tiktokHandle('https://www.tiktok.com/@maya.moves/video/7301234567890123456'), 'maya.moves');
  assert.equal(tiktokHandle('https://www.tiktok.com/@/video/7301234567890123456'), null);
  assert.equal(tiktokHandle(null), null);
});

test('stills for a streamed import: one a second, at most 40, at least 4, inside the video', () => {
  assert.deepEqual(streamFrameTimes(0), []);
  assert.deepEqual(streamFrameTimes(Number.NaN), []);
  const short = streamFrameTimes(3);
  assert.equal(short.length, 4);
  assert.deepEqual(short, [0.4, 1.1, 1.9, 2.6]);
  assert.deepEqual(streamFrameTimes(6), [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
  assert.equal(streamFrameTimes(30).length, 30);
  const long = streamFrameTimes(600);
  assert.ok(long.length <= 40 && long.length >= 32, `${long.length} stills`);
  for (const times of [short, streamFrameTimes(30), long]) {
    assert.ok(times.every((t, i) => t > 0 && (i === 0 || t > times[i - 1])), 'in order, after the start');
  }
  assert.ok(long.at(-1) < 600);
});

test('marks for finding the cuts: four a second, at most 240, all inside the video', () => {
  assert.deepEqual(streamMarkTimes(0), []);
  assert.deepEqual(streamMarkTimes(Number.NaN), []);
  assert.deepEqual(streamMarkTimes(2), [0.125, 0.375, 0.625, 0.875, 1.125, 1.375, 1.625, 1.875]);
  assert.equal(streamMarkTimes(30).length, 120);
  const long = streamMarkTimes(90);
  assert.equal(long.length, 240);
  assert.ok(long.every((t, i) => t > 0 && t < 90 && (i === 0 || t > long[i - 1])), 'in order, inside the video');
});

test("clips and the trimmer get TikTok's player without its controls", () => {
  assert.match(tiktokPlayerUrl('1'), /controls=1/);
  assert.match(tiktokPlayerUrl('1', true), /controls=0&progress_bar=0&play_button=0/);
  assert.match(tiktokPage('7301234567890123456', true), /player\/v1\/7301234567890123456\?autoplay=1&muted=1&loop=0&controls=0/);
});

test('a streamed workout keeps the post, never the address found for it', () => {
  const ig = { url: 'https://www.instagram.com/reel/DAbc123xyz/', streamed: true, thumbnailUrl: 'local:covers/a.jpg' };
  const tt = { url: 'https://www.tiktok.com/@/video/7301234567890123456', streamed: true };
  const ours = { url: 'https://www.instagram.com/reel/Old/', videoUrl: '/media/abc/video.mp4' };
  assert.equal(postToFind(ig), ig.url);
  assert.equal(postToFind(tt), null, 'TikTok: the phone reads its page itself, no page loads to find it');
  assert.equal(postToFind(ours), null, 'a video of ours is not streamed');
  assert.equal(postToFind({ ...ig, items: [{ kind: 'photo' }, { kind: 'photo' }] }), null, 'a carousel of pictures has no video to find');
  assert.equal(postToFind({ url: 'https://www.tiktok.com/@coach/photo/7301234567890123999', streamed: true }), null, 'a TikTok photo post has no video');

  const found = 'https://instagram.fmla1-1.fna.fbcdn.net/v/t50/video.mp4?oe=6750A1B2';
  const shown = withStreamVideo(ig, (post) => (post === ig.url ? found : null));
  assert.equal(shown.videoUrl, found);
  assert.equal(withStreamVideo(ig, () => null), ig, 'not found yet: unchanged');
  assert.equal(withStreamVideo(tt, () => null).videoUrl, tiktokUri('7301234567890123456'), 'not read yet (or refused): TikTok’s player');
  const ttVideo = 'https://v16-webapp-prime.tiktok.com/video/tos/maliva/abc/?mime_type=video_mp4&expire=1765000000&tk=tt_chain_token';
  assert.equal(withStreamVideo(tt, (post) => (post === tt.url ? ttVideo : null)).videoUrl, ttVideo, 'read for our own player: its address');
  assert.equal(tiktokIdOf(tiktokUri('7301234567890123456')), '7301234567890123456');
  assert.equal(tiktokIdOf(found), null);
  assert.equal(withStreamVideo(ours, () => found), ours, 'our own video is left alone');

  const workout = { id: 'w', source: shown, blocks: [{ id: 'b', source: { ...tt, videoUrl: tiktokUri('7301234567890123456') } }, { id: 'c', source: ours }, { id: 'd' }] };
  assert.equal(isStreamed(workout), true);
  const saved = dropStreamAddresses(workout);
  assert.deepEqual(saved.source, ig);
  assert.deepEqual(saved.blocks[0].source, tt);
  assert.equal(saved.blocks[1].source, ours, "a merged part's own video is kept");
  assert.equal(saved.blocks[2], workout.blocks[2]);
  const plain = { id: 'p', source: ours, blocks: [{ id: 'b' }] };
  assert.equal(isStreamed(plain), false);
  assert.equal(dropStreamAddresses(plain), plain, 'nothing streamed: the same workout');
  assert.deepEqual(dropStreamAddresses({ id: 'x', source: { ...tt, videoUrl: ttVideo }, blocks: [] }).source, tt, 'a TikTok address found for our player is never saved');
});

test('a streamed TikTok video is read for our own player; photo posts and other sites are not', () => {
  const tt = { url: 'https://www.tiktok.com/@maya.moves/video/7301234567890123456', streamed: true };
  assert.equal(tiktokVideoPost(tt), tt.url);
  assert.equal(tiktokVideoPost({ ...tt, streamed: false }), null, 'a video of ours');
  assert.equal(tiktokVideoPost({ ...tt, items: [{ kind: 'photo' }] }), null, 'a photo post');
  assert.equal(tiktokVideoPost({ url: 'https://www.tiktok.com/@maya.moves/photo/7301234567890123999', streamed: true }), null);
  assert.equal(tiktokVideoPost({ url: 'https://www.instagram.com/reel/DAbc123xyz/', streamed: true }), null);
  assert.equal(tiktokVideoPost(null), null);
});

test('a post’s site, for its link and the logo beside the coach', () => {
  assert.equal(postPlatform('https://www.instagram.com/reel/DAbc123xyz/'), 'instagram');
  assert.equal(postPlatform('https://instagr.am/p/C9_x-Yz/'), 'instagram');
  assert.equal(postPlatform('https://www.tiktok.com/@maya.moves/video/7301234567890123456'), 'tiktok');
  assert.equal(postPlatform('https://vm.tiktok.com/ZMabc123/'), 'tiktok');
  assert.equal(postPlatform('https://m.youtube.com/shorts/abcdefghijk'), 'youtube');
  assert.equal(postPlatform('https://youtu.be/abcdefghijk'), 'youtube');
  assert.equal(postPlatform('https://www.facebook.com/reel/123456789'), 'facebook');
  assert.equal(postPlatform('https://fb.watch/abc123/'), 'facebook');
  assert.equal(postPlatform('https://notinstagram.com/reel/x'), null, 'a look-alike site');
  assert.equal(postPlatform('https://example.com/video.mp4'), null);
  assert.equal(postPlatform('local:videos/a.mp4'), null);
  assert.equal(postPlatform(''), null);
  assert.equal(postPlatform(null), null);
});


test('TikTok photo posts are told apart from videos, and have no player', () => {
  assert.equal(tiktokPhotoId('https://www.tiktok.com/@maya.moves/photo/7301234567890123999?lang=en'), '7301234567890123999');
  assert.equal(tiktokPhotoId('https://www.tiktok.com/@maya.moves/video/7301234567890123456'), null);
  assert.deepEqual(tiktokPost('https://www.tiktok.com/@maya.moves/photo/7301234567890123999'), { kind: 'photo', id: '7301234567890123999' });
  assert.deepEqual(tiktokPost('https://www.tiktok.com/@maya.moves/video/7301234567890123456'), { kind: 'video', id: '7301234567890123456' });
  assert.equal(tiktokPost('https://www.tiktok.com/@maya.moves'), null);
  assert.equal(tiktokHandle('https://www.tiktok.com/@maya.moves/photo/7301234567890123999'), 'maya.moves');
  assert.deepEqual(streamSource('https://www.tiktok.com/@maya.moves/photo/7301234567890123999?lang=en'), {
    platform: 'tiktok',
    driver: 'photos',
    id: '7301234567890123999',
    url: 'https://www.tiktok.com/@maya.moves/photo/7301234567890123999',
  });
});

test('the page reader and the answer keeper are plain scripts a page can run', () => {
  assert.doesNotThrow(() => new Function(POST_READER));
  assert.doesNotThrow(() => new Function(CAPTURE_HOOK));
  assert.doesNotThrow(() => new Function(`${GENERIC_DRIVER}\n${POST_READER}`));
  assert.match(GENERIC_DRIVER, /c\.type === 'hold'/);
});
