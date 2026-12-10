import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withCreator } from '../normalize.ts';
import { facebookHandle, facebookPageData, facebookTitle, moreFacebook } from '../post-data.ts';

// Shapes copied from Facebook's pages for a public reel (Dec 10, 2026), cut down.
const SD = 'https://video.xx.fbcdn.net/o1/v/a.mp4?_nc_cat=100&oe=6B20551E&tag=progressive_h264-basic-gen2_360p';
const HD = 'https://video.xx.fbcdn.net/o1/v/b.mp4?_nc_cat=100&oe=6B20551E&tag=progressive_h264-basic-gen2_720p';
const PIC = 'https://scontent.xx.fbcdn.net/v/t39.30808-1/1_n.jpg?stp=s100x100&oe=6B20601C';

// A share link's page: preview tags and a title holding the whole caption and the coach's name.
const sharePage = `<html><head><title>One kettlebell. Eight exercises. 🔥

• 5x Front to Backs
• 5x Upright Rows

This workout was inspired by @apapakle 🙌 | Vadim Firsov - Kettlebell Workouts | Facebook</title>
<meta property="og:url" content="https://www.facebook.com/reel/1681891943344965/" />
<meta property="og:image" content="https://scontent.xx.fbcdn.net/v/cover.jpg?a=1&amp;b=2" />
<meta property="og:description" content="One kettlebell. Eight exercises. &#x1f525;

• 5x Front to Backs…" />
<meta property="og:video" content="${SD.replace(/&/g, '&amp;')}" />
</head></html>`;

// The post's own page on a phone: the owner's picture, name and handle in the page's script.
const postPage = `<html><head><title>Loading</title></head><body><script>
{screen_query_payload:{params:{entry:"reel",video_id:"1681891943344965",vanity:"kbmhvadimf"}}}
{profile_pic_url:"${PIC.replace(/\//g, '\\/')}",username:"Vadim Firsov - Kettlebell Workouts",owner_id:"61555732317892",is_verified:false,
video_duration:100610,video_dash_manifest:null,playable_url:"${SD.replace(/\//g, '\\/')}"}
</script></body></html>`;

// Its desktop page: JSON, with the HD address and the owner's picture.
const desktopPage = `<script type="application/json">{"browser_native_hd_url":"${HD.replace(/\//g, '\\/')}","browser_native_sd_url":"${SD.replace(/\//g, '\\/')}",
"owner":{"__typename":"User","name":"Vadim Firsov - Kettlebell Workouts","gender":"UNKNOWN","id":"61555732317892","profile_picture":{"uri":"${PIC.replace(/\//g, '\\/')}"}}}</script>`;

test('a share link page gives the whole caption, the coach and the video', () => {
  const p = facebookPageData(sharePage, 'https://www.facebook.com/share/v/19sbA9vVzu/');
  assert.equal(p.url, 'https://www.facebook.com/reel/1681891943344965/');
  assert.equal(p.name, 'Vadim Firsov - Kettlebell Workouts');
  assert.ok(p.caption.startsWith('One kettlebell.'));
  assert.ok(p.caption.endsWith('inspired by @apapakle 🙌'), 'the title’s caption, longer than the cut preview text');
  assert.equal(p.video, SD);
  assert.equal(p.cover, 'https://scontent.xx.fbcdn.net/v/cover.jpg?a=1&b=2');
  assert.equal(p.avatar, null);
  assert.equal(p.handle, null);
});

test('the post page gives the coach picture, handle and length', () => {
  const p = facebookPageData(postPage, 'https://www.facebook.com/kbmhvadimf/videos/1681891943344965/?extid=reels');
  assert.equal(p.name, 'Vadim Firsov - Kettlebell Workouts');
  assert.equal(p.avatar, PIC);
  assert.equal(p.handle, 'kbmhvadimf');
  assert.equal(p.video, SD);
  assert.equal(p.duration, 100.61);
});

test('the desktop page gives the HD address and the picture', () => {
  const p = facebookPageData(desktopPage, 'https://www.facebook.com/kbmhvadimf/videos/1681891943344965/');
  assert.equal(p.video, HD);
  assert.equal(p.avatar, PIC);
  assert.equal(p.handle, 'kbmhvadimf');
});

test('reads put together keep the first read and fill its gaps', () => {
  const p = moreFacebook(facebookPageData(sharePage), facebookPageData(postPage));
  assert.equal(p.avatar, PIC);
  assert.equal(p.handle, 'kbmhvadimf');
  assert.ok(p.caption.endsWith('🙌'));
  assert.equal(facebookPageData('<html><title>Facebook</title></html>'), null);
});

test('titles and addresses', () => {
  assert.deepEqual(facebookTitle('Leg day | Maya | Facebook'), { caption: 'Leg day', name: 'Maya' });
  assert.deepEqual(facebookTitle('Log into Facebook | Facebook'), { caption: null, name: null });
  assert.equal(facebookHandle('https://www.facebook.com/kbmhvadimf/videos/1/'), 'kbmhvadimf');
  assert.equal(facebookHandle('https://www.facebook.com/watch/videos/1/'), null);
  assert.equal(facebookHandle('https://www.facebook.com/reel/1/'), null);
});

test('the coach the phone read from the post gets the credit', () => {
  const coach = (name) => ({ name, handle: '@apapakle', platform: 'other', avatarUrl: null });
  const w = { creators: [coach('Unknown coach')], source: { url: 'x', creator: coach('apapakle') }, blocks: [{ source: { creator: coach('apapakle') } }] };
  const out = withCreator(w, { name: 'Vadim Firsov', handle: '@kbmhvadimf', avatarUrl: 'local:avatars/v.jpg' });
  for (const c of [out.creators[0], out.source.creator, out.blocks[0].source.creator]) assert.deepEqual(c, { name: 'Vadim Firsov', handle: '@kbmhvadimf', platform: 'other', avatarUrl: 'local:avatars/v.jpg' });
  // The import named the coach right but guessed their handle from the caption: the handle read wins.
  const named = withCreator({ ...w, creators: [{ name: 'Vadim Firsov', handle: '@apapakle' }] }, { name: 'Vadim Firsov', handle: '@kbmhvadimf' });
  assert.equal(named.creators[0].handle, '@kbmhvadimf');
  // Only a picture read (Instagram): the import's name stays.
  const ig = withCreator(w, { name: '', avatarUrl: 'local:avatars/a.jpg' });
  assert.equal(ig.source.creator.name, 'apapakle');
  assert.equal(ig.source.creator.avatarUrl, 'local:avatars/a.jpg');
});
