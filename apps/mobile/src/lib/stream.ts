import type { Exercise, Source, Workout } from './types';

/**
 * Streaming a post from its own web page instead of a copy on our server.
 *
 * One in-app web page per post, with a small script that hands its video to our player:
 * - Instagram, Facebook and other sites: the post's page loads as the page itself and GENERIC_DRIVER
 *   finds its <video> element (Android can't add scripts to frames inside a page, so never wrap it).
 *   When that video plays from a plain address, our own native player can stream the same address.
 * - YouTube and TikTok: our own page holds their official player and drives it with their documented
 *   commands, because their rules require that.
 * Every driver answers the same commands and sends the same messages, so the app sees one player.
 */

export type StreamClip = { start: number; end: number };

/** Which Instagram page plays a post: the post's own page, or its public embed. */
export type InstagramPage = 'post' | 'embed';

/**
 * How a TikTok plays in the Streaming test: our own player with TikTok's visitor cookie, as workouts play
 * it ('cookie', the default: TikTok's player only if TikTok refuses), TikTok's official player inside our
 * page ('player'), that player opened on its own with our script on its video ('direct'), or the video's
 * own TikTok page (the Instagram route, 'page').
 */
export type TikTokMode = 'player' | 'direct' | 'page' | 'cookie';

export type StreamSource =
  /** `id` is null for a share link (instagram.com/share/…) we couldn't read: its page redirects to the post. */
  | { platform: 'instagram'; driver: 'generic'; id: string | null; url: string }
  /** `bare`: without TikTok's own controls, under a clip player or trimmer of ours. */
  | { platform: 'tiktok'; driver: 'tiktok'; id: string; bare?: boolean }
  | { platform: 'tiktok'; driver: 'generic'; id: string; url: string }
  /** A TikTok photo post: pictures with music, no video for any player (its pictures come from its page's data). */
  | { platform: 'tiktok'; driver: 'photos'; id: string; url: string }
  /** `bare`: without YouTube's own controls, under a clip player or trimmer of ours. */
  | { platform: 'youtube'; driver: 'youtube'; id: string; bare?: boolean }
  | { platform: 'web'; driver: 'generic'; url: string };

export type StreamCommand =
  | { type: 'play' }
  | { type: 'pause' }
  /** Get the video going without a tap (the page's play button), for pages that wait for one. */
  | { type: 'start' }
  | { type: 'seek'; t: number }
  | { type: 'clip'; clip: StreamClip | null; loop: boolean }
  | { type: 'mute'; on: boolean }
  | { type: 'rate'; r: number }
  | { type: 'still' }
  | { type: 'fill'; on: boolean }
  /** Stop trying to start a video: the post has none to start (a photo post or a carousel). */
  | { type: 'hold' };

export type StreamMessage =
  /** `src`: how the page plays it ('url' = a plain address our own player could also stream, 'blob', 'official'). */
  | { type: 'ready'; d: number; src: 'url' | 'blob' | 'none' | 'official'; url?: string | null; w?: number; h?: number }
  /** `r`: the speed it plays at, when the player says (YouTube's). */
  | { type: 'time'; t: number; d: number; paused: boolean; r?: number }
  | { type: 'event'; name: string; t?: number; d?: number }
  | { type: 'still'; t: number; data: string }
  /** The site is asking about cookies and declining the optional ones by itself didn't work: only the person can answer now. */
  | { type: 'consent'; showing: boolean }
  /** Starting it without a tap didn't work: the page has to be shown so the person can tap it. */
  | { type: 'needs-tap' }
  /** Where the page ended up after its redirects (a share link's post, or a login page). */
  | { type: 'page'; url: string }
  /** The page shows a login form instead of the post, wherever it is (a redirect, or in place). */
  | { type: 'login'; url: string }
  /** The page's own title and description (Instagram puts the caption there), and its preview picture. */
  | { type: 'meta'; title: string | null; description: string | null; image?: string | null }
  /** Data about the post the page holds or fetched (see POST_READER), as text: read with lib/post-data. */
  | { type: 'data'; from: string; texts: string[] }
  /** Profile pictures the page shows, with what each says it is ("maya.moves's profile picture"). */
  | { type: 'avatars'; list: { url: string; alt: string }[] }
  /**
   * An address TikTok's player inside our page plays its video from (see tiktokFrameScript), to try in our
   * own player as for a reel. `how` says where it was found; an empty `url` means none turned up.
   */
  | { type: 'frame-video'; url: string; how: string }
  | { type: 'error'; message: string }
  | { type: 'log'; message: string };

/**
 * Origin our own wrapper pages claim: our own domain. YouTube's and TikTok's players check where they are
 * embedded (YouTube refuses to load without a referrer; TikTok's gave error 2001 under "localhost").
 */
export const WRAPPER_ORIGIN = 'https://wodstash.app';

/** How TikTok's official player is set up: muted autoplay, its own controls, no extras. */
const TIKTOK_PARAMS = 'autoplay=1&muted=1&loop=0&controls=1&progress_bar=1&play_button=1&volume_control=1&fullscreen_button=0&timestamp=1&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';
/** The same without its controls, for clips and the trimmer, where our own controls drive it. */
const TIKTOK_BARE_PARAMS = 'autoplay=1&muted=1&loop=0&controls=0&progress_bar=0&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';

/** TikTok's official player on its own, as a browser would open it (not inside a page of ours). */
export function tiktokPlayerUrl(id: string, bare = false): string {
  return `https://www.tiktok.com/player/v1/${id}?${bare ? TIKTOK_BARE_PARAMS : TIKTOK_PARAMS}`;
}

/** The first link in shared text ("Check this out https://…"). */
export function firstLink(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[),.;!?]+$/, '') : null;
}

/** The post's code in any Instagram post, reel or TV address, or null. */
export function instagramCode(link: string): { kind: 'p' | 'reel'; code: string } | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  // A share link (instagram.com/share/reel/BA…, /share/p/BA…) names whoever shared it, not the post: its
  // code only leads to the post through its page (readInstagramShare).
  if (parts[0]?.toLowerCase() === 'share') return null;
  const at = parts.findIndex((p) => ['p', 'reel', 'reels', 'tv'].includes(p));
  const code = at >= 0 ? parts[at + 1] : undefined;
  if (!code || !/^[\w-]+$/.test(code)) return null;
  return { kind: parts[at] === 'p' || parts[at] === 'tv' ? 'p' : 'reel', code };
}

/** The page that plays an Instagram post. Built from the code alone, so share tracking never comes along. */
export function instagramPageUrl(post: { kind: 'p' | 'reel'; code: string }, page: InstagramPage): string {
  return `https://www.instagram.com/${post.kind}/${post.code}/${page === 'embed' ? 'embed/' : ''}`;
}

/** The video id in a TikTok address (…/video/{id}, m.tiktok.com/v/{id}.html, player/v1/{id}, embed/v2/{id}), or null. */
export function tiktokId(address: string): string | null {
  const m = /tiktok\.com\/(?:@[^/?#]*\/video|video|player\/v1|v|embed(?:\/v2)?)\/(\d{8,25})/i.exec(address);
  return m ? (m[1] ?? null) : null;
}

/** The photo post's id in a TikTok address (tiktok.com/@maya.moves/photo/{id}), or null. */
export function tiktokPhotoId(address: string): string | null {
  return /tiktok\.com\/@[^/?#]*\/photo\/(\d{8,25})/i.exec(address)?.[1] ?? null;
}

/** The post in a TikTok address: a video, or a photo post (pictures with music). */
export function tiktokPost(address: string): { kind: 'video' | 'photo'; id: string } | null {
  const photo = tiktokPhotoId(address);
  if (photo) return { kind: 'photo', id: photo };
  const video = tiktokId(address);
  return video ? { kind: 'video', id: video } : null;
}

/** TikTok's short share links (vm.tiktok.com/…, vt.tiktok.com/…, tiktok.com/t/…), which redirect to the video. */
export function isTikTokShort(link: string): boolean {
  return /^https?:\/\/(?:(?:vm|vt)\.tiktok\.com\/[\w-]+|(?:www\.|m\.)?tiktok\.com\/t\/[\w-]+)/i.test(link);
}

/**
 * The post behind a TikTok short link: a video or a photo post. Follows the redirect, or failing that reads
 * the page's own address (then any post's) from the page. `url` is the post's own address without tracking
 * parameters (or the short link, when only the page named it).
 */
export async function resolveTikTokShort(link: string, get: typeof fetch = fetch): Promise<{ kind: 'video' | 'photo'; id: string; url: string } | null> {
  try {
    // As Safari on an iPhone, sending none of the app's cookies: Instagram answers a share link with the post.
    const res = await get(link, { headers: { Accept: 'text/html', 'User-Agent': SHARE_AGENT }, credentials: 'omit' });
    const direct = res.url ? tiktokPost(res.url) : null;
    if (direct) return { ...direct, url: res.url.split(/[?#]/)[0] ?? res.url };
    const html = (await res.text()).replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
    // Other posts' links come later in the page: its own address first.
    const own = metaFromHtml(html, 'og:url') ?? /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)/i.exec(html)?.[1] ?? null;
    const named = own ? tiktokPost(own) : null;
    if (named && own) return { ...named, url: own.split(/[?#]/)[0] ?? own };
    const any = tiktokPost(html);
    return any ? { ...any, url: link } : null;
  } catch {
    return null;
  }
}

/** What TikTok's public embed info says about a video: its caption, a cover image and the author. */
export type TikTokInfo = {
  caption: string | null;
  cover: string | null;
  coverWidth: number | null;
  coverHeight: number | null;
  author: string | null;
};

/** The address of TikTok's public embed info (oEmbed) for a video page. */
export function tiktokInfoUrl(page: string): string {
  return `https://www.tiktok.com/oembed?url=${encodeURIComponent(page)}`;
}

/**
 * The video pages TikTok's embed info might know a video by, best first: the addresses we have for it
 * (tracking parameters dropped), then the bare `@/video/{id}` form that works without the author's name.
 */
export function tiktokInfoPages(id: string, links: (string | null | undefined)[]): string[] {
  const pages = links.filter((l): l is string => !!l).map((l) => l.split(/[?#]/)[0] ?? l);
  return [...new Set([...pages, `https://www.tiktok.com/@/video/${id}`])];
}

/**
 * TikTok's public embed info for a video (developers.tiktok.com/doc/embed-videos): the caption, a cover
 * image and the author, with no player and no cookies. TikTok publishes it for embedding, unlike the
 * video's own address. Tries each page in turn and says how each went.
 */
export async function tiktokInfo(pages: string[], get: typeof fetch = fetch): Promise<{ info: (TikTokInfo & { page: string }) | null; tried: string[] }> {
  const tried: string[] = [];
  for (const page of pages) {
    try {
      const res = await get(tiktokInfoUrl(page), { headers: { Accept: 'application/json' } });
      if (!res.ok) {
        tried.push(`${page}: ${res.status}`);
        continue;
      }
      const body = await res.text();
      let j: Record<string, unknown>;
      try {
        j = JSON.parse(body) as Record<string, unknown>;
      } catch {
        tried.push(`${page}: answered with something other than JSON (${body.slice(0, 120)})`);
        continue;
      }
      const text = (k: string) => (typeof j[k] === 'string' && j[k] ? (j[k] as string) : null);
      const num = (k: string) => (typeof j[k] === 'number' ? (j[k] as number) : null);
      const info: TikTokInfo = {
        caption: text('title'),
        cover: text('thumbnail_url'),
        coverWidth: num('thumbnail_width'),
        coverHeight: num('thumbnail_height'),
        author: text('author_unique_id') ?? text('author_name'),
      };
      if (!info.caption && !info.cover) {
        // What it did answer, by name: the start of its embed code says nothing.
        tried.push(`${page}: answered with no caption or cover (it has ${Object.keys(j).join(', ') || 'nothing'})`);
        continue;
      }
      tried.push(`${page}: found`);
      return { info: { ...info, page }, tried };
    } catch (e) {
      tried.push(`${page}: ${(e as Error).message}`);
    }
  }
  return { info: null, tried };
}

/** Text with its HTML entities decoded ("&#34;" and "&quot;" → "). */
export const decodeEntities = (text: string): string =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** The first of these meta tags a page's HTML has (og:description, description…), its entities decoded. */
export function metaFromHtml(html: string, ...names: string[]): string | null {
  const meta = (name: string) => {
    const tag = new RegExp(`<meta[^>]+(?:property|name)=["']${name.replace(/[.:]/g, '\\$&')}["'][^>]*>`, 'i').exec(html)?.[0];
    return tag ? (/content="([^"]*)"/i.exec(tag)?.[1] ?? /content='([^']*)'/i.exec(tag)?.[1] ?? null) : null;
  };
  let raw: string | null = null;
  for (const name of names) raw ??= meta(name);
  if (!raw) return null;
  return decodeEntities(raw).trim() || null;
}

/** A post's caption from its page's HTML (og:description, else the page description), as a link preview reads it. */
export const captionFromHtml = (html: string): string | null => metaFromHtml(html, 'og:description', 'description');

/** A post's preview picture from its page's HTML (og:image, else twitter:image). */
export const imageFromHtml = (html: string): string | null => metaFromHtml(html, 'og:image', 'twitter:image');

/**
 * The caption itself from Instagram's page description, which wraps it in counts and the handle
 * ("1,204 likes, 31 comments - maya.moves on May 2, 2026: \"…\"."). Anything else comes back as it is.
 */
export function instagramCaption(description: string | null | undefined): string | null {
  if (!description) return null;
  const m = /^[^\n]*?\s-\s[\w.]+\son\s[^:\n]{3,40}:\s*["\u201c]([\s\S]*?)["\u201d]\.?\s*$/.exec(description);
  return (m?.[1] ?? description).trim() || null;
}

/** The coach's handle in Instagram's page description ("1,204 likes, 31 comments - maya.moves on May 2, 2026: …"). */
export function instagramHandle(description: string | null | undefined): string | null {
  return description ? (/comments?\s+-\s+([\w.]+)\s+on\s/i.exec(description)?.[1] ?? null) : null;
}

/** The coach's handle in a TikTok post address (tiktok.com/@maya.moves/video/…, …/photo/…). */
export function tiktokHandle(address: string | null | undefined): string | null {
  const handle = address ? /tiktok\.com\/@([\w.]+)\/(?:video|photo)\//i.exec(address)?.[1] : undefined;
  return handle || null;
}

/**
 * When to take stills for the import from our own player: one a second, so Claude sees each move
 * start and stop, further apart in long videos so there are at most `max` (about $0.0012 each), and
 * never fewer than 4.
 */
export function streamFrameTimes(duration: number, max = 40, every = 1): number[] {
  if (!(duration > 0)) return [];
  let step = every;
  while (duration / step > max) step *= 1.25;
  const n = Math.max(4, Math.min(max, Math.floor(duration / step)));
  return Array.from({ length: n }, (_, i) => Math.round(Math.min(duration - 0.1, ((i + 0.5) * duration) / n) * 10) / 10);
}

/**
 * When to take marks: tiny stills the server finds the video's camera cuts in (they never go to Claude),
 * four a second so a cut lands within an eighth of a second, further apart in long videos so there
 * are at most `max`. All inside the video, so each is the exact frame asked for.
 */
export function streamMarkTimes(duration: number, max = 240, every = 0.25): number[] {
  if (!(duration > 1)) return [];
  const n = Math.min(max, Math.floor(duration / every));
  const step = duration / n;
  return Array.from({ length: n }, (_, i) => Math.round((i + 0.5) * step * 1000) / 1000);
}

/** Which page and driver plays a link. Null when the text holds no link. */
export function streamSource(text: string, instagramPage: InstagramPage = 'post', tiktokMode: TikTokMode = 'player'): StreamSource | null {
  const link = firstLink(text.trim());
  if (!link) return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
    const post = instagramCode(url.toString());
    if (post) return { platform: 'instagram', driver: 'generic', id: post.code, url: instagramPageUrl(post, instagramPage) };
    if (parts[0] === 'share') return { platform: 'instagram', driver: 'generic', id: null, url: url.toString() };
  }

  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const photo = tiktokPhotoId(url.toString());
    if (photo) return { platform: 'tiktok', driver: 'photos', id: photo, url: url.toString().split(/[?#]/)[0] ?? url.toString() };
    const id = tiktokId(url.toString());
    if (id && tiktokMode === 'page') return { platform: 'tiktok', driver: 'generic', id, url: url.toString().split(/[?#]/)[0] ?? url.toString() };
    if (id && tiktokMode === 'direct') return { platform: 'tiktok', driver: 'generic', id, url: tiktokPlayerUrl(id) };
    if (id) return { platform: 'tiktok', driver: 'tiktok', id };
  }

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'music.youtube.com') {
    // The v parameter read by hand: the phone's URL class throws on badly encoded queries.
    const id = host === 'youtu.be' ? parts[0] : (/[?&]v=([\w-]{11})(?:[&#]|$)/.exec(url.toString())?.[1] ?? (['shorts', 'embed', 'live', 'v'].includes(parts[0] ?? '') ? parts[1] : undefined));
    if (id && /^[\w-]{11}$/.test(id)) return { platform: 'youtube', driver: 'youtube', id };
  }

  // Anything else (Facebook, short links, other sites): its own page, driven through its <video>.
  return { platform: 'web', driver: 'generic', url: url.toString() };
}

/** The post in an Instagram address, or in the address a login page was asked to go on to (`next`). */
export function instagramPostIn(address: string): { kind: 'p' | 'reel'; code: string } | null {
  const direct = instagramCode(address);
  if (direct) return direct;
  try {
    const next = new URL(address).searchParams.get('next');
    return next ? instagramCode(new URL(next, 'https://www.instagram.com').toString()) : null;
  } catch {
    return null;
  }
}

/** An address for a log line: its site and path, and where a login page was asked to go on to (`next`). */
export function addressLine(address: string): string {
  try {
    const u = new URL(address);
    const next = u.searchParams.get('next');
    return `${u.host}${u.pathname}${next ? ` (then to ${next.slice(0, 80)})` : ''}`;
  } catch {
    return address.slice(0, 80);
  }
}

/**
 * The post behind an Instagram share link (instagram.com/share/…), which names whoever shared it.
 * Follows the redirect, or failing that reads the post's address from the page. `line` says what
 * Instagram answered, for the Streaming test.
 */
const SHARE_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';

export async function readInstagramShare(link: string, get: typeof fetch = fetch): Promise<{ post: { kind: 'p' | 'reel'; code: string } | null; line: string }> {
  try {
    // As Safari on an iPhone, sending none of the app's cookies: Instagram answers a share link with the post.
    const res = await get(link, { headers: { Accept: 'text/html', 'User-Agent': SHARE_AGENT }, credentials: 'omit' });
    const answer = `${res.status ?? 'no status'}, ended at ${res.url ? addressLine(res.url) : 'an address it didn’t say'}`;
    const direct = res.url ? instagramPostIn(res.url) : null;
    if (direct) return { post: direct, line: answer };
    const html = await res.text();
    const m = html.match(/instagram\.com\\?\/(p|reel|reels|tv)\\?\/([\w-]+)/);
    const post = m ? instagramCode(`https://www.instagram.com/${m[1]}/${m[2]}/`) : null;
    return { post, line: `${answer}, ${Math.round(html.length / 1024)} KB, ${post ? 'its page names the post' : 'nothing in it names the post'}` };
  } catch (e) {
    return { post: null, line: `couldn’t load it: ${(e as Error).message}` };
  }
}

export async function resolveInstagramShare(link: string, get: typeof fetch = fetch): Promise<{ kind: 'p' | 'reel'; code: string } | null> {
  return (await readInstagramShare(link, get)).post;
}

/**
 * When a signed address stops working, or null: Instagram's and Facebook's `oe` (hex seconds), or TikTok's
 * `x-expires` (cover images) and `expire` (videos), in seconds.
 */
export function streamExpiry(address: string): Date | null {
  const tiktok = /[?&](?:x-expires|expire)=(\d{9,11})(?:[&#]|$)/.exec(address);
  if (tiktok?.[1]) return new Date(Number(tiktok[1]) * 1000);
  try {
    const oe = new URL(address).searchParams.get('oe');
    const seconds = oe && /^[0-9a-f]{6,12}$/i.test(oe) ? parseInt(oe, 16) : NaN;
    return Number.isFinite(seconds) ? new Date(seconds * 1000) : null;
  } catch {
    return null;
  }
}

/**
 * Injected into the post's own page (main frame). Finds the page's <video>, keeps it muted and inline,
 * loops the clip, reports the time and takes stills. Pages that only show a poster until tapped (Instagram
 * when signed out: "Watch this reel in the app", with a "Continue on web" link) get a tap on that link or
 * their play button, never on a link that only opens the app. A cookie question gets the privacy-safe
 * answer, "Decline optional cookies" (only the cookies the site needs), so the person never has to see
 * it; nothing else that answers the site is ever pressed. Plain ES5 on purpose: it runs inside other sites.
 */
export const GENERIC_DRIVER = `(function () {
  if (window.__sf) { return true; }
  var send = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };
  var video = null, clip = null, loop = false, muted = true, fill = false, lastSent = 0, started = Date.now(), jumping = false;
  var tries = 0, lastTry = 0, webPresses = 0, askedForTap = false, consent = false, lastLook = 0, metaSent = false;
  var cookies = false, cookieLooks = 0, declines = 0, held = false, login = false;
  var MAX_TRIES = 4;
  // How long a login form may show before it counts as the page asking for a login (see the look below).
  var LOGIN_WAIT_MS = 6000, formSince = 0;
  // The link that lets the web carry on when a site first pushes its app, in the languages we've seen.
  var WEB_ON = /^(continue (on|to|in) (the )?(web|browser)|weiter im (web|browser)|continuar (en|na) (la )?web|continuer sur (le )?web|continua (sul|nel) web|verder (op|in) (het )?web)$/i;
  // Links that only open the app or its store page: pressing them never plays anything here.
  var APP_LINK = /applink\\.instagram\\.com|apps\\.apple\\.com|itunes\\.apple\\.com|play\\.google\\.com|^instagram:|^intent:|^fb:/i;
  // The answer to a cookie question that allows only the cookies the site needs, in the languages we've seen.
  var DECLINE = /^(decline optional cookies|reject optional cookies|only allow essential cookies|allow essential cookies only|use essential cookies only|reject all cookies|reject all|decline all|optionale cookies ablehnen|refuser les cookies optionnels|rechazar cookies opcionales|rifiuta cookie facoltativi|optionele cookies weigeren|recusar cookies opcionais)$/i;
  var kindOf = function (v) { var s = v.currentSrc || v.src || ''; return s.indexOf('blob:') === 0 ? 'blob' : (/^https?:/.test(s) ? 'url' : 'none'); };
  var ready = function () {
    if (!video) { return; }
    var k = kindOf(video);
    send({ type: 'ready', d: video.duration || 0, src: k, url: k === 'url' ? (video.currentSrc || video.src) : null, w: video.videoWidth, h: video.videoHeight });
  };
  var metaTries = 0;
  var metaGet = function (p) {
    var el = document.querySelector('meta[property="' + p + '"]') || document.querySelector('meta[name="' + p + '"]');
    return el ? el.getAttribute('content') : null;
  };
  var meta = function () {
    if (metaSent) { return; }
    var description = metaGet('og:description') || metaGet('description');
    // Sites that build the page as it loads (TikTok) fill these in a moment later.
    if (!description && metaTries++ < 5) { setTimeout(meta, 1000); return; }
    metaSent = true;
    send({ type: 'meta', title: metaGet('og:title') || document.title || null, description: description });
  };
  var styleFill = function () {
    var s = document.getElementById('__sf_fill');
    if (!fill) { if (s) { s.parentNode.removeChild(s); } return; }
    if (!s) { s = document.createElement('style'); s.id = '__sf_fill'; (document.head || document.documentElement).appendChild(s); }
    s.textContent = 'html,body{background:#000!important;overflow:hidden!important}' +
      'video[data-sf]{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;' +
      'object-fit:contain!important;z-index:2147483647!important;background:#000!important}' +
      'video:not([data-sf]){visibility:hidden!important}';
  };
  var attach = function (v) {
    if (video && video !== v) { video.removeAttribute('data-sf'); }
    video = v;
    v.setAttribute('data-sf', '1');
    v.muted = muted;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    ['loadedmetadata', 'playing', 'pause', 'waiting', 'seeked', 'ended', 'error'].forEach(function (name) {
      v.addEventListener(name, function () {
        // A clip jumping back pauses and seeks on purpose: that is not news.
        if (!jumping || name === 'error') { send({ type: 'event', name: name, t: v.currentTime, d: v.duration || 0 }); }
        if (name === 'loadedmetadata') { ready(); }
      });
    });
    send({ type: 'log', message: 'Found the video (' + kindOf(v) + ') after ' + ((Date.now() - started) / 1000).toFixed(1) + ' s' });
    ready();
    meta();
  };
  var still = function () {
    try {
      var w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) { throw new Error('the video has no picture yet, press play first'); }
      var k = Math.min(1, 360 / w), c = document.createElement('canvas');
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      send({ type: 'still', t: video.currentTime, data: c.toDataURL('image/jpeg', 0.7) });
    } catch (e) {
      send({ type: 'error', message: 'Still from the page failed: ' + ((e && (e.name + ': ' + e.message)) || e) });
      if (e && e.name === 'SecurityError' && kindOf(video) === 'url') { probe(video.currentSrc || video.src); }
    }
  };
  // Whether the video's server lets a page read it across sites (then a crossorigin video could give stills).
  var probe = function (src) {
    try {
      fetch(src, { method: 'HEAD', mode: 'cors', credentials: 'omit' })
        .then(function (r) {
          send({ type: 'log', message: r.ok
            ? 'The video server allows reading across sites (' + r.status + '): stills can work with a small change'
            : 'The video server refused a request without the page cookies (' + r.status + '): only the page can play it' });
        })
        .catch(function () { send({ type: 'log', message: 'The video server blocks reading across sites: stills have to come from our own player' }); });
    } catch (e) {}
  };
  var consentShowing = function () {
    var text = (document.body && document.body.innerText) || '';
    return /Allow all cookies|Decline optional cookies|Accept all cookies|Reject all cookies|use of cookies|cookie settings|cookie preferences|manage cookies/i.test(text);
  };
  var describe = function (el) {
    var label = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('role'))) || '';
    return el.tagName.toLowerCase() + (label ? ' "' + label.slice(0, 40) + '"' : '');
  };
  var tap = function (el, x, y) {
    var o = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y };
    var fire = function (Type, name) { try { el.dispatchEvent(new Type(name, o)); } catch (e) {} };
    if (window.PointerEvent) { fire(PointerEvent, 'pointerdown'); }
    fire(MouseEvent, 'mousedown');
    if (window.PointerEvent) { fire(PointerEvent, 'pointerup'); }
    fire(MouseEvent, 'mouseup');
    fire(MouseEvent, 'click');
  };
  var find = function (selector) { try { return document.querySelector(selector); } catch (e) { return null; } };
  var shown = function (el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  var textOf = function (el) { return (el.textContent || '').replace(/\\s+/g, ' ').trim(); };
  // The innermost shown element whose own text matches: a tap there reaches every handler above it.
  var byText = function (re) {
    if (!document.body || !document.createTreeWalker) { return null; }
    var walk = document.createTreeWalker(document.body, 4, null), n;
    while ((n = walk.nextNode())) {
      var t = n.nodeValue, el = n.parentElement;
      if (el && t && t.length < 60 && re.test(t.replace(/\\s+/g, ' ').trim()) && shown(el)) { return el; }
    }
    return null;
  };
  var clickable = function (el) {
    for (var n = el; n && n !== document; n = n.parentNode) {
      var tag = n.tagName ? n.tagName.toUpperCase() : '', role = (n.getAttribute && n.getAttribute('role')) || '';
      if (tag === 'A' || tag === 'BUTTON' || role === 'button' || role === 'link') { return n; }
    }
    return null;
  };
  // A button that answers the site (cookies, terms): only the person may press those.
  var answersSite = function (el) { return /cookie|allow all|accept|decline|reject|agree|consent/i.test(textOf(clickable(el) || el).slice(0, 80)); };
  var leadsToApp = function (el) {
    for (var n = el; n && n !== document; n = n.parentNode) {
      if (n.tagName && n.tagName.toUpperCase() === 'A' && APP_LINK.test(n.getAttribute('href') || '')) { return true; }
    }
    return false;
  };
  // What the person could press, for the log when we can't start it ourselves.
  var buttons = function () {
    var out = [], all = document.querySelectorAll('a, button, [role="button"], [role="link"]');
    for (var i = 0; i < all.length && out.length < 10; i++) {
      var t = textOf(all[i]) || all[i].getAttribute('aria-label') || '';
      if (t && shown(all[i])) { out.push(t.slice(0, 30) + (leadsToApp(all[i]) ? ' (opens the app)' : '')); }
    }
    return out.join(' | ');
  };
  var tryStart = function () {
    tries++;
    lastTry = Date.now();
    var el = webPresses < 2 ? byText(WEB_ON) : null, how = 'the "Continue on web" link';
    if (el) { webPresses++; }
    else { el = find('[aria-label="Play" i], [aria-label^="Play " i]') || find('[aria-label="Play"], [aria-label="play"]'); how = 'its play button'; }
    var x, y, r;
    if (el) {
      r = el.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    } else {
      var best = null, area = 0, imgs = document.getElementsByTagName('img');
      for (var i = 0; i < imgs.length; i++) {
        var b = imgs[i].getBoundingClientRect();
        if (b.width > 80 && b.height > 80 && b.width * b.height > area) { area = b.width * b.height; best = b; }
      }
      x = best ? best.left + best.width / 2 : window.innerWidth / 2;
      y = best ? best.top + best.height / 2 : window.innerHeight / 2;
      el = document.elementFromPoint(x, y);
      how = 'the middle of the poster';
    }
    if (!el) { send({ type: 'log', message: 'Nothing to tap yet (page ' + window.innerWidth + '×' + window.innerHeight + ')' }); return; }
    if (leadsToApp(el)) { send({ type: 'log', message: 'Try ' + tries + ': left ' + how + ' alone, it only opens the app' }); return; }
    if (answersSite(el)) { send({ type: 'log', message: 'Try ' + tries + ': left ' + how + ' alone, it answers the site (' + textOf(clickable(el) || el).slice(0, 30) + ')' }); return; }
    send({ type: 'log', message: 'Starting it without a tap (try ' + tries + '): pressed ' + how + ' (' + describe(el) + ')' });
    tap(el, x, y);
  };
  // Back to the clip's start: pause, jump, and play once the jump has landed. Jumping while it plays
  // lets the sound drift away from the picture.
  var jumpBack = function () {
    var v = video, done = false;
    var land = function () {
      if (done) { return; }
      done = true;
      v.removeEventListener('seeked', land);
      jumping = false;
      v.play();
    };
    jumping = true;
    v.pause();
    v.addEventListener('seeked', land);
    setTimeout(land, 1000);
    v.currentTime = clip.start;
  };
  window.__sf = {
    cmd: function (c) {
      if (c.type === 'fill') { fill = !!c.on; styleFill(); return; }
      if (c.type === 'mute') { muted = !!c.on; if (video) { video.muted = muted; } return; }
      if (c.type === 'clip') { clip = c.clip; loop = !!c.loop; if (video && clip) { video.currentTime = clip.start; } return; }
      if (c.type === 'hold') { held = true; send({ type: 'log', message: 'This post has no video to start: stopped trying' }); return; }
      if (c.type === 'start') { if (video) { video.play(); } else { held = false; tries = 0; webPresses = 0; askedForTap = false; started = Date.now(); tryStart(); } return; }
      if (!video) { send({ type: 'error', message: 'No video on the page yet. Tap the video in the page once.' }); return; }
      if (c.type === 'play') {
        var p = video.play();
        if (p && p.catch) { p.catch(function (e) { send({ type: 'error', message: 'The page refused to play: ' + ((e && e.message) || e) }); }); }
      } else if (c.type === 'pause') { video.pause(); }
      else if (c.type === 'seek') { video.currentTime = Math.max(0, c.t); }
      else if (c.type === 'rate') { video.playbackRate = c.r; }
      else if (c.type === 'still') { still(); }
    }
  };
  setInterval(function () {
    var now = Date.now();
    var v = document.querySelector('video');
    if (v && v !== video) { attach(v); }
    if (!video) {
      if (now - lastLook > 1000) {
        lastLook = now;
        // A login form instead of the post: nothing here can start, so say so once and stop trying.
        // Public Facebook posts keep a login bar and a "sent you a reel" sign-in box over the post while
        // its video loads underneath, so a login form only counts once no video has come for a while.
        var form = !!document.querySelector('input[type="password"]');
        if (!form) { formSince = 0; }
        else if (!formSince) { formSince = now; }
        if (!login && form && now - formSince >= LOGIN_WAIT_MS) {
          login = true;
          send({ type: 'login', url: location.href });
        }
        cookies = !login && consentShowing();
        if (cookies) {
          cookieLooks++;
          // Decline the optional cookies: the answer that needs nobody's consent. The person is only
          // asked when that button can't be found or pressing it three times changed nothing.
          var no = declines < 3 ? byText(DECLINE) : null;
          if (no) {
            declines++;
            var b = clickable(no) || no, r = b.getBoundingClientRect();
            send({ type: 'log', message: 'Answered the cookie question: ' + textOf(b).slice(0, 40) });
            tap(b, r.left + r.width / 2, r.top + r.height / 2);
          } else if (!consent && cookieLooks >= 3) {
            consent = true;
            send({ type: 'consent', showing: true });
          }
        } else {
          cookieLooks = 0;
          if (consent) {
            consent = false;
            send({ type: 'consent', showing: false });
            tries = 0; webPresses = 0; askedForTap = false; started = now;
          }
        }
      }
      // Nothing else is pressed while the site is asking, or once the post turns out to have no video.
      if (cookies || held || login) { return; }
      if (tries < MAX_TRIES && now - started > 2000 && now - lastTry > 2500) { tryStart(); }
      else if (tries >= MAX_TRIES && !askedForTap && now - lastTry > 3000) {
        askedForTap = true;
        send({ type: 'log', message: 'Buttons on the page: ' + (buttons() || 'none found') });
        send({ type: 'needs-tap' });
      }
      return;
    }
    var t = video.currentTime;
    if (clip && loop && !video.paused && !jumping && (t >= clip.end - 0.03 || t < clip.start - 0.5)) { jumpBack(); }
    if (now - lastSent > 200) { lastSent = now; send({ type: 'time', t: t, d: video.duration || 0, paused: video.paused }); }
  }, 50);
  send({ type: 'page', url: location.href });
  send({ type: 'log', message: 'Driver running on ' + location.host + location.pathname + ' (' + window.innerWidth + '×' + window.innerHeight + ')' });
  return true;
})();`;

/**
 * Reads what a post's page knows about the post, alongside the driver: data the page holds or fetched
 * that names the post (Instagram's carousels and coach, TikTok's photo posts and coach), the profile
 * pictures it shows, and its preview tags. It only reads: lib/post-data makes sense of what it sends.
 * Plain ES5 on purpose: it runs inside other sites.
 */
export const POST_READER = `(function () {
  if (window.__sfReader) { return true; }
  window.__sfReader = true;
  var send = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };
  var path = location.pathname;
  var ids = path.match(/\\/(?:p|reel|reels|tv)\\/([\\w-]+)/) || path.match(/\\/(?:video|photo)\\/(\\d+)/);
  var code = ids ? ids[1] : '';
  var KEYS = /carousel_media|edge_sidecar_to_children|profile_pic_url|image_versions2|display_url|avatarLarger|imagePost/;
  // "maya.moves's profile picture", in the languages we've seen.
  var ALT = /profile picture|profile photo|foto del perfil|photo de profil|profilbild|immagine del profilo|foto del profilo|profielfoto|foto do perfil/i;
  var seen = {}, looks = 0, shown = '', metaSent = '';
  var offer = function (text, from) {
    if (typeof text !== 'string' || text.length < 20 || text.length > 4000000) { return; }
    if (code && text.indexOf(code) < 0) { return; }
    if (!KEYS.test(text)) { return; }
    var key = text.length + ':' + text.slice(0, 80) + text.slice(-80);
    if (seen[key]) { return; }
    seen[key] = true;
    send({ type: 'data', from: from, texts: [text] });
  };
  var metaOf = function (p) {
    var el = document.querySelector('meta[property="' + p + '"]') || document.querySelector('meta[name="' + p + '"]');
    return el ? el.getAttribute('content') : null;
  };
  var look = function () {
    looks++;
    try {
      // Answers the page fetched (kept by CAPTURE_HOOK) and data written into the page.
      var got = window.__sfData || [];
      while (got.length) { var d = got.shift(); offer(d.text, d.url || 'an answer the page fetched'); }
      var scripts = document.querySelectorAll('script[type="application/json"]');
      for (var i = 0; i < scripts.length; i++) { offer(scripts[i].textContent, 'the page' + (scripts[i].id ? ' (' + scripts[i].id + ')' : '')); }
      var list = [], imgs = document.querySelectorAll('img[alt]');
      for (var j = 0; j < imgs.length && list.length < 8; j++) {
        var alt = imgs[j].getAttribute('alt') || '', src = imgs[j].currentSrc || imgs[j].src || '';
        if (ALT.test(alt) && /^https?:/.test(src)) { list.push({ url: src, alt: alt.slice(0, 120) }); }
      }
      var k = JSON.stringify(list);
      if (list.length && k !== shown) { shown = k; send({ type: 'avatars', list: list }); }
      var m = { type: 'meta', title: metaOf('og:title') || document.title || null, description: metaOf('og:description') || metaOf('description'), image: metaOf('og:image') };
      var mk = JSON.stringify(m);
      if ((m.description || m.image) && mk !== metaSent) { metaSent = mk; send(m); }
    } catch (e) {}
    if (looks < 25) { setTimeout(look, looks < 10 ? 1000 : 3000); }
  };
  look();
  return true;
})();`;

/**
 * Runs before an Instagram page's own scripts: keeps a copy of the answers it fetches that describe a
 * post (a carousel's pictures and videos, the coach's picture), for POST_READER to send on. The page's
 * requests go through untouched. Plain ES5 on purpose.
 */
export const CAPTURE_HOOK = `(function () {
  if (window.__sfHook) { return; }
  window.__sfHook = true;
  var data = window.__sfData = [], total = 0;
  var WANT = /carousel_media|edge_sidecar_to_children|profile_pic_url/;
  var keep = function (url, text) {
    try {
      if (typeof text !== 'string' || total + text.length > 8000000 || !WANT.test(text)) { return; }
      total += text.length;
      data.push({ url: String(url || '').slice(0, 160), text: text });
    } catch (e) {}
  };
  try {
    var f = window.fetch;
    if (f) {
      window.fetch = function () {
        var p = f.apply(this, arguments);
        try {
          p.then(function (r) {
            try {
              var type = (r.headers && r.headers.get('content-type')) || '';
              if (/json|javascript|text\\/plain|text\\/html/i.test(type)) { r.clone().text().then(function (t) { keep(r.url, t); }, function () {}); }
            } catch (e) {}
          }, function () {});
        } catch (e) {}
        return p;
      };
    }
  } catch (e) {}
  try {
    var X = window.XMLHttpRequest && window.XMLHttpRequest.prototype, xsend = X && X.send;
    if (xsend) {
      X.send = function () {
        var x = this;
        try { x.addEventListener('load', function () { try { if (!x.responseType || x.responseType === 'text') { keep(x.responseURL, x.responseText); } } catch (e) {} }); } catch (e) {}
        return xsend.apply(this, arguments);
      };
    }
  } catch (e) {}
})();
true;`;

/**
 * Our helper inside TikTok's official player when it sits in our page (iOS adds it to every frame of the
 * page; Android can't, so there TikTok's player stays as it is). TikTok's player has no speed of its own,
 * so when our page asks, the helper plays its video faster, for stills; and it tells our page the video's
 * time and speed straight from the video, more often than TikTok's player does. The video still plays only
 * inside TikTok's player. With `read`, it also sends the app the address the video plays from (the
 * Streaming test tries it in our own player; TikTok refuses that without its own session cookie). In our
 * page itself, and in any other site's frame, it stops at once. Plain ES5 on purpose.
 */
export function tiktokFrameScript(read = false): string {
  return `(function () {
  try {
    if (window === window.top || window.__sfFrame) { return; }
    var host = location.hostname;
    if (host !== 'tiktok.com' && host.slice(-11) !== '.tiktok.com') { return; }
  } catch (e) { return; }
  window.__sfFrame = true;
  var read = ${read ? 'true' : 'false'};
  // To our page, which holds this player.
  var up = function (m) { m['x-wodstash'] = true; try { window.parent.postMessage(m, '*'); } catch (e) {} };
  // Straight to the app (only Dev save workout asks for it).
  var handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ReactNativeWebView;
  var toApp = function (m) { try { if (handler) { handler.postMessage(JSON.stringify(m)); } } catch (e) {} };
  // The speed our page asked for (0: TikTok's own), and how often TikTok's player has set it back.
  var wanted = 0, fights = 0, lastSent = 0;
  var pick = function () {
    var list = document.getElementsByTagName('video');
    for (var i = 0; i < list.length; i++) { if (list[i].currentSrc) { return list[i]; } }
    return list[0] || null;
  };
  var report = function (v) {
    lastSent = Date.now();
    up({ type: 'time', t: v.currentTime || 0, d: isFinite(v.duration) ? v.duration : 0, paused: !!v.paused, r: v.playbackRate || 1 });
  };
  var setSpeed = function (v) {
    if (!wanted || Math.abs(v.playbackRate - wanted) < 0.01 || fights >= 30) { return; }
    fights++;
    try { v.defaultPlaybackRate = wanted; v.playbackRate = wanted; } catch (e) {}
  };
  var hook = function (v) {
    if (v.__sf) { return; }
    v.__sf = true;
    v.addEventListener('ratechange', function () { setSpeed(v); report(v); });
    v.addEventListener('play', function () { setSpeed(v); });
    v.addEventListener('seeked', function () { report(v); });
    v.addEventListener('ended', function () { report(v); });
  };
  window.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || m['x-wodstash'] !== true || e.source !== window.parent) { return; }
    if (m.type === 'rate' && m.r > 0) {
      wanted = Math.abs(m.r - 1) < 0.01 ? 0 : m.r;
      fights = 0;
      var v = pick();
      if (!v) { return; }
      hook(v);
      if (wanted) { setSpeed(v); } else { try { v.defaultPlaybackRate = 1; v.playbackRate = 1; } catch (x) {} }
      report(v);
    }
  });
  setInterval(function () {
    var v = pick();
    if (!v) { return; }
    hook(v);
    setSpeed(v);
    if (!v.paused || Date.now() - lastSent > 1000) { report(v); }
  }, 100);
  if (!read) { return; }
  var seen = {}, count = 0, tries = 0;
  var found = function (url, how) {
    if (!url || seen[url] || count >= 6) { return; }
    seen[url] = true;
    count++;
    toApp({ type: 'frame-video', url: String(url), how: how });
  };
  var isVideo = function (u) {
    return u.indexOf('.mp4') > 0 || u.indexOf('mime_type=video') > 0 || u.indexOf('/video/tos/') > 0 || u.indexOf('video_mp4') > 0 || u.indexOf('/aweme/v1/play') > 0;
  };
  var look = function () {
    tries++;
    try {
      var videos = document.getElementsByTagName('video');
      for (var i = 0; i < videos.length; i++) {
        var v = videos[i], src = v.currentSrc || v.src || '';
        if (src) { found(src, src.indexOf('blob:') === 0 ? 'its video plays in pieces' : 'its video element'); }
        var list = v.getElementsByTagName('source');
        for (var k = 0; k < list.length; k++) { if (list[k].src) { found(list[k].src, 'a source of its video'); } }
      }
      var entries = window.performance && performance.getEntriesByType ? performance.getEntriesByType('resource') : [];
      for (var j = 0; j < entries.length; j++) {
        if (isVideo(entries[j].name)) { found(entries[j].name, 'a file the player fetched (' + entries[j].initiatorType + ')'); }
      }
    } catch (e) {}
    if (tries < 40) { setTimeout(look, 500); }
    else if (!count) { toApp({ type: 'frame-video', url: '', how: 'none in 20 s' }); }
  };
  look();
})();
true;`;
}

const PAGE_HEAD = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{position:absolute;left:0;top:0;width:100%;height:100%;border:0}</style></head><body>`;

const SEND = `var send = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };`;

/** Our own page holding YouTube's official IFrame player, driven only through its documented API. */
export function youtubePage(id: string, bare = false): string {
  const vars = bare ? '{ playsinline: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, cc_load_policy: 0, origin: location.origin }' : '{ playsinline: 1, mute: 1, controls: 1, rel: 0, origin: location.origin }';
  return `${PAGE_HEAD}<div id="p"></div><script>
${SEND}
var player = null, clip = null, loop = false, last = 0;
window.onYouTubeIframeAPIReady = function () {
  player = new YT.Player('p', {
    videoId: ${JSON.stringify(id)}, width: '100%', height: '100%',
    playerVars: ${vars},
    events: {
      onReady: function () {
        // A muted video on a phone turns YouTube's captions on by itself: a clip with no sound needs none.
        if (${bare ? 'true' : 'false'}) { try { player.unloadModule('captions'); player.unloadModule('cc'); } catch (e) {} }
        send({ type: 'ready', d: player.getDuration(), src: 'official' });
      },
      onStateChange: function (e) {
        if (${bare ? 'true' : 'false'} && e.data === 1) { try { player.unloadModule('captions'); player.unloadModule('cc'); } catch (err) {} }
        send({ type: 'event', name: 'state ' + e.data, t: player.getCurrentTime(), d: player.getDuration() });
      },
      onError: function (e) { send({ type: 'error', message: 'YouTube error ' + e.data }); }
    }
  });
};
window.__sf = { cmd: function (c) {
  if (!player || !player.playVideo) { send({ type: 'error', message: 'YouTube player not ready yet' }); return; }
  if (c.type === 'play' || c.type === 'start') { player.playVideo(); }
  else if (c.type === 'pause') { player.pauseVideo(); }
  else if (c.type === 'seek') { player.seekTo(c.t, true); }
  else if (c.type === 'clip') { clip = c.clip; loop = !!c.loop; if (clip) { player.seekTo(clip.start, true); } }
  else if (c.type === 'mute') { if (c.on) { player.mute(); } else { player.unMute(); } }
  else if (c.type === 'rate') { player.setPlaybackRate(c.r); }
  else if (c.type === 'still') { send({ type: 'error', message: 'No stills from the official YouTube player' }); }
} };
setInterval(function () {
  if (!player || !player.getCurrentTime) { return; }
  var t = player.getCurrentTime(), state = player.getPlayerState(), playing = state === 1;
  if (clip && loop && playing && (t >= clip.end - 0.05 || t < clip.start - 0.5)) { player.seekTo(clip.start, true); }
  // A clip that runs to the very end: start it again rather than stop on YouTube's end screen.
  if (clip && loop && state === 0) { player.seekTo(clip.start, true); player.playVideo(); }
  var n = Date.now();
  if (n - last > 200) { last = n; send({ type: 'time', t: t, d: player.getDuration(), paused: !playing, r: player.getPlaybackRate ? player.getPlaybackRate() : 1 }); }
}, 50);
</script><script src="https://www.youtube.com/iframe_api"></script></body></html>`;
}

/** Our own page holding TikTok's official v1 embed player, driven through its postMessage commands. */
export function tiktokPage(id: string, bare = false): string {
  return `${PAGE_HEAD}<iframe id="p" src="${tiktokPlayerUrl(id, bare)}" allow="autoplay; encrypted-media; fullscreen"></iframe><script>
${SEND}
var frame = document.getElementById('p'), clip = null, loop = false, t = 0, d = 0, paused = true, last = 0, jumping = false;
// TikTok's player shows its "More videos on TikTok" panel whenever it pauses, so a muted clip loops
// without pausing, and the player is started again if it stops while it should be playing. With its own
// controls showing, a pause may be the person's, so only its end starts it again.
var muted = true, wanted = false, bare = ${bare ? 'true' : 'false'};
var began = Date.now(), ready = false, timed = false, other = 0;
// Our helper inside TikTok's player (iOS, see tiktokFrameScript): the video's own time and speed, more
// often than TikTok's player reports them. While it reports, its clock is the one sent to the app.
var rate = 1, asked = 1, helped = 0, helperAt = 0;
var post = function (type, value) { frame.contentWindow.postMessage({ type: type, value: value, 'x-tiktok-player': true }, '*'); };
var secs = function () { return ((Date.now() - began) / 1000).toFixed(1) + ' s'; };
// A looping clip goes back to its start at its end (or when it has wandered off it), on whichever clock
// reported last: our helper's, ten times a second, catches the end sooner than TikTok's own.
var keepInClip = function () {
  if (!clip || !loop || jumping || !(t >= clip.end - 0.05 || t < clip.start - 0.5)) { return; }
  jumping = true;
  if (muted) {
    post('seekTo', clip.start);
    setTimeout(function () { jumping = false; }, 800);
  } else {
    // With sound, pause, jump, then play: jumping while it plays lets the sound drift.
    post('pause');
    post('seekTo', clip.start);
    setTimeout(function () { post('play'); }, 250);
    setTimeout(function () { jumping = false; }, 1200);
  }
};
frame.addEventListener('load', function () { send({ type: 'log', message: "TikTok's player page loaded after " + secs() }); });
setTimeout(function () { if (!ready) { send({ type: 'error', message: "TikTok's player hasn't said it's ready after 10 s" + (other ? '' : ', and sent no messages at all') }); } }, 10000);
window.addEventListener('message', function (e) {
  var m = e.data;
  if (m && m['x-wodstash'] === true && e.source === frame.contentWindow) {
    if (m.type !== 'time') { return; }
    var n0 = Date.now();
    if (!helped++) { send({ type: 'log', message: 'Our helper inside TikTok’s player reports its video (' + secs() + ')' }); }
    if (Math.abs((m.r || 1) - rate) > 0.01) { rate = m.r || 1; send({ type: 'log', message: 'TikTok’s video plays at ' + rate + '×' }); }
    t = m.t;
    d = m.d || d;
    paused = !!m.paused;
    keepInClip();
    if (n0 - helperAt >= 100) { helperAt = n0; send({ type: 'time', t: t, d: d, paused: paused, r: rate }); }
    return;
  }
  if (typeof m === 'string') { try { m = JSON.parse(m); } catch (x) { m = null; } }
  if (!m || !m['x-tiktok-player']) {
    // Not in the documented shape: log the first few, so a change on TikTok's side shows up.
    if (other++ < 3) { send({ type: 'log', message: 'Other message from ' + (e.origin || 'the page') + ': ' + String(typeof e.data === 'string' ? e.data : JSON.stringify(e.data)).slice(0, 120) }); }
    return;
  }
  other++;
  if (m.type === 'onCurrentTime') {
    if (!timed) { timed = true; send({ type: 'log', message: "TikTok's player is reporting its time (" + secs() + ')' }); }
    // While our helper reports, its clock is the fresher one: TikTok's report only counts without it.
    var n = Date.now();
    if (n - helperAt > 600) {
      t = (m.value && m.value.currentTime) || 0;
      d = (m.value && m.value.duration) || d;
      keepInClip();
    }
    // Our helper's clock, when it has one, is the closer of the two.
    if (n - helperAt > 600 && n - last > 200) { last = n; send({ type: 'time', t: t, d: d, paused: paused, r: rate }); }
    return;
  }
  if (m.type === 'onPlayerReady') { ready = true; send({ type: 'log', message: "TikTok's player is ready after " + secs() }); send({ type: 'ready', d: d, src: 'official' }); }
  if (m.type === 'onPlayerError' || m.type === 'onError') { send({ type: 'error', message: "TikTok's player reported an error: " + JSON.stringify(m.value) }); return; }
  if (m.type === 'onStateChange') {
    paused = m.value !== 1;
    if (jumping) { return; }
    // It ended, or stopped by itself, while it should be playing: back to the clip and on.
    if (wanted && (m.value === 0 || (bare && m.value === 2))) {
      if (clip && loop) { post('seekTo', clip.start); }
      post('play');
    }
  }
  send({ type: 'event', name: m.type + (m.value !== undefined ? ' ' + JSON.stringify(m.value) : ''), t: t, d: d });
});
window.__sf = { cmd: function (c) {
  if (c.type === 'play' || c.type === 'start') { wanted = true; post('play'); }
  else if (c.type === 'pause') { wanted = false; post('pause'); }
  else if (c.type === 'seek') { post('seekTo', c.t); }
  else if (c.type === 'clip') { clip = c.clip; loop = !!c.loop; if (clip) { post('seekTo', clip.start); } }
  else if (c.type === 'mute') { muted = !!c.on; post(c.on ? 'mute' : 'unMute'); }
  else if (c.type === 'still') { send({ type: 'error', message: 'No stills from the official TikTok player' }); }
  else if (c.type === 'rate') {
    // TikTok's player has no speed of its own: our helper inside it sets its video's, where there is one.
    asked = c.r;
    try { frame.contentWindow.postMessage({ 'x-wodstash': true, type: 'rate', r: c.r }, '*'); } catch (x) {}
    setTimeout(function () { if (Math.abs(rate - asked) > 0.01) { send({ type: 'log', message: 'TikTok’s player didn’t change speed: it plays at ' + rate + '×' }); } }, 2000);
  }
} };
</script></body></html>`;
}

/** The command as a line of script for the page (`injectJavaScript` needs a trailing `true`). */
export function commandScript(c: StreamCommand): string {
  return `window.__sf && window.__sf.cmd(${JSON.stringify(c)}); true;`;
}

// Streamed workouts: a saved workout keeps the post's address and each move's clip times, never a video
// address. The screens fill in the video the phone found for the post when they show it (lib/stream-video).

/**
 * Stand-in for a TikTok video where a video address would go: TikTok's own player plays it. Only while
 * this phone hasn't found the video for our own player yet, or if TikTok refused ours (lib/stream-video).
 */
export const TIKTOK_URI = 'tiktok:';
export const tiktokUri = (id: string) => `${TIKTOK_URI}${id}`;
export const tiktokIdOf = (uri: string | null | undefined): string | null => (uri?.startsWith(TIKTOK_URI) ? uri.slice(TIKTOK_URI.length) || null : null);
/** The same for YouTube: its official player plays it. */
export const YOUTUBE_URI = 'youtube:';
export const youtubeUri = (id: string) => `${YOUTUBE_URI}${id}`;

export type OfficialVideo = { platform: 'tiktok' | 'youtube'; id: string };
/** The official player a stand-in plays in (TikTok's or YouTube's), or null for any other video. */
export function officialOf(uri: string | null | undefined): OfficialVideo | null {
  const tiktok = tiktokIdOf(uri);
  if (tiktok) return { platform: 'tiktok', id: tiktok };
  const youtube = uri?.startsWith(YOUTUBE_URI) ? uri.slice(YOUTUBE_URI.length) : '';
  return youtube ? { platform: 'youtube', id: youtube } : null;
}
/** That official player without its own controls, under a clip player or trimmer of ours. */
export const officialSource = (v: OfficialVideo): StreamSource =>
  v.platform === 'tiktok' ? { platform: 'tiktok', driver: 'tiktok', id: v.id, bare: true } : { platform: 'youtube', driver: 'youtube', id: v.id, bare: true };
export const officialName = (v: OfficialVideo) => (v.platform === 'tiktok' ? 'TikTok' : 'YouTube');

/** The video id in a YouTube address (watch?v=, youtu.be/, /shorts/, /embed/, /live/), or null. */
export function youtubeId(link: string | null | undefined): string | null {
  const s = link ? streamSource(link) : null;
  return s?.platform === 'youtube' ? s.id : null;
}

/** A YouTube video's address as a workout keeps it: a Short stays a Short, anything else is a watch page. */
export function youtubePostUrl(id: string, link?: string | null): string {
  return link && /\/shorts\//.test(link) ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
}

/** Whether a streamed source is a carousel with videos: each of them is found and plays on its own. */
export const hasItemVideos = (source: Source | null | undefined): boolean => Boolean(source?.items?.some((i) => i.kind === 'video'));

/**
 * The post a streamed source plays from, or null for a video of ours, a TikTok or YouTube video (their
 * official players need no finding), or a post of pictures only (a photo post, a carousel of photos),
 * which has no video to find.
 */
export function postToFind(source: Source | null | undefined): string | null {
  if (!source?.streamed || !source.url || tiktokId(source.url) || tiktokPhotoId(source.url) || youtubeId(source.url)) return null;
  if (source.items?.length && !hasItemVideos(source)) return null;
  return source.url;
}

/**
 * The video an exercise's clip plays from: its part's video, or for a carousel the one of its videos
 * the clip was cut from (`clip.item`). Null while that video's address isn't known on this phone.
 */
export function clipVideo(ex: Pick<Exercise, 'clip'> | null | undefined, source: Source | null | undefined): string | null {
  const item = ex?.clip?.item;
  if (item != null && source?.items?.length) return source.itemVideos?.[item] ?? null;
  return source?.videoUrl ?? null;
}

/** A carousel's videos this phone can play, by item (slide), for picking which one a move's clip comes from. */
export function slideVideos(source: Source | null | undefined): { item: number; uri: string }[] {
  if (!source?.items?.length || !source.itemVideos) return [];
  return source.items.flatMap((it, i) => (it.kind === 'video' && source.itemVideos?.[i] ? [{ item: i, uri: source.itemVideos[i]! }] : []));
}

/**
 * A streamed source with the video it plays from right now: the address found on this phone (a TikTok's
 * too, which our player opens with TikTok's visitor cookie), else TikTok's or YouTube's stand-in for their
 * own players. A carousel's videos each get theirs (`itemVideos`), and its first video stands for the post.
 */
export function withStreamVideo(
  source: Source | null | undefined,
  addressOf: (post: string) => string | null | undefined,
  itemsOf: (post: string) => (string | null)[] | null | undefined = () => null,
): Source | null | undefined {
  if (!source?.streamed || !source.url || (source.items?.length && !hasItemVideos(source))) return source;
  const id = tiktokId(source.url);
  if (id) return { ...source, videoUrl: addressOf(source.url) ?? tiktokUri(id) };
  const youtube = youtubeId(source.url);
  if (youtube) return { ...source, videoUrl: youtubeUri(youtube) };
  const address = addressOf(source.url);
  const items = hasItemVideos(source) ? itemsOf(source.url) : null;
  if (!address && !items) return source;
  return { ...source, ...(address ? { videoUrl: address } : {}), ...(items ? { itemVideos: items } : {}) };
}

/** Whether a workout plays from the original post instead of a copy of ours. */
export const isStreamed = (w: Pick<Workout, 'source' | 'blocks'>): boolean => Boolean(w.source?.streamed || w.blocks.some((b) => b.source?.streamed));

/** A streamed TikTok video (not a photo post): the phone finds it for our own player with TikTok's visitor cookie. */
export const tiktokVideoPost = (source: Source | null | undefined): string | null =>
  source?.streamed && source.url && tiktokId(source.url) && !source.items?.length ? source.url : null;

/** The site a post's address is on, for its link and its little logo beside the coach; null for anything else. */
export type PostPlatform = 'instagram' | 'tiktok' | 'youtube' | 'facebook';
export function postPlatform(address: string | null | undefined): PostPlatform | null {
  let host = '';
  try {
    host = new URL(address ?? '').hostname.toLowerCase().replace(/^(www|m|mobile|vm|vt)\./, '');
  } catch {
    return null;
  }
  if (host === 'instagram.com' || host === 'instagr.am') return 'instagram';
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
  if (host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) return 'youtube';
  if (host === 'facebook.com' || host === 'fb.watch' || host.endsWith('.facebook.com')) return 'facebook';
  return null;
}

/** A workout without the addresses found on this phone: what gets saved. Videos of ours are kept. */
export function dropStreamAddresses(w: Workout): Workout {
  const strip = (s: Source | null | undefined) => {
    if (!s?.streamed || (s.videoUrl == null && s.itemVideos == null)) return s;
    const { videoUrl: _found, itemVideos: _items, ...rest } = s;
    return rest;
  };
  if (!isStreamed(w)) return w;
  return { ...w, source: strip(w.source), blocks: w.blocks.map((b) => (b.source?.streamed ? { ...b, source: strip(b.source) } : b)) };
}
