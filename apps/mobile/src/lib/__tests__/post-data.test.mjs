import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withAvatar } from '../normalize.ts';
import { instagramEmbedData, jsonInHtml, parseJsonText, pickAvatar, postFromJson, postFromTexts, tiktokFromTexts, tiktokPageData } from '../post-data.ts';

// Instagram's app-shaped answer for a carousel: a photo, then a video.
const appCarousel = {
  data: {
    xdt_api__v1__media__shortcode__web_info: {
      items: [
        {
          code: 'ABC123',
          media_type: 8,
          carousel_media: [
            { media_type: 1, original_width: 1080, original_height: 1350, image_versions2: { candidates: [{ url: 'https://cdn/p1_2160.jpg', width: 2160 }, { url: 'https://cdn/p1_1080.jpg', width: 1080 }, { url: 'https://cdn/p1_640.jpg', width: 640 }] } },
            { media_type: 2, video_versions: [{ url: 'https://cdn/v2.mp4' }], image_versions2: { candidates: [{ url: 'https://cdn/v2.jpg', width: 720 }] }, video_duration: 14.5 },
          ],
          user: { username: 'maya.moves', profile_pic_url: 'https://cdn/maya_150.jpg', hd_profile_pic_url_info: { url: 'https://cdn/maya_hd.jpg' } },
          caption: { text: '3 rounds' },
        },
      ],
    },
  },
};

// The web's shape: children are nodes with their own codes.
const webCarousel = {
  data: {
    xdt_shortcode_media: {
      shortcode: 'XYZ',
      edge_sidecar_to_children: {
        edges: [
          { node: { shortcode: 'c1', is_video: false, display_url: 'https://cdn/a.jpg', dimensions: { width: 1080, height: 1350 } } },
          { node: { shortcode: 'c2', is_video: true, display_url: 'https://cdn/b.jpg', video_url: 'https://cdn/b.mp4', video_duration: 9.2 } },
        ],
      },
      owner: { username: 'coach.k', profile_pic_url: 'https://cdn/k.jpg' },
      edge_media_to_caption: { edges: [{ node: { text: 'Legs day' } }] },
    },
  },
};

test('a carousel in Instagram’s app shape: pictures and videos in order, the coach and their largest picture', () => {
  const post = postFromJson([appCarousel], 'ABC123');
  assert.deepEqual(post?.items, [
    { kind: 'photo', image: 'https://cdn/p1_1080.jpg', video: null, d: null, w: 1080, h: 1350 },
    { kind: 'video', image: 'https://cdn/v2.jpg', video: 'https://cdn/v2.mp4', d: 14.5, w: null, h: null },
  ]);
  assert.deepEqual(post?.owner, { handle: 'maya.moves', avatar: 'https://cdn/maya_hd.jpg' });
  assert.equal(post?.caption, '3 rounds');
  assert.equal(post?.video, null);
});

test('a carousel in the web’s shape, found by its code and not its children’s', () => {
  const post = postFromJson([webCarousel], 'XYZ');
  assert.deepEqual(post?.items?.map((i) => [i.kind, i.image, i.video ?? null, i.d ?? null]), [
    ['photo', 'https://cdn/a.jpg', null, null],
    ['video', 'https://cdn/b.jpg', 'https://cdn/b.mp4', 9.2],
  ]);
  assert.deepEqual(post?.owner, { handle: 'coach.k', avatar: 'https://cdn/k.jpg' });
  assert.equal(post?.caption, 'Legs day');
  // Without a code, the carousel still beats its own children.
  assert.equal(postFromJson([webCarousel], null)?.items?.length, 2);
  // Another post's data says nothing about this one.
  assert.equal(postFromJson([webCarousel], 'OTHER'), null);
});

test('a single video names its address and has no items; a single photo is one item', () => {
  const reel = { items: [{ code: 'R1', media_type: 2, video_versions: [{ url: 'https://cdn/r.mp4' }], image_versions2: { candidates: [{ url: 'https://cdn/r.jpg', width: 720 }] }, user: { username: 'a', profile_pic_url: 'https://cdn/a.jpg' } }] };
  assert.deepEqual(postFromJson([reel], 'R1'), { items: null, video: 'https://cdn/r.mp4', owner: { handle: 'a', avatar: 'https://cdn/a.jpg' }, caption: null });
  const photo = { shortcode: 'P1', is_video: false, display_url: 'https://cdn/p.jpg' };
  assert.deepEqual(postFromJson([photo], 'P1')?.items, [{ kind: 'photo', image: 'https://cdn/p.jpg', video: null, d: null, w: null, h: null }]);
});

test('the richest reading of a post wins, and the coach comes from wherever their picture is', () => {
  const bare = { data: { media: { code: 'ABC123', image_versions2: { candidates: [{ url: 'https://cdn/first.jpg', width: 1080 }] } } } };
  const ownerOnly = { data: { media: { code: 'ABC123', display_url: 'https://cdn/x.jpg', owner: { username: 'maya.moves', profile_pic_url: 'https://cdn/o.jpg' } } } };
  const post = postFromJson([bare, ownerOnly], 'ABC123');
  assert.equal(post?.items?.length, 1);
  assert.equal(post?.owner?.avatar, 'https://cdn/o.jpg');
  assert.equal(postFromJson([bare, appCarousel], 'ABC123')?.items?.length, 2);
});

test('texts are read past their guard and line by line', () => {
  assert.deepEqual(parseJsonText('for (;;);{"a":1}'), [{ a: 1 }]);
  assert.deepEqual(parseJsonText('{"a":1}\n{"b":2}\nnot json'), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(parseJsonText('<html>'), []);
  assert.equal(postFromTexts([`for (;;);${JSON.stringify(appCarousel)}`, 'nonsense'], 'ABC123')?.items?.length, 2);
});

test('the embed page’s data, written as a string inside its script, and its header picture', () => {
  const context = { context: {}, gql_data: { shortcode_media: webCarousel.data.xdt_shortcode_media } };
  const html = `<html><body><a class="Avatar InsideRing" href="https://www.instagram.com/coach.k/"><span class="AvatarContainer"><img src="https://cdn/emb.jpg?a=1&amp;b=2" alt="coach.k" class="Image"></span></a>
<script>requireLazy(["E"], function (E) { E.handle({"contextJSON":${JSON.stringify(JSON.stringify(context))}}); });</script></body></html>`;
  const post = instagramEmbedData(html, 'XYZ');
  assert.equal(post?.items?.length, 2);
  assert.equal(post?.owner?.avatar, 'https://cdn/k.jpg');
  // No data at all: the header picture alone.
  const header = instagramEmbedData(html.replace(/<script>[\s\S]*<\/script>/, ''), 'XYZ');
  assert.deepEqual(header, { items: null, video: null, owner: { handle: null, avatar: 'https://cdn/emb.jpg?a=1&b=2' }, caption: null });
  // Older embed pages hand the data to a loader.
  const old = `<script>window.__additionalDataLoaded('extra',${JSON.stringify({ shortcode_media: webCarousel.data.xdt_shortcode_media })});</script>`;
  assert.equal(postFromJson(jsonInHtml(old), 'XYZ')?.items?.length, 2);
});

test('the coach’s picture among those a page shows: the one naming their handle', () => {
  const shown = [
    { url: 'u1', alt: "someone.else's profile picture" },
    { url: 'u2', alt: "maya.moves's profile picture" },
  ];
  assert.equal(pickAvatar(shown, '@maya.moves'), 'u2');
  assert.equal(pickAvatar(shown, null), 'u1');
  assert.equal(pickAvatar(shown, 'nobody'), null);
  assert.equal(pickAvatar([], null), null);
});

const tiktokScript = (data) => `<html><head><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(data)}</script></head></html>`;

test('TikTok’s page data: caption, coach, picture, and a photo post’s pictures (JPEG first)', () => {
  const html = tiktokScript({
    __DEFAULT_SCOPE__: {
      'webapp.video-detail': {
        statusCode: 0,
        itemInfo: {
          itemStruct: {
            id: '7350',
            desc: 'Leg day: 3 rounds',
            author: { uniqueId: 'maya.moves', nickname: 'Maya', avatarLarger: 'https://p16/maya.jpeg', avatarThumb: 'https://p16/t.jpeg' },
            video: { cover: 'https://p16/cover.jpeg', duration: 29 },
            imagePost: { images: [{ imageURL: { urlList: ['https://p16/1.heic', 'https://p16/1.jpeg'] } }, { imageURL: { urlList: ['https://p16/2.webp'] } }] },
          },
        },
      },
    },
  }).replace('https://p16/maya.jpeg', 'https:\\u002F\\u002Fp16\\u002Fmaya.jpeg');
  assert.deepEqual(tiktokPageData(html), {
    status: 0,
    caption: 'Leg day: 3 rounds',
    handle: 'maya.moves',
    name: 'Maya',
    avatar: 'https://p16/maya.jpeg',
    photos: ['https://p16/1.jpeg', 'https://p16/2.webp'],
    cover: 'https://p16/cover.jpeg',
    duration: 29,
  });
});

test('TikTok’s older page data, a profile page, a refusal, and a picture named loosely', () => {
  const sigi = `<script id="SIGI_STATE" type="application/json">${JSON.stringify({
    ItemModule: { 7350: { desc: 'Core', author: 'maya.moves', video: { duration: 12 } } },
    UserModule: { users: { 'maya.moves': { uniqueId: 'maya.moves', nickname: 'Maya', avatarLarger: 'https://p16/a.jpeg' } } },
  })}</script>`;
  const old = tiktokPageData(sigi);
  assert.equal(old?.caption, 'Core');
  assert.equal(old?.handle, 'maya.moves');
  assert.equal(old?.avatar, 'https://p16/a.jpeg');
  assert.equal(old?.duration, 12);
  const profile = tiktokPageData(tiktokScript({ __DEFAULT_SCOPE__: { 'webapp.user-detail': { userInfo: { user: { uniqueId: 'maya.moves', avatarLarger: 'https://p16/u.jpeg' } } } } }));
  assert.equal(profile?.avatar, 'https://p16/u.jpeg');
  const refused = tiktokPageData(tiktokScript({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { statusCode: 10204 } } }));
  assert.equal(refused?.status, 10204);
  assert.equal(refused?.caption, null);
  assert.equal(tiktokPageData('<div>"avatarLarger":"https:\\u002F\\u002Fp16\\u002Fz.jpeg"</div>')?.avatar, 'https://p16/z.jpeg');
  assert.equal(tiktokPageData('<html>nothing</html>'), null);
  // The same data as the page reader sends it.
  assert.equal(tiktokFromTexts([JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: { desc: 'Arms', author: { uniqueId: 'k' } } } } } })])?.caption, 'Arms');
});

test('a streamed post’s coach gets the picture kept on the phone, wherever they’re named, unless they have one', () => {
  const coach = { name: 'Maya', handle: '@maya.moves', platform: 'instagram', avatarUrl: null };
  const w = {
    id: 'w',
    title: 'Legs',
    creators: [coach, { name: 'Other', avatarUrl: 'https://x/o.jpg' }],
    source: { url: 'https://www.instagram.com/p/ABC/', streamed: true, creator: coach },
    blocks: [{ id: 'b', source: { url: 'https://www.instagram.com/p/ABC/', streamed: true, creator: coach }, exercises: [] }, { id: 'c', source: null, exercises: [] }],
  };
  const out = withAvatar(w, 'local:avatars/a.jpg');
  assert.deepEqual(out.creators.map((c) => c.avatarUrl), ['local:avatars/a.jpg', 'https://x/o.jpg']);
  assert.equal(out.source.creator.avatarUrl, 'local:avatars/a.jpg');
  assert.equal(out.blocks[0].source.creator.avatarUrl, 'local:avatars/a.jpg');
  assert.equal(out.blocks[1].source, null);
});
