/**
 * What a post's own data says about it: whether it's a carousel or a photo post, its pictures and
 * videos in order, and the coach's profile picture. Read from what the post's page already loaded
 * (Instagram), its public embed page, or TikTok's page, all on the phone: the server never asks the
 * platform for anything of a streamed post. No runtime imports, so the node tests can run it.
 */

/** One picture or video of a carousel, or the one picture of a photo post. */
export type PostItem = {
  kind: 'photo' | 'video';
  /** A picture: the photo itself. A video: its cover picture. */
  image: string | null;
  /** A video's own address, a plain MP4 our player can stream, when the data names it. */
  video?: string | null;
  /** Every address the data names for that video, the likeliest to play on a phone first (`video` is the first). */
  videos?: string[];
  /** A video's length in seconds. */
  d?: number | null;
  w?: number | null;
  h?: number | null;
};

/** A post's coach as its data names them. */
export type PostOwner = { handle: string | null; avatar: string | null };

export type PostData = {
  /** The post's pictures and videos in order; null for a single video, which the page's player handles. */
  items: PostItem[] | null;
  /** A single video's own address, when the data names it. */
  video: string | null;
  owner: PostOwner | null;
  caption: string | null;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Every object inside a parsed JSON value, nearest the top first. */
function* objects(root: unknown, max = 400_000): Generator<Obj> {
  const queue: unknown[] = [root];
  for (let i = 0; i < queue.length && i < max; i++) {
    const v = queue[i];
    if (Array.isArray(v)) {
      for (const x of v) if (typeof x === 'object' && x) queue.push(x);
      continue;
    }
    const o = obj(v);
    if (!o) continue;
    yield o;
    for (const x of Object.values(o)) if (typeof x === 'object' && x) queue.push(x);
  }
}

/**
 * A text the page fetched or holds, as JSON: several answers on separate lines are each read, and
 * the guard some sites put in front ("for (;;);") is dropped. Nothing when it isn't JSON.
 */
export function parseJsonText(text: string): unknown[] {
  const body = text.replace(/^\s*(?:for\s*\(\s*;\s*;\s*\)\s*;|while\s*\(\s*1\s*\)\s*;)/, '');
  try {
    return [JSON.parse(body)];
  } catch {
    const out: unknown[] = [];
    for (const line of body.split('\n')) {
      const t = line.trim();
      if (!t.startsWith('{') && !t.startsWith('[')) continue;
      try {
        out.push(JSON.parse(t));
      } catch {
        // Not a whole answer on its own.
      }
    }
    return out;
  }
}

/** The JSON object starting at `start` in `text` (a "{"), matched brace for brace, or null. */
function jsonAt(text: string, start: number): unknown {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length && i - start < 5_000_000; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** "&amp;" and friends in an attribute or text of a page's HTML. */
const decodeHtml = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/**
 * The data a page's HTML carries for its scripts: JSON script tags, the embed page's "contextJSON"
 * (JSON written as a string), and objects handed to its loaders (__additionalDataLoaded, _sharedData).
 */
export function jsonInHtml(html: string): unknown[] {
  const out: unknown[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    out.push(...parseJsonText(m[1] ?? ''));
  }
  for (const m of html.matchAll(/"contextJSON"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    try {
      out.push(JSON.parse(JSON.parse(`"${m[1]}"`) as string));
    } catch {
      // Cut short or written differently: the other forms may still have it.
    }
  }
  for (const m of html.matchAll(/(?:__additionalDataLoaded\(\s*['"][^'"]*['"]\s*,|_sharedData\s*=)\s*/g)) {
    const at = (m.index ?? 0) + m[0].length;
    if (html[at] === '{') out.push(jsonAt(html, at));
  }
  return out.filter((x) => x !== null && x !== undefined);
}

/** The largest picture no wider than 1440 px a media object names, else the first one. */
function bestImage(c: Obj): string | null {
  const candidates = list(obj(c.image_versions2)?.candidates).map(obj).filter((x): x is Obj => !!x);
  let best: string | null = null;
  let width = 0;
  for (const x of candidates) {
    const url = str(x.url);
    const w = num(x.width) ?? 0;
    if (url && w <= 1440 && w > width) {
      best = url;
      width = w;
    }
  }
  best ??= str(candidates[0]?.url);
  if (best) return best;
  const resources = list(c.display_resources).map(obj).filter((x): x is Obj => !!x);
  return str(c.display_url) ?? str(resources[resources.length - 1]?.src) ?? str(c.thumbnail_src) ?? str(c.thumbnail_url);
}

/** base64url text → text, or null. No runtime imports here, so decoded by hand. */
function fromBase64(b64: string): string | null {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  let bits = 0;
  let value = 0;
  let out = '';
  for (const ch of clean) {
    const v = abc.indexOf(ch);
    if (v < 0) return null;
    value = (value << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((value >> bits) & 0xff);
    }
  }
  return out;
}

/**
 * How Instagram encoded a video, from its address's `efg` (base64 JSON with a "vencode_tag", e.g.
 * "xpv_progressive.INSTAGRAM.CAROUSEL_ITEM.C3.720.dash_baseline_1_v1"), or null.
 */
export function videoTag(address: string): string | null {
  const efg = /[?&]efg=([^&#]+)/.exec(address)?.[1];
  if (!efg) return null;
  let text: string | null = null;
  try {
    text = fromBase64(decodeURIComponent(efg));
  } catch {
    return null;
  }
  return text ? (/"vencode_tag"\s*:\s*"([^"]+)"/.exec(text)?.[1] ?? null) : null;
}

/** Lower plays on more phones: plain H.264 first, VP9 and AV1 (which many iPhones can't play) last. */
export function videoRank(address: string): number {
  const tag = (videoTag(address) ?? '').toLowerCase();
  if (/vp9|av1/.test(tag)) return 3;
  if (/baseline|progressive|h264|avc/.test(tag)) return 0;
  return 1;
}

/** A video's addresses, deduplicated, the likeliest to play first. */
function videoAddresses(c: Obj): string[] {
  const all = [...list(c.video_versions).map((v) => str(obj(v)?.url)), str(c.video_url)].filter((u): u is string => !!u);
  const unique = [...new Set(all)];
  const ranked = unique.map((u, i) => ({ u, i, r: videoRank(u) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.u);
  // Only VP9/AV1 named, which many iPhones can't open: the H.264 picture track of its DASH manifest first.
  const dash = dashH264(str(c.video_dash_manifest));
  if (dash && (!ranked.length || videoRank(ranked[0]!) >= 3)) return [dash, ...ranked.filter((u) => u !== dash)];
  return dash && !ranked.includes(dash) ? [...ranked, dash] : ranked;
}

/**
 * The H.264 picture-only track of a video's DASH manifest (Instagram's `video_dash_manifest`): one plain
 * MP4 file any iPhone opens, enough for stills. The one nearest 720 px tall, or null.
 */
export function dashH264(manifest: string | null): string | null {
  if (!manifest) return null;
  let best: { url: string; score: number } | null = null;
  for (const m of manifest.matchAll(/<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/g)) {
    const attrs = m[1] ?? '';
    const codecs = /\bcodecs="([^"]+)"/.exec(attrs)?.[1] ?? '';
    const mime = /\bmimeType="([^"]+)"/.exec(attrs)?.[1] ?? '';
    if (!/^avc1/i.test(codecs) || (mime && !mime.startsWith('video/'))) continue;
    const base = /<BaseURL>([^<]+)<\/BaseURL>/.exec(m[2] ?? '')?.[1];
    if (!base) continue;
    const h = Number(/\bheight="(\d+)"/.exec(attrs)?.[1] ?? 0) || Number(/\bFBQualityLabel="(\d+)p"/.exec(attrs)?.[1] ?? 0);
    const score = Math.abs((h || 720) - 720);
    if (!best || score < best.score) best = { url: decodeHtml(base.trim()), score };
  }
  return best?.url ?? null;
}

const isVideoMedia = (c: Obj) => c.media_type === 2 || c.is_video === true || list(c.video_versions).length > 0 || !!str(c.video_url) || !!str(c.video_dash_manifest);

function itemOf(c: Obj): PostItem {
  const video = isVideoMedia(c);
  const size = obj(c.dimensions);
  const addresses = video ? videoAddresses(c) : [];
  return {
    kind: video ? 'video' : 'photo',
    image: bestImage(c),
    video: addresses[0] ?? null,
    ...(addresses.length > 1 ? { videos: addresses } : {}),
    d: num(c.video_duration),
    w: num(c.original_width) ?? num(size?.width),
    h: num(c.original_height) ?? num(size?.height),
  };
}

/** A carousel's children, in order, in either shape Instagram sends: its app's ("carousel_media") or its web's. */
function childrenOf(m: Obj): Obj[] | null {
  const app = list(m.carousel_media).map(obj).filter((x): x is Obj => !!x);
  if (app.length) return app;
  const web = list(obj(m.edge_sidecar_to_children)?.edges)
    .map((e) => obj(obj(e)?.node))
    .filter((x): x is Obj => !!x);
  return web.length ? web : null;
}

function ownerOf(m: Obj): PostOwner | null {
  const u = obj(m.user) ?? obj(m.owner);
  if (!u) return null;
  const avatar = str(obj(u.hd_profile_pic_url_info)?.url) ?? str(u.profile_pic_url_hd) ?? str(u.profile_pic_url);
  const handle = str(u.username);
  return handle || avatar ? { handle, avatar } : null;
}

function captionOf(m: Obj): string | null {
  return str(obj(m.caption)?.text) ?? str(obj(obj(list(obj(m.edge_media_to_caption)?.edges)[0])?.node)?.text);
}

const isMedia = (o: Obj) =>
  (str(o.code) !== null || str(o.shortcode) !== null) &&
  ('carousel_media' in o || 'edge_sidecar_to_children' in o || 'video_versions' in o || 'image_versions2' in o || 'display_url' in o || 'video_url' in o);

/** How much a media object tells: a carousel's children beat a lone picture, which beats a bare mention. */
const richness = (m: Obj) => (childrenOf(m) ? 4 : 0) + (bestImage(m) ? 2 : 0) + (ownerOf(m)?.avatar ? 1 : 0);

/**
 * The post `code` (null: whichever post the data is about) in data a page holds or fetched. Null when
 * none of it is about that post.
 */
export function postFromJson(roots: unknown[], code: string | null): PostData | null {
  let best: Obj | null = null;
  let owner: PostOwner | null = null;
  for (const root of roots) {
    for (const o of objects(root)) {
      if (!isMedia(o)) continue;
      if (code && o.code !== code && o.shortcode !== code) continue;
      if (!best || richness(o) > richness(best)) best = o;
      const found = ownerOf(o);
      if (found?.avatar && !owner?.avatar) owner = found;
    }
  }
  if (!best) return null;
  const children = childrenOf(best);
  const single = children ? null : itemOf(best);
  return {
    items: children ? children.map(itemOf) : single?.kind === 'photo' ? [single] : null,
    video: single?.kind === 'video' ? (single.video ?? null) : null,
    owner: ownerOf(best) ?? owner,
    caption: captionOf(best),
  };
}

/** The same from texts the page fetched or holds (see POST_READER in lib/stream). */
export const postFromTexts = (texts: string[], code: string | null): PostData | null => postFromJson(texts.flatMap(parseJsonText), code);

/** Instagram's public embed page for a post: the page other sites show a post in, readable without signing in. */
export const instagramEmbedUrl = (code: string) => `https://www.instagram.com/p/${code}/embed/captioned/`;

/** A post's data from its public embed page, with the coach's picture from its header when the data lacks it. */
export function instagramEmbedData(html: string, code: string | null): PostData | null {
  const data = postFromJson(jsonInHtml(html), code);
  const header = /class=["'][^"']*\bAvatar\b[^"']*["'][^>]*>[\s\S]{0,600}?<img\b[^>]*\bsrc=["']([^"']+)["']/i.exec(html)?.[1];
  const avatar = header ? decodeHtml(header) : null;
  if (!data) return avatar ? { items: null, video: null, owner: { handle: null, avatar }, caption: null } : null;
  if (!data.owner?.avatar && avatar) return { ...data, owner: { handle: data.owner?.handle ?? null, avatar } };
  return data;
}

/**
 * What a Facebook video's or reel's page says about it, read as Safari on an iPhone gets it. A share
 * link's page is a small one: its preview tags (the video's address, its cover, the post's address)
 * and its title, which holds the whole caption and the coach's name ("caption | Name | Facebook").
 * The post's own page adds the coach's picture and handle, and the video's address in its data.
 */
export type FacebookPost = {
  /** The post's own address (og:url), not the share link. */
  url: string | null;
  caption: string | null;
  /** The coach's name as Facebook shows it ("Vadim Firsov - Kettlebell Workouts"). */
  name: string | null;
  /** Their profile's address name (facebook.com/kbmhvadimf), when the page names one. */
  handle: string | null;
  avatar: string | null;
  /** A plain MP4 our player can stream, the best the page names. */
  video: string | null;
  cover: string | null;
  /** Seconds. */
  duration: number | null;
};

/** A string value in a page's script, written as JSON ("key":"…") or as a script object (key:"…"), unescaped. */
function scriptString(html: string, key: string, from = 0): string | null {
  const re = new RegExp(`["']?\\b${key}["']?\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'g');
  re.lastIndex = from;
  const m = re.exec(html);
  if (!m?.[1]) return null;
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return m[1].replace(/\\\//g, '/');
  }
}

/** Facebook's own name for any profile it doesn't let a handle stand for. */
const NOT_HANDLE = /^(?:profile\.php|watch|reel|reels|share|videos|groups|story\.php|permalink\.php|people|pages|login|plugins|[0-9]+)$/i;

/** The profile name in a Facebook address (facebook.com/kbmhvadimf/videos/…), or null. */
export function facebookHandle(address: string | null | undefined): string | null {
  const h = address ? /facebook\.com\/([A-Za-z0-9.]{2,50})\/(?:videos|reels?|posts)\b/i.exec(address)?.[1] : undefined;
  return h && !NOT_HANDLE.test(h) ? h : null;
}

/** The caption and the coach's name in a Facebook page's title ("caption | Name | Facebook"). */
export function facebookTitle(title: string | null | undefined): { caption: string | null; name: string | null } {
  const t = title?.replace(/\s*\|\s*Facebook\s*$/i, '').trim() ?? '';
  if (!t || /^(?:Facebook|Log in|Log into Facebook)$/i.test(t)) return { caption: null, name: null };
  const cut = t.lastIndexOf(' | ');
  if (cut < 0) return { caption: t, name: null };
  return { caption: t.slice(0, cut).trim() || null, name: t.slice(cut + 3).trim() || null };
}

export function facebookPageData(html: string, address?: string | null): FacebookPost | null {
  const meta = (name: string) => {
    const tag = new RegExp(`<meta[^>]+(?:property|name)=["']${name.replace(/[.:]/g, '\\$&')}["'][^>]*>`, 'i').exec(html)?.[0];
    const raw = tag ? (/content="([^"]*)"/i.exec(tag)?.[1] ?? null) : null;
    return raw ? decodeHtml(raw).trim() || null : null;
  };
  const rawTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const fromTitle = facebookTitle(rawTitle ? decodeHtml(rawTitle) : null);
  const url = meta('og:url') ?? (/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i.exec(html)?.[1] ?? null);
  // The coach's name and picture sit together in the page's data, just before the owner's id.
  const owner = html.search(/["']?\bowner_id["']?\s*:/);
  const near = owner > 0 ? Math.max(0, owner - 3000) : 0;
  const before = (key: string) => {
    if (owner < 0) return null;
    let found: string | null = null;
    const re = new RegExp(`["']?\\b${key}["']?\\s*:\\s*"`, 'g');
    re.lastIndex = near;
    for (let m = re.exec(html); m && m.index < owner; m = re.exec(html)) found = scriptString(html, key, m.index);
    return found;
  };
  const labelled = /aria-label="Profile picture of ([^"]+)"/i.exec(html)?.[1];
  const name = before('username') ?? (labelled ? decodeHtml(labelled).trim() : null) ?? fromTitle.name;
  // A desktop page names the owner with their picture instead: "owner":{…"name":"…",…"profile_picture":{"uri":"…"}}.
  const desk = /"owner":\{"__typename":"\w+","name":"/.exec(html);
  const deskPicture = desk ? html.indexOf('"profile_picture":{"uri":"', desk.index) : -1;
  const avatar = before('profile_pic_url') ?? scriptString(html, 'profile_pic_url') ?? (deskPicture > 0 && deskPicture - desk!.index < 3000 ? scriptString(html, 'uri', deskPicture) : null);
  const handle = [scriptString(html, 'vanity'), scriptString(html, 'profile_token')].find((h): h is string => !!h && /^[A-Za-z0-9.]{2,50}$/.test(h) && !NOT_HANDLE.test(h)) ?? facebookHandle(address) ?? facebookHandle(url);
  const video =
    ['playable_url_quality_hd', 'browser_native_hd_url', 'playable_url', 'browser_native_sd_url'].map((k) => scriptString(html, k)).find((v): v is string => !!v && /^https:\/\//.test(v)) ??
    meta('og:video:secure_url') ??
    meta('og:video:url') ??
    meta('og:video');
  const ms = Number(/["']?\bvideo_duration["']?\s*:\s*(\d+)/.exec(html)?.[1] ?? NaN);
  // The preview text stops after about 200 characters; the title holds the whole caption.
  const caption = [meta('og:description'), fromTitle.caption].filter((c): c is string => !!c).sort((a, b) => b.length - a.length)[0] ?? null;
  const post: FacebookPost = { url, caption, name, handle, avatar, video, cover: meta('og:image'), duration: Number.isFinite(ms) && ms > 0 ? Math.round(ms) / 1000 : null };
  return Object.entries(post).some(([k, v]) => k !== 'url' && v != null) ? post : null;
}

/** Two reads of a Facebook post put together: the first's values, any gaps filled from the second. */
export function moreFacebook(a: FacebookPost | null, b: FacebookPost | null): FacebookPost | null {
  if (!a || !b) return a ?? b;
  const out = { ...a };
  for (const k of Object.keys(b) as (keyof FacebookPost)[]) if (out[k] == null) (out as Record<string, unknown>)[k] = b[k];
  return out;
}

/** A profile picture the page shows, with what it says it is ("maya.moves's profile picture"). */
export type ShownAvatar = { url: string; alt: string };

/**
 * The coach's picture among those a page shows: the one naming their handle. With no handle to go by,
 * the first (the post's header comes before any comment).
 */
export function pickAvatar(shown: ShownAvatar[], handle: string | null | undefined): string | null {
  const h = handle?.replace(/^@/, '').toLowerCase();
  if (!h) return shown[0]?.url ?? null;
  return shown.find((a) => a.alt.toLowerCase().includes(h))?.url ?? null;
}

/** What TikTok's own page says about a post or a profile. */
export type TikTokPage = {
  /** TikTok's answer code in the page (0 = found). */
  status: number | null;
  caption: string | null;
  handle: string | null;
  name: string | null;
  avatar: string | null;
  /** A photo post's pictures, in order; null for a video. */
  photos: string[] | null;
  cover: string | null;
  duration: number | null;
};

/** The first address of a TikTok picture's list, a JPEG one when there is one (the server reads JPEG). */
function tiktokImage(v: unknown): string | null {
  const urls = list(obj(v)?.urlList).map(str).filter((u): u is string => !!u);
  return urls.find((u) => /\.jpe?g|jpeg/i.test(u)) ?? urls[0] ?? null;
}

/**
 * TikTok's data about a post or a profile, as its page writes it for its scripts: caption, coach,
 * profile picture, and a photo post's pictures. Null when none of it is there.
 */
export function tiktokFromJson(roots: unknown[]): TikTokPage | null {
  let status: number | null = null;
  let item: Obj | null = null;
  let user: Obj | null = null;
  for (const root of roots) {
    const scope = obj(obj(root)?.__DEFAULT_SCOPE__);
    const detail = obj(scope?.['webapp.video-detail']);
    status ??= num(detail?.statusCode);
    item ??= obj(obj(detail?.itemInfo)?.itemStruct);
    user ??= obj(obj(obj(scope?.['webapp.user-detail'])?.userInfo)?.user);
    // The older form: posts by id, people by handle.
    const posts = obj(obj(root)?.ItemModule);
    if (!item && posts) item = obj(Object.values(posts)[0]);
    const people = obj(obj(obj(root)?.UserModule)?.users);
    const author = item ? str(item.author) : null;
    if (!user && people) user = obj(author ? people[author] : Object.values(people)[0]);
  }
  // Wherever else the data keeps it: the first post-like object.
  if (!item) {
    for (const root of roots) {
      for (const o of objects(root)) {
        if ('imagePost' in o || ('desc' in o && 'author' in o)) {
          item = o;
          break;
        }
      }
      if (item) break;
    }
  }
  const author = obj(item?.author) ?? user;
  const photos = list(obj(item?.imagePost)?.images)
    .map((p) => tiktokImage(obj(p)?.imageURL))
    .filter((u): u is string => !!u);
  const video = obj(item?.video);
  const page: TikTokPage = {
    status,
    caption: str(item?.desc),
    handle: str(author?.uniqueId) ?? (item ? str(item.author) : null),
    name: str(author?.nickname),
    avatar: str(author?.avatarLarger) ?? str(author?.avatarMedium) ?? str(author?.avatarThumb),
    photos: photos.length ? photos : null,
    cover: str(video?.cover) ?? str(video?.originCover) ?? tiktokImage(obj(obj(item?.imagePost)?.cover)?.imageURL),
    duration: num(video?.duration) || null,
  };
  return page.caption || page.avatar || page.photos || page.cover || page.handle || status !== null ? page : null;
}

/** The same from texts a TikTok page holds (see POST_READER in lib/stream). */
export const tiktokFromTexts = (texts: string[]): TikTokPage | null => tiktokFromJson(texts.flatMap(parseJsonText));

/** The data a TikTok page writes for its own scripts, in either of the two forms TikTok has used. */
function tiktokRoots(html: string): unknown[] {
  const tag = (id: string) => new RegExp(`<script\\b[^>]*id=["']${id}["'][^>]*>([\\s\\S]*?)</script>`, 'i').exec(html)?.[1];
  return ['__UNIVERSAL_DATA_FOR_REHYDRATION__', 'SIGI_STATE'].map(tag).flatMap((t) => (t ? parseJsonText(t) : []));
}

/**
 * The addresses TikTok's page gives its own web player for the post's video, made for the visitor the
 * page was made for: the main one first, then each quality's, then the download one. TikTok's video
 * server only answers them with that visitor's cookie (tt_chain_token): Dev save workout tries them in
 * our own player with it (see readTikTokVideo in lib/post-info).
 */
export function tiktokPlayAddresses(html: string): string[] {
  const roots = tiktokRoots(html);
  const out: string[] = [];
  const add = (v: unknown) => {
    // The address itself, or a list of them (the older form).
    const o = obj(v);
    const urls = o ? list(o.UrlList ?? o.urlList ?? o.url_list) : [v];
    for (const u of urls) {
      const s = str(u);
      if (s && /^https?:\/\//i.test(s) && !out.includes(s)) out.push(s);
    }
  };
  for (const o of tiktokVideos(roots)) {
    if (!('playAddr' in o)) continue;
    add(o.playAddr);
    for (const b of list(o.bitrateInfo)) add(obj(b)?.PlayAddr);
    add(o.downloadAddr);
    if (out.length) return out;
  }
  return out;
}

/** The post's own video where TikTok's page keeps it, then every object in the data (the first video found is the post's). */
function* tiktokVideos(roots: unknown[]): Generator<Obj> {
  for (const root of roots) {
    const detail = obj(obj(obj(root)?.__DEFAULT_SCOPE__)?.['webapp.video-detail']);
    const video = obj(obj(obj(detail?.itemInfo)?.itemStruct)?.video);
    if (video) yield video;
  }
  for (const root of roots) yield* objects(root);
}

/** The names of the cookies a page set ("ttwid, tt_chain_token"), from its folded Set-Cookie header. */
export function cookieNames(setCookie: string): string[] {
  const attributes = new Set(['path', 'domain', 'expires', 'max-age', 'samesite', 'secure', 'httponly', 'partitioned', 'priority']);
  return setCookie
    .split(/,(?=\s*[\w.-]+=)/)
    .map((c) => c.split(';')[0]?.split('=')[0]?.trim() ?? '')
    .filter((n) => n && !attributes.has(n.toLowerCase()));
}

/** The visitor cookie TikTok's video server asks for (tt_chain_token), as a Cookie header's value, or null. */
export function tiktokVisitorCookie(setCookie: string): string | null {
  const value = /(?:^|[\s,;])tt_chain_token=([^;,\s]+)/.exec(setCookie)?.[1];
  return value ? `tt_chain_token=${value}` : null;
}

/** TikTok's data from its page's HTML (the post's own page, or a profile's), as the phone fetched it. */
export function tiktokPageData(html: string): TikTokPage | null {
  const data = tiktokFromJson(tiktokRoots(html));
  if (data) return data;
  // No data written for scripts: at least a profile picture named anywhere in the page.
  const loose = /"avatarLarger"\s*:\s*"([^"]+)"/.exec(html)?.[1];
  if (!loose) return null;
  try {
    const avatar = JSON.parse(`"${loose}"`) as string;
    return { status: null, caption: null, handle: null, name: null, avatar, photos: null, cover: null, duration: null };
  } catch {
    return null;
  }
}

/** What a YouTube video's page says about it, as a link preview reads it. */
export type YouTubePage = {
  title: string | null;
  description: string | null;
  /** The channel's name, and its handle without the @. */
  author: string | null;
  handle: string | null;
  avatar: string | null;
  cover: string | null;
  duration: number | null;
  /** YouTube's preview pictures along the video (the ones its scrub bar shows), for stills at once. */
  storyboard: Storyboard | null;
};

/**
 * One size of YouTube's preview pictures: `count` frames, each `width`×`height`, laid out `cols`×`rows` to
 * a sheet; sheet n is `url` with `$M` replaced by n. `every` is the seconds between frames (0: unknown).
 */
export type Storyboard = { url: string; width: number; height: number; count: number; cols: number; rows: number; every: number };

/**
 * The biggest pictures of YouTube's storyboard spec ("base|w#h#count#cols#rows#ms#name#sigh|…", the levels
 * smallest first; level i's address has $L = i, $N = its name, and its signature after).
 */
export function youtubeStoryboard(spec: string | null): Storyboard | null {
  const parts = (spec ?? '').split('|');
  const base = parts.shift();
  if (!base || !/^https?:\/\//.test(base) || !base.includes('$')) return null;
  let best: Storyboard | null = null;
  parts.forEach((level, i) => {
    const a = level.split('#');
    const [width, height, count, cols, rows, ms] = a.slice(0, 6).map(Number) as [number, number, number, number, number, number];
    const name = a[6];
    const sigh = a[7];
    if (!(width > 0 && height > 0 && count > 0 && cols > 0 && rows > 0) || !name) return;
    // The smallest level is one sheet of tiny pictures named "default": no use as stills.
    if (!name.includes('$M')) return;
    const url = `${base.replace('$L', String(i)).replace('$N', name)}${sigh ? `${base.includes('?') ? '&' : '?'}sigh=${sigh}` : ''}`;
    if (!best || width * height > best.width * best.height) best = { url, width, height, count, cols, rows, every: ms > 0 ? ms / 1000 : 0 };
  });
  return best;
}

/** Where each storyboard frame is: its sheet's address, its box in that sheet, and its time in the video. */
export function storyboardFrames(sb: Storyboard, duration: number | null): { sheet: string; x: number; y: number; t: number }[] {
  const per = sb.cols * sb.rows;
  const every = sb.every > 0 ? sb.every : duration && duration > 0 ? duration / sb.count : 0;
  if (!every) return [];
  const out: { sheet: string; x: number; y: number; t: number }[] = [];
  for (let k = 0; k < sb.count; k++) {
    const t = Math.round(k * every * 10) / 10;
    if (duration && t >= duration) break;
    const n = Math.floor(k / per);
    const i = k % per;
    out.push({ sheet: sb.url.replace('$M', String(n)), x: (i % sb.cols) * sb.width, y: Math.floor(i / sb.cols) * sb.height, t });
  }
  return out;
}

/** A JavaScript string's text: '\x7b\x22title\x22…' → '{"title"…'. */
const jsText = (s: string) =>
  s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[\s\S])/g, (_, e: string) =>
    e.length > 1 ? String.fromCharCode(parseInt(e.slice(1), 16)) : e === 'n' ? '\n' : e === 'r' ? '\r' : e === 't' ? '\t' : e,
  );

/**
 * The JSON a YouTube page assigns to a name (`var ytInitialPlayerResponse = {…};`), or null. YouTube's
 * mobile site assigns some of it as a string with every character escaped (`var ytInitialData = '\x7b…';`).
 */
function assignedJson(html: string, name: string): unknown {
  const m = new RegExp(`${name}["']?\\]?\\s*=\\s*\\{`).exec(html);
  if (m) return jsonAt(html, m.index + m[0].length - 1);
  const s = new RegExp(`${name}["']?\\]?\\s*=\\s*'((?:[^'\\\\]|\\\\[\\s\\S])*)'`).exec(html);
  if (!s?.[1]) return null;
  try {
    return JSON.parse(jsText(s[1]));
  } catch {
    return null;
  }
}

/** The widest picture of a YouTube list ({thumbnails: […]}, or a view model's {sources: […]}). */
function widestPicture(v: unknown): string | null {
  let best: string | null = null;
  let width = -1;
  const o = obj(v);
  for (const t of [...list(o?.thumbnails), ...list(o?.sources)]) {
    const p = obj(t);
    const url = str(p?.url);
    const w = num(p?.width) ?? 0;
    if (url && w > width) {
      best = url;
      width = w;
    }
  }
  return best?.startsWith('//') ? `https:${best}` : best;
}

/** A channel picture asked for at 320 px (YouTube sizes them in the address: "=s48-c-k…"). */
const biggerAvatar = (url: string) => url.replace(/=s\d+(?=-|$)/, '=s320');

/** YouTube's data from a video's page (a watch page or a Short), as the phone fetched it. */
export function youtubePageData(html: string): YouTubePage | null {
  const player = obj(assignedJson(html, 'ytInitialPlayerResponse'));
  const details = obj(player?.videoDetails);
  const micro = obj(obj(player?.microformat)?.playerMicroformatRenderer);
  // The channel's picture: beside the video on a watch page, over it on a Short. Only from the parts
  // that name the video's own channel: the page also shows other channels' pictures beside their videos.
  let avatar: string | null = null;
  for (const o of objects(assignedJson(html, 'ytInitialData'))) {
    const bar = obj(obj(obj(o.reelChannelBarViewModel)?.decoratedAvatarViewModel)?.avatar);
    avatar =
      widestPicture(obj(o.videoOwnerRenderer)?.thumbnail) ??
      widestPicture(obj(o.reelPlayerHeaderRenderer)?.channelThumbnail) ??
      widestPicture(obj(obj(bar?.avatarViewModel)?.image)) ??
      null;
    if (avatar) break;
  }
  const og = (p: string) => {
    const m = new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html);
    return m?.[1] ? decodeHtml(m[1]) : null;
  };
  const profile = str(micro?.ownerProfileUrl) ?? /"canonicalBaseUrl"\s*:\s*"(\/@[^"]+)"/.exec(html)?.[1] ?? '';
  const seconds = Number(str(details?.lengthSeconds) ?? str(micro?.lengthSeconds) ?? NaN);
  const page: YouTubePage = {
    title: str(details?.title) ?? str(obj(micro?.title)?.simpleText) ?? og('og:title'),
    description: str(details?.shortDescription) ?? str(obj(micro?.description)?.simpleText) ?? og('og:description'),
    author: str(details?.author) ?? str(micro?.ownerChannelName),
    handle: /\/@([\w.-]+)/.exec(profile)?.[1] ?? null,
    avatar: avatar ? biggerAvatar(avatar) : null,
    cover: widestPicture(details?.thumbnail) ?? widestPicture(micro?.thumbnail) ?? og('og:image'),
    duration: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
    storyboard: youtubeStoryboard(str(obj(obj(player?.storyboards)?.playerStoryboardSpecRenderer)?.spec)),
  };
  return page.title || page.description || page.author || page.avatar ? page : null;
}

/** The same from YouTube's public embed info (oEmbed): the title, channel and cover only. */
export function youtubeOEmbedData(json: unknown): YouTubePage | null {
  const o = obj(json);
  if (!o) return null;
  const page: YouTubePage = {
    title: str(o.title),
    description: null,
    author: str(o.author_name),
    handle: /\/@([\w.-]+)/.exec(str(o.author_url) ?? '')?.[1] ?? null,
    avatar: null,
    cover: str(o.thumbnail_url),
    duration: null,
    storyboard: null,
  };
  return page.title || page.author ? page : null;
}

/** Two readings of the same video, the first one's answers first. */
export function moreYouTube(a: YouTubePage | null, b: YouTubePage | null): YouTubePage | null {
  if (!a || !b) return a ?? b;
  const out = { ...a };
  for (const k of Object.keys(out) as (keyof YouTubePage)[]) if (out[k] == null) (out as Record<string, unknown>)[k] = b[k];
  return out;
}
