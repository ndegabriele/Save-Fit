import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { uid } from './id';
import { keepFile } from './local-files';
import { thinned } from './player-shots';
import { cookieNames, facebookPageData, instagramEmbedData, moreFacebook, type FacebookPost, instagramEmbedUrl, moreYouTube, storyboardFrames, tiktokPageData, tiktokPlayAddresses, tiktokVisitorCookie, youtubeOEmbedData, youtubePageData, type PostData, type Storyboard, type TikTokPage, type YouTubePage } from './post-data';
import { captionFromHtml, imageFromHtml } from './stream';

/**
 * Reading a streamed post's details on the phone, the way a link preview does: its pictures, its
 * coach's profile picture and caption (see lib/post-data for making sense of them). The server never
 * asks the platform for anything of a streamed post.
 */

/** Pages answer the phone as they would Safari on an iPhone: some send an empty page to anything else. */
/**
 * Safari on an iPhone too old to play VP9: Instagram then names videos in H.264, which the phone's own
 * player opens (it serves some carousel videos to today's Safari as VP9 only, which that player can't).
 */
export const OLD_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 12_5_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1';
export const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
/** YouTube sends a phone its mobile site, which holds its data in another form: it gets asked as Safari on a Mac. */
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const PAGE_HEADERS = { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-GB,en;q=0.9' };

/** A page as the phone gets it, with the address it ended at (after any redirects). */
export async function fetchPage(url: string, agent = SAFARI): Promise<{ status: number; html: string; url: string }> {
  const res = await fetch(url, { headers: { ...PAGE_HEADERS, 'User-Agent': agent } });
  return { status: res.status, html: await res.text(), url: res.url || url };
}

/** "312 KB" */
const kb = (html: string) => `${Math.max(1, Math.round(html.length / 1024))} KB`;

/** What TikTok's page told us, with its preview tags (a link preview's caption and picture). */
export type TikTokRead = TikTokPage & { preview: string | null; previewImage: string | null };

const NO_TIKTOK: TikTokPage = { status: null, caption: null, handle: null, name: null, avatar: null, photos: null, cover: null, duration: null };

/** "caption 852 characters, coach picture, 4 photos" */
export function describeTikTok(p: TikTokPage | null): string {
  if (!p) return 'nothing';
  const parts = [
    p.caption ? `caption ${p.caption.length} characters` : 'no caption',
    p.avatar ? 'coach picture' : 'no coach picture',
    p.photos ? `${p.photos.length} photos` : null,
    p.cover ? 'a cover' : null,
    p.handle ? `by @${p.handle}` : null,
  ];
  return parts.filter(Boolean).join(', ');
}

/** What a TikTok page the phone fetched says about its post, as a link preview reads it, with one line on it. */
function tiktokRead(status: number, html: string): { page: TikTokRead | null; line: string } {
  const data = tiktokPageData(html);
  const preview = captionFromHtml(html);
  const previewImage = imageFromHtml(html);
  const page = data || preview || previewImage ? { ...(data ?? NO_TIKTOK), preview, previewImage } : null;
  const code = data?.status != null ? ` (TikTok's answer code ${data.status})` : '';
  return {
    page,
    line: `${status}, ${kb(html)}, ${data ? `page data${code}: ${describeTikTok(data)}` : 'no page data'}${preview ? `, preview caption ${preview.length} characters` : ''}${previewImage ? ', preview picture' : ''}`,
  };
}

/** TikTok's page for a post (or a profile), read on the phone, with one line on what it held. */
export async function readTikTokPage(url: string): Promise<{ page: TikTokRead | null; line: string }> {
  try {
    const { status, html } = await fetchPage(url);
    return tiktokRead(status, html);
  } catch (e) {
    return { page: null, line: `couldn’t load it: ${(e as Error).message}` };
  }
}

/**
 * What TikTok's page gives its own web player: the video's address, and the visitor cookie that goes with
 * it. The same page also says what a link preview shows (`page`, and `pageLine` on it), so it's read once.
 */
export type TikTokVideo = { address: string | null; cookie: string | null; addresses: number; line: string; page: TikTokRead | null; pageLine: string };

/** What TikTok's own web player sends with its requests for the video, so our player sends it too. */
export const tiktokVideoHeaders = (cookie: string): Record<string, string> => ({ 'User-Agent': SAFARI, Cookie: cookie, Referer: 'https://www.tiktok.com/' });

/**
 * TikTok's video for our own player, the way TikTok's own web page plays it (workouts and the Streaming
 * test: Nick chose this route on Dec 5). The phone asks for the video's page as a new visitor (sending no
 * cookies, keeping none) and takes the video's address and the visitor cookie TikTok's video server wants
 * with it. Nothing is downloaded or stored: our player sends that cookie only with its requests for this
 * video, while its address works, and the app forgets both when it closes (lib/stream-video).
 */
export async function readTikTokVideo(url: string): Promise<TikTokVideo> {
  try {
    const res = await fetch(url, { headers: { ...PAGE_HEADERS, 'User-Agent': SAFARI }, credentials: 'omit' });
    const html = await res.text();
    const set = res.headers.get('set-cookie') ?? '';
    const cookie = tiktokVisitorCookie(set);
    const addresses = tiktokPlayAddresses(html);
    const names = cookieNames(set);
    const cookies = cookie ? 'its visitor cookie' : names.length ? `no visitor cookie among its cookies (${names.join(', ')})` : 'no cookies the app can see';
    const read = tiktokRead(res.status, html);
    return {
      address: addresses[0] ?? null,
      cookie,
      addresses: addresses.length,
      line: `${res.status}, ${kb(html)}, ${addresses.length ? `${addresses.length} video ${addresses.length === 1 ? 'address' : 'addresses'}` : 'no video address'}, ${cookies}`,
      page: read.page,
      pageLine: read.line,
    };
  } catch (e) {
    const line = `couldn’t load it: ${(e as Error).message}`;
    return { address: null, cookie: null, addresses: 0, line, page: null, pageLine: line };
  }
}

/** What a video address answers the phone with these headers (two bytes of it, nothing kept): "206, video/mp4". */
export async function askVideo(address: string, headers: Record<string, string>): Promise<{ ok: boolean; line: string }> {
  try {
    const res = await fetch(address, { headers: { ...headers, Range: 'bytes=0-1' }, credentials: 'omit' });
    const type = res.headers.get('content-type');
    return { ok: res.status >= 200 && res.status < 300, line: `${res.status}${type ? `, ${type}` : ''}` };
  } catch (e) {
    return { ok: false, line: `no answer: ${(e as Error).message}` };
  }
}

/** "a carousel of 5 (3 photos, 2 videos), coach picture" */
export function describePost(p: PostData | null): string {
  if (!p) return 'nothing about this post';
  const photos = p.items?.filter((i) => i.kind === 'photo').length ?? 0;
  const videos = p.items?.filter((i) => i.kind === 'video').length ?? 0;
  const what = !p.items
    ? `one video${p.video ? ' (its address named)' : ''}`
    : p.items.length === 1
      ? `one ${p.items[0]?.kind === 'video' ? 'video' : 'photo'}`
      : `a carousel of ${p.items.length} (${photos} ${photos === 1 ? 'photo' : 'photos'}, ${videos} ${videos === 1 ? 'video' : 'videos'})`;
  return `${what}, ${p.owner?.avatar ? 'coach picture' : 'no coach picture'}${p.owner?.handle ? ` of @${p.owner.handle}` : ''}`;
}

/** Instagram's public embed page for a post, read on the phone, with one line on what it held. */
export async function readInstagramEmbed(code: string, agent = SAFARI): Promise<{ data: PostData | null; line: string }> {
  try {
    const { status, html } = await fetchPage(instagramEmbedUrl(code), agent);
    const data = instagramEmbedData(html, code);
    return { data, line: `${status}, ${kb(html)}, ${describePost(data)}` };
  } catch (e) {
    return { data: null, line: `couldn’t load it: ${(e as Error).message}` };
  }
}

/** Chrome on a Mac: Facebook's desktop page names a video's HD address, which its phone page leaves out. */
const DESKTOP_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** "caption 950 characters, coach Vadim Firsov (picture, @kbmhvadimf), video address (720p)" */
export function describeFacebook(p: FacebookPost | null): string {
  if (!p) return 'nothing about this post';
  const quality = p.video ? /_(\d{3,4}p)\b/.exec(p.video)?.[1] : null;
  const coach = p.name || p.avatar || p.handle ? `coach ${p.name ?? 'unnamed'} (${[p.avatar ? 'picture' : 'no picture', p.handle ? `@${p.handle}` : null].filter(Boolean).join(', ')})` : 'no coach';
  return `caption ${p.caption ? `${p.caption.length} characters` : 'none'}, ${coach}, ${p.video ? `video address${quality ? ` (${quality})` : ''}` : 'no video address'}`;
}

/**
 * A Facebook video or reel, read on the phone the way a link preview reads it: the link's own page
 * (a share link's holds the caption, the coach's name and the video), the post's page for the coach's
 * picture and handle, and the post's desktop page for its HD address. Each read fills only what the
 * ones before it left out (the HD address replaces a smaller one). Nothing is kept but what's returned.
 */
export async function readFacebook(link: string): Promise<{ data: FacebookPost | null; line: string }> {
  const lines: string[] = [];
  const read = async (url: string, agent: string, what: string) => {
    try {
      const page = await fetchPage(url, agent);
      const data = facebookPageData(page.html, page.url);
      lines.push(`${what}: ${page.status}, ${kb(page.html)}, ${describeFacebook(data)}`);
      return { data, url: page.url };
    } catch (e) {
      lines.push(`${what}: couldn’t load it (${(e as Error).message})`);
      return { data: null, url };
    }
  };
  const first = await read(link, SAFARI, 'its page');
  let data = first.data;
  // A share link's page has no coach picture: the post's own page does.
  const post = data?.url && data.url !== link ? data.url : null;
  let at = first.url;
  if (post && (!data?.avatar || !data.handle)) {
    const second = await read(post, SAFARI, 'the post’s page');
    data = moreFacebook(data, second.data);
    at = second.url;
  }
  // The desktop page of the video (facebook.com/{coach}/videos/{id}) names its HD address.
  const videos = /facebook\.com\/[A-Za-z0-9.]+\/videos\/\d+/i.test(at) ? at : null;
  if (videos && data?.video && !/_720p|_1080p/.test(data.video)) {
    const hd = (await read(videos, DESKTOP_CHROME, 'its desktop page')).data;
    if (hd?.video && /_720p|_1080p/.test(hd.video)) data = { ...moreFacebook(data, hd)!, video: hd.video };
  }
  return { data, line: lines.join('; ') };
}

/** "title, description 412 characters, coach picture, a cover, 16 s, by @coachsam" */
export function describeYouTube(p: YouTubePage | null): string {
  if (!p) return 'nothing';
  const parts = [
    p.title ? 'title' : 'no title',
    p.description ? `description ${p.description.length} characters` : 'no description',
    p.avatar ? 'coach picture' : 'no coach picture',
    p.cover ? 'a cover' : null,
    p.duration ? `${p.duration} s` : null,
    p.storyboard ? `preview pictures ${p.storyboard.count} at ${p.storyboard.width}×${p.storyboard.height}` : 'no preview pictures',
    p.handle ? `by @${p.handle}` : p.author ? `by ${p.author}` : null,
  ];
  return parts.filter(Boolean).join(', ');
}

/** In Europe YouTube may answer with its cookie question instead of the page. */
const consentNote = (url: string) => (/consent\.(youtube|google)\./.test(url) ? ', ended at YouTube’s cookie question' : '');

/**
 * A YouTube video's details, read on the phone the way a link preview reads them: YouTube's public embed
 * info (title, channel, cover), then the video's page for the full description and the channel's picture.
 * The line says what each gave.
 */
export async function readYouTube(id: string, link?: string | null): Promise<{ page: YouTubePage | null; line: string }> {
  const watch = `https://www.youtube.com/watch?v=${id}`;
  const lines: string[] = [];
  let embed: YouTubePage | null = null;
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(watch)}&format=json`, { headers: { 'User-Agent': DESKTOP } });
    embed = res.ok ? youtubeOEmbedData(await res.json()) : null;
    lines.push(`embed info ${res.status}: ${describeYouTube(embed)}`);
  } catch (e) {
    lines.push(`embed info couldn’t load: ${(e as Error).message}`);
  }
  // The watch page names the channel beside the video; a Short's own page is tried when it says less.
  let page: YouTubePage | null = null;
  const pages = [watch, ...(link && /\/shorts\//.test(link) ? [`https://www.youtube.com/shorts/${id}`] : [])];
  for (const url of pages) {
    const which = url.includes('/shorts/') ? 'Shorts page' : 'watch page';
    try {
      const got = await fetchPage(url, DESKTOP);
      const read = youtubePageData(got.html);
      page = moreYouTube(page, read);
      lines.push(`${which} ${got.status}, ${kb(got.html)}${consentNote(got.url)}: ${describeYouTube(read)}`);
    } catch (e) {
      lines.push(`${which} couldn’t load: ${(e as Error).message}`);
    }
    if (page?.description && page.avatar) break;
  }
  return { page: moreYouTube(page, embed), line: lines.join('; ') };
}

/**
 * Stills of a YouTube video at once, from its storyboard: the preview pictures YouTube's own scrub bar
 * shows, a sheet of them per picture download, read on the phone like its cover. No player has to play the
 * video for them. A Short's pictures may come wide with black bars either side: `upright` keeps only the
 * middle. At most `max` stills, spread over the whole video; each a JPEG in the cache, with its time.
 */
export async function youtubeStoryboardStills(
  sb: Storyboard,
  duration: number | null,
  { upright = false, max = 40 }: { upright?: boolean; max?: number } = {},
): Promise<{ frames: { uri: string; t: number }[]; line: string }> {
  const began = Date.now();
  const wanted = thinned(storyboardFrames(sb, duration), max);
  const frames: { uri: string; t: number }[] = [];
  const sheets = new Map<string, File | null>();
  let failed = 0;
  let size = '';
  try {
    for (const f of wanted) {
      let sheet = sheets.get(f.sheet);
      if (sheet === undefined) {
        try {
          sheet = await File.downloadFileAsync(f.sheet, new File(Paths.cache, `sb-${uid()}.jpg`), { idempotent: true, headers: { 'User-Agent': SAFARI } });
        } catch {
          sheet = null;
          failed += 1;
        }
        sheets.set(f.sheet, sheet);
      }
      if (!sheet) continue;
      let x = f.x;
      let w = sb.width;
      if (upright && sb.width > sb.height) {
        // Only the middle, as tall as a phone's screen is to its width.
        w = Math.min(sb.width, Math.round((sb.height * 9) / 16));
        x += Math.round((sb.width - w) / 2);
      }
      try {
        const image = await ImageManipulator.manipulate(sheet.uri).crop({ originX: x, originY: f.y, width: w, height: sb.height }).renderAsync();
        const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
        size = `${image.width}×${image.height}`;
        image.release();
        frames.push({ uri: saved.uri, t: f.t });
      } catch {
        // A frame past the end of a last, shorter sheet: the others still go.
      }
    }
  } finally {
    for (const sheet of sheets.values()) {
      try {
        sheet?.delete();
      } catch {
        // In the cache anyway.
      }
    }
  }
  const last = frames.at(-1)?.t ?? 0;
  const line = `${frames.length} of ${wanted.length} stills${size ? ` at ${size}` : ''}, up to ${last} s, from ${sheets.size - failed} of ${sheets.size} preview sheets, in ${Date.now() - began} ms`;
  return { frames, line };
}

/**
 * The coach's picture from their profile page, as a link preview shows it: the last place to look
 * when the post's own page didn't show it.
 */
export async function profilePicture(platform: 'instagram' | 'tiktok' | 'youtube', handle: string): Promise<{ url: string | null; line: string }> {
  const page = platform === 'instagram' ? `https://www.instagram.com/${handle}/` : platform === 'tiktok' ? `https://www.tiktok.com/@${handle}` : `https://www.youtube.com/@${handle}`;
  try {
    const { status, html } = await fetchPage(page, platform === 'youtube' ? DESKTOP : SAFARI);
    const url = (platform === 'tiktok' ? tiktokPageData(html)?.avatar : null) ?? imageFromHtml(html);
    return { url, line: `${status}, ${kb(html)}, ${url ? 'a picture' : 'no picture'}` };
  } catch (e) {
    return { url: null, line: `couldn’t load it: ${(e as Error).message}` };
  }
}

/**
 * A picture from the web as a JPEG file in the cache, at most `width` px wide: what the server reads.
 * `upright` keeps only its middle, as tall as a phone's screen is to its width: a YouTube Short's cover
 * comes as a wide picture with black bars either side of the video.
 */
export async function jpegFromWeb(url: string, width: number, compress = 0.7, upright = false): Promise<string> {
  const file = await File.downloadFileAsync(url, new File(Paths.cache, `web-${uid()}`), { idempotent: true, headers: { 'User-Agent': SAFARI } });
  try {
    let edit = ImageManipulator.manipulate(file.uri);
    let wide = width;
    if (upright) {
      const full = await ImageManipulator.manipulate(file.uri).renderAsync();
      const w = Math.min(full.width, Math.round((full.height * 9) / 16));
      if (w < full.width) edit = edit.crop({ originX: Math.round((full.width - w) / 2), originY: 0, width: w, height: full.height });
      wide = Math.min(width, w);
      full.release();
    }
    const image = await edit.resize({ width: wide }).renderAsync();
    return (await image.saveAsync({ format: SaveFormat.JPEG, compress })).uri;
  } finally {
    try {
      file.delete();
    } catch {
      // In the cache anyway.
    }
  }
}

/** Keeps a picture from the web on the phone for good (a cover, a coach's picture), as a JPEG. */
export async function keepPicture(url: string, folder: 'covers' | 'avatars', width: number, upright = false): Promise<string> {
  return keepFile(await jpegFromWeb(url, width, 0.85, upright), folder, `${uid()}.jpg`);
}
