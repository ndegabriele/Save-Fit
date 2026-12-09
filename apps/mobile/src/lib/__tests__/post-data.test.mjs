import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withAvatar } from '../normalize.ts';
import { storyboardFrames, youtubeStoryboard } from '../post-data.ts';
import { instagramEmbedData, jsonInHtml, moreYouTube, parseJsonText, pickAvatar, postFromJson, postFromTexts, tiktokFromTexts, tiktokPageData, youtubeOEmbedData, youtubePageData } from '../post-data.ts';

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

test('a YouTube Short’s page: title, full description, channel, its picture at 320 px, cover and length', () => {
  const player = {
    videoDetails: { videoId: '9AUMle8eARQ', title: '3 kettlebell moves', lengthSeconds: '16', author: 'Coach Sam', shortDescription: 'Swings x10\nGoblet squats x8\n3 rounds', thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/9AUMle8eARQ/default.jpg', width: 120 }, { url: 'https://i.ytimg.com/vi/9AUMle8eARQ/hq720.jpg', width: 1280 }] } },
    microformat: { playerMicroformatRenderer: { ownerProfileUrl: 'http://www.youtube.com/@coachsam', ownerChannelName: 'Coach Sam' } },
  };
  const initial = { overlay: { reelPlayerHeaderRenderer: { channelThumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/abc=s48-c-k-c0x00ffffff-no-rj', width: 48 }, { url: 'https://yt3.ggpht.com/abc=s88-c-k-c0x00ffffff-no-rj', width: 88 }] } } } };
  const html = `<html><head><meta property="og:title" content="3 kettlebell moves"></head><body><script>var ytInitialPlayerResponse = ${JSON.stringify(player)};var meta = {};</script><script>var ytInitialData = ${JSON.stringify(initial)};</script></body></html>`;
  assert.deepEqual(youtubePageData(html), {
    title: '3 kettlebell moves',
    description: 'Swings x10\nGoblet squats x8\n3 rounds',
    author: 'Coach Sam',
    handle: 'coachsam',
    avatar: 'https://yt3.ggpht.com/abc=s320-c-k-c0x00ffffff-no-rj',
    cover: 'https://i.ytimg.com/vi/9AUMle8eARQ/hq720.jpg',
    duration: 16,
    storyboard: null,
  });
  // A watch page names the channel's picture beside the video; a consent page names nothing.
  const watch = `<script>var ytInitialData = ${JSON.stringify({ c: [{ videoOwnerRenderer: { thumbnail: { thumbnails: [{ url: '//yt3.ggpht.com/xyz=s48-c', width: 48 }] } } }] })};</script><meta property="og:title" content="Leg day">`;
  assert.equal(youtubePageData(watch).avatar, 'https://yt3.ggpht.com/xyz=s320-c');
  assert.equal(youtubePageData(watch).title, 'Leg day');
  assert.equal(youtubePageData('<html><form action="https://consent.youtube.com/save"></form></html>'), null);
});

test('YouTube’s embed info gives the title, channel and cover, and fills what the page left out', () => {
  const embed = youtubeOEmbedData({ title: '3 kettlebell moves', author_name: 'Coach Sam', author_url: 'https://www.youtube.com/@coachsam', thumbnail_url: 'https://i.ytimg.com/vi/9AUMle8eARQ/hqdefault.jpg', type: 'video' });
  assert.deepEqual(embed, { title: '3 kettlebell moves', description: null, author: 'Coach Sam', handle: 'coachsam', avatar: null, cover: 'https://i.ytimg.com/vi/9AUMle8eARQ/hqdefault.jpg', duration: null, storyboard: null });
  assert.equal(youtubeOEmbedData({ type: 'video' }), null);
  const page = { title: null, description: 'Swings x10', author: null, handle: null, avatar: 'https://yt3.ggpht.com/a=s320', cover: null, duration: 16, storyboard: null };
  assert.deepEqual(moreYouTube(page, embed), { ...embed, description: 'Swings x10', avatar: 'https://yt3.ggpht.com/a=s320', duration: 16 });
  assert.equal(moreYouTube(null, embed), embed);
});

test('YouTube’s mobile site, which escapes its page data in a string, reads the same', () => {
  const initial = { overlay: { reelPlayerHeaderRenderer: { channelThumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/m=s48-c', width: 48 }] } } } };
  const escaped = JSON.stringify(initial).replace(/[{}"\/:=]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
  const player = { videoDetails: { title: 'Leg day "finisher"', shortDescription: 'Line one\nLine two', author: 'Coach Sam', lengthSeconds: '31' } };
  const html = `<script>var ytInitialPlayerResponse = ${JSON.stringify(player)};</script><script>var ytInitialData = '${escaped}';</script>`;
  const page = youtubePageData(html);
  assert.equal(page.title, 'Leg day "finisher"');
  assert.equal(page.description, 'Line one\nLine two');
  assert.equal(page.avatar, 'https://yt3.ggpht.com/m=s320-c');
  assert.equal(page.duration, 31);
});

test('another channel’s picture beside a related video is never taken for the coach’s', () => {
  const initial = { related: [{ lockupViewModel: { avatar: { avatarViewModel: { image: { sources: [{ url: 'https://yt3.ggpht.com/other=s68', width: 68 }] } } } } }], c: [{ compactVideoRenderer: { channelThumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/other2=s68', width: 68 }] } } }] };
  const html = `<script>var ytInitialPlayerResponse = ${JSON.stringify({ videoDetails: { title: 'Push day', author: 'Coach Sam' } })};</script><script>var ytInitialData = ${JSON.stringify(initial)};</script>`;
  assert.equal(youtubePageData(html).avatar, null);
});

test('TikTok page: the addresses its web player plays, the post’s own video first', async () => {
  const { tiktokPlayAddresses } = await import('../post-data.ts');
  const html = tiktokScript({
    __DEFAULT_SCOPE__: {
      // Another video earlier in the data than the post's own.
      'webapp.app-context': { preview: { video: { playAddr: 'https://v16/other.mp4' } } },
      'webapp.video-detail': {
        itemInfo: {
          itemStruct: {
            video: {
              playAddr: 'https://v16-webapp-prime.tiktok.com/video/main/?tk=tt_chain_token',
              bitrateInfo: [{ PlayAddr: { UrlList: ['https://v16-webapp-prime.tiktok.com/video/main/?tk=tt_chain_token', 'https://v19/hd.mp4'] } }, { PlayAddr: { UrlList: ['blob:x'] } }],
              downloadAddr: 'https://v16/download.mp4',
            },
          },
        },
      },
    },
  });
  assert.deepEqual(tiktokPlayAddresses(html), ['https://v16-webapp-prime.tiktok.com/video/main/?tk=tt_chain_token', 'https://v19/hd.mp4', 'https://v16/download.mp4']);
  // The older form: a list of addresses.
  assert.deepEqual(tiktokPlayAddresses(tiktokScript({ ItemModule: { 1: { video: { playAddr: { urlList: ['https://v16/old.mp4'] } } } } })), ['https://v16/old.mp4']);
  assert.deepEqual(tiktokPlayAddresses('<html>nothing</html>'), []);
  assert.deepEqual(tiktokPlayAddresses(tiktokScript({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { statusCode: 10204 } } })), []);
});

test('Set-Cookie as the phone sees it: cookie names, and TikTok’s visitor cookie', async () => {
  const { cookieNames, tiktokVisitorCookie } = await import('../post-data.ts');
  const folded = 'ttwid=1%7Cabc; Path=/; Domain=tiktok.com; Expires=Fri, 03 Dec 2027 10:00:00 GMT; HttpOnly, tt_chain_token=AbC-12_x/Y==; Path=/; Domain=.tiktok.com; Max-Age=15552000; Secure; HttpOnly, tt_csrf_token=q1; SameSite=Lax';
  assert.deepEqual(cookieNames(folded), ['ttwid', 'tt_chain_token', 'tt_csrf_token']);
  assert.equal(tiktokVisitorCookie(folded), 'tt_chain_token=AbC-12_x/Y==');
  assert.equal(tiktokVisitorCookie('tt_chain_token=first; Path=/'), 'tt_chain_token=first');
  assert.equal(tiktokVisitorCookie('ttwid=1; Path=/'), null);
  assert.equal(tiktokVisitorCookie('my_tt_chain_token=no; Path=/'), null);
  assert.deepEqual(cookieNames(''), []);
});

test('YouTube’s preview pictures: the biggest level of its storyboard, and where each frame is in its sheets', () => {
  const spec =
    'https://i.ytimg.com/sb/nKu_lABLEKY/storyboard3_L$L/$N.jpg?sqp=abc|48#27#100#10#10#0#default#rs$A|80#45#23#10#10#1000#M$M#rs$B|160#90#23#5#5#1000#M$M#rs$C';
  const sb = youtubeStoryboard(spec);
  assert.deepEqual(sb, { url: 'https://i.ytimg.com/sb/nKu_lABLEKY/storyboard3_L2/M$M.jpg?sqp=abc&sigh=rs$C', width: 160, height: 90, count: 23, cols: 5, rows: 5, every: 1 });
  const frames = storyboardFrames(sb, 22);
  // One a second up to the end: frame 22 would be at 22 s, past a 22 s video.
  assert.equal(frames.length, 22);
  assert.deepEqual(frames[0], { sheet: 'https://i.ytimg.com/sb/nKu_lABLEKY/storyboard3_L2/M0.jpg?sqp=abc&sigh=rs$C', x: 0, y: 0, t: 0 });
  assert.deepEqual(frames[7], { sheet: 'https://i.ytimg.com/sb/nKu_lABLEKY/storyboard3_L2/M0.jpg?sqp=abc&sigh=rs$C', x: 320, y: 90, t: 7 });
  // With 2 × 2 to a sheet, the fifth frame starts the second sheet; with no interval, frames spread over the length.
  const small = { ...sb, cols: 2, rows: 2, every: 0 };
  const f = storyboardFrames(small, 23);
  assert.equal(f[4].sheet.endsWith('M1.jpg?sqp=abc&sigh=rs$C'), true);
  assert.deepEqual([f[4].x, f[4].y, f[4].t], [0, 0, 4]);
  assert.equal(youtubeStoryboard(null), null);
  assert.equal(youtubeStoryboard('nonsense'), null);
  // Only the tiny one-sheet level: nothing worth reading.
  assert.equal(youtubeStoryboard('https://i.ytimg.com/sb/x/storyboard3_L$L/$N.jpg|48#27#100#10#10#0#default#rs$A'), null);
});

test('a page’s storyboard spec is read with the rest of the video’s details', () => {
  const player = { videoDetails: { title: 'Leg day', lengthSeconds: '22' }, storyboards: { playerStoryboardSpecRenderer: { spec: 'https://i.ytimg.com/sb/x/storyboard3_L$L/$N.jpg?sqp=a|48#27#100#10#10#0#default#rs$A|90#160#23#5#5#1000#M$M#rs$B' } } };
  const page = youtubePageData(`<script>var ytInitialPlayerResponse = ${JSON.stringify(player)};</script>`);
  assert.equal(page.storyboard.width, 90);
  assert.equal(page.storyboard.height, 160);
  assert.equal(page.storyboard.url, 'https://i.ytimg.com/sb/x/storyboard3_L1/M$M.jpg?sqp=a&sigh=rs$B');
});

test('a carousel video’s addresses: plain H.264 before VP9/AV1, every one kept to try in turn', async () => {
  const { videoTag, videoRank } = await import('../post-data.ts');
  const efg = (tag) => Buffer.from(JSON.stringify({ vencode_tag: tag })).toString('base64url');
  const vp9 = `https://scontent.cdninstagram.com/v/a.mp4?efg=${efg('xpv_progressive.INSTAGRAM.CAROUSEL_ITEM.C3.720.vp9_basic')}&oe=1`;
  const h264 = `https://scontent.cdninstagram.com/v/b.mp4?efg=${efg('xpv_progressive.INSTAGRAM.CAROUSEL_ITEM.C3.720.dash_baseline_1_v1')}&oe=1`;
  assert.equal(videoTag(h264), 'xpv_progressive.INSTAGRAM.CAROUSEL_ITEM.C3.720.dash_baseline_1_v1');
  assert.equal(videoTag('https://x/no-tag.mp4'), null);
  assert.ok(videoRank(h264) < videoRank(vp9));
  const media = { code: 'ABC', carousel_media: [{ media_type: 2, video_versions: [{ url: vp9 }, { url: h264 }, { url: vp9 }], image_versions2: { candidates: [{ url: 'https://x/c.jpg', width: 640 }] } }] };
  const post = postFromJson([media], 'ABC');
  assert.equal(post.items[0].video, h264);
  assert.deepEqual(post.items[0].videos, [h264, vp9]);
});

test('a video Instagram names only in VP9 opens from the H.264 track of its DASH manifest', async () => {
  const { dashH264 } = await import('../post-data.ts');
  const efg = (tag) => Buffer.from(JSON.stringify({ vencode_tag: tag })).toString('base64url');
  const vp9 = `https://scontent.cdninstagram.com/v/a.mp4?efg=${efg('xpv_progressive.INSTAGRAM.CAROUSEL_ITEM.vp9_basic')}`;
  const manifest =
    '<MPD><Period><AdaptationSet><Representation id="1" mimeType="video/mp4" codecs="vp09.00.30.08" height="1280"><BaseURL>https://x/vp9.mp4</BaseURL></Representation>' +
    '<Representation id="2" mimeType="video/mp4" codecs="avc1.4d401f" height="720" FBQualityLabel="720p"><BaseURL>https://x/h264-720.mp4?a=1&amp;b=2</BaseURL></Representation>' +
    '<Representation id="3" mimeType="video/mp4" codecs="avc1.4d401e" height="480"><BaseURL>https://x/h264-480.mp4</BaseURL></Representation>' +
    '<Representation id="4" mimeType="audio/mp4" codecs="mp4a.40.5"><BaseURL>https://x/audio.mp4</BaseURL></Representation></AdaptationSet></Period></MPD>';
  assert.equal(dashH264(manifest), 'https://x/h264-720.mp4?a=1&b=2');
  assert.equal(dashH264(null), null);
  const media = { code: 'ABC', carousel_media: [{ media_type: 2, video_versions: [{ url: vp9 }], video_dash_manifest: manifest }] };
  const item = postFromJson([media], 'ABC').items[0];
  assert.equal(item.video, 'https://x/h264-720.mp4?a=1&b=2');
  assert.deepEqual(item.videos, ['https://x/h264-720.mp4?a=1&b=2', vp9]);
});
