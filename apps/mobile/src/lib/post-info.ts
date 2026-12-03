import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { uid } from './id';
import { keepFile } from './local-files';
import { instagramEmbedData, instagramEmbedUrl, tiktokPageData, type PostData, type TikTokPage } from './post-data';
import { captionFromHtml, imageFromHtml } from './stream';

/**
 * Reading a streamed post's details on the phone, the way a link preview does: its pictures, its
 * coach's profile picture and caption (see lib/post-data for making sense of them). The server never
 * asks the platform for anything of a streamed post.
 */

/** Pages answer the phone as they would Safari on an iPhone: some send an empty page to anything else. */
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const PAGE_HEADERS = { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-GB,en;q=0.9', 'User-Agent': SAFARI };

export async function fetchPage(url: string): Promise<{ status: number; html: string }> {
  const res = await fetch(url, { headers: PAGE_HEADERS });
  return { status: res.status, html: await res.text() };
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

/** TikTok's page for a post (or a profile), read on the phone, with one line on what it held. */
export async function readTikTokPage(url: string): Promise<{ page: TikTokRead | null; line: string }> {
  try {
    const { status, html } = await fetchPage(url);
    const data = tiktokPageData(html);
    const preview = captionFromHtml(html);
    const previewImage = imageFromHtml(html);
    const page = data || preview || previewImage ? { ...(data ?? NO_TIKTOK), preview, previewImage } : null;
    const code = data?.status != null ? ` (TikTok's answer code ${data.status})` : '';
    return {
      page,
      line: `${status}, ${kb(html)}, ${data ? `page data${code}: ${describeTikTok(data)}` : 'no page data'}${preview ? `, preview caption ${preview.length} characters` : ''}${previewImage ? ', preview picture' : ''}`,
    };
  } catch (e) {
    return { page: null, line: `couldn’t load it: ${(e as Error).message}` };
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
export async function readInstagramEmbed(code: string): Promise<{ data: PostData | null; line: string }> {
  try {
    const { status, html } = await fetchPage(instagramEmbedUrl(code));
    const data = instagramEmbedData(html, code);
    return { data, line: `${status}, ${kb(html)}, ${describePost(data)}` };
  } catch (e) {
    return { data: null, line: `couldn’t load it: ${(e as Error).message}` };
  }
}

/**
 * The coach's picture from their profile page, as a link preview shows it: the last place to look
 * when the post's own page didn't show it.
 */
export async function profilePicture(platform: 'instagram' | 'tiktok', handle: string): Promise<{ url: string | null; line: string }> {
  const page = platform === 'instagram' ? `https://www.instagram.com/${handle}/` : `https://www.tiktok.com/@${handle}`;
  try {
    const { status, html } = await fetchPage(page);
    const url = (platform === 'tiktok' ? tiktokPageData(html)?.avatar : null) ?? imageFromHtml(html);
    return { url, line: `${status}, ${kb(html)}, ${url ? 'a picture' : 'no picture'}` };
  } catch (e) {
    return { url: null, line: `couldn’t load it: ${(e as Error).message}` };
  }
}

/** A picture from the web as a JPEG file in the cache, at most `width` px wide: what the server reads. */
export async function jpegFromWeb(url: string, width: number, compress = 0.7): Promise<string> {
  const file = await File.downloadFileAsync(url, new File(Paths.cache, `web-${uid()}`), { idempotent: true, headers: { 'User-Agent': SAFARI } });
  try {
    const image = await ImageManipulator.manipulate(file.uri).resize({ width }).renderAsync();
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
export async function keepPicture(url: string, folder: 'covers' | 'avatars', width: number): Promise<string> {
  return keepFile(await jpegFromWeb(url, width, 0.85), folder, `${uid()}.jpg`);
}
