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

const isVideoMedia = (c: Obj) => c.media_type === 2 || c.is_video === true || list(c.video_versions).length > 0 || !!str(c.video_url);

function itemOf(c: Obj): PostItem {
  const video = isVideoMedia(c);
  const size = obj(c.dimensions);
  return {
    kind: video ? 'video' : 'photo',
    image: bestImage(c),
    video: video ? (str(obj(list(c.video_versions)[0])?.url) ?? str(c.video_url)) : null,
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

/** TikTok's data from its page's HTML (the post's own page, or a profile's), as the phone fetched it. */
export function tiktokPageData(html: string): TikTokPage | null {
  const tag = (id: string) => new RegExp(`<script\\b[^>]*id=["']${id}["'][^>]*>([\\s\\S]*?)</script>`, 'i').exec(html)?.[1];
  const roots = ['__UNIVERSAL_DATA_FOR_REHYDRATION__', 'SIGI_STATE'].map(tag).flatMap((t) => (t ? parseJsonText(t) : []));
  const data = tiktokFromJson(roots);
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
