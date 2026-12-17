import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { VideoThumbnail } from 'expo-video';
import { ensureAccount, setAccount, type Account } from './account';
import { ApiError, startStreamImport, type StreamedPostInput } from './api';
import { uid } from './id';
import { readItemVideos, UNREADABLE_VIDEO } from './item-videos';
import { dropFile, keepFile } from './local-files';
import { dropHeldStills, holdStills } from './move-stills';
import { SHOTS_RATE } from './player-shots';
import type { PostData } from './post-data';
import { fetchPage, jpegFromWeb, OLD_SAFARI, keepPicture, profilePicture, readFacebook, readInstagramEmbed, readTikTokPage, readTikTokVideo, readYouTube, tiktokVideoHeaders, youtubeStoryboardStills } from './post-info';
import {
  captionFromHtml,
  firstLink,
  instagramCaption,
  instagramCode,
  instagramPageUrl,
  isTikTokShort,
  postPlatform,
  readInstagramShare,
  resolveTikTokShort,
  streamSource,
  tiktokHandle,
  tiktokPost,
  youtubePostUrl,
  type OfficialVideo,
} from './stream';
import { shortPost, streamLog, useStreamAddresses, useTikTokVideos } from './stream-video';
import { useStore } from './store';
import type { SourceItem } from './types';

/**
 * Imports a link from Instagram, TikTok, YouTube or Facebook the streaming way, the same for all four:
 * the phone reads the post's caption, coach and stills itself (never downloading or keeping the video),
 * sends only those to the server, and the workout plays from the original post. The import's card shows
 * at once ("Getting the stills") while the phone reads; nothing pops up unless a platform leaves no other
 * way (then its own player plays the video once, muted, for stills). Mirrors the Streaming test's Save as
 * workout, which stays the place to see each step.
 */

/** Longest the phone spends on marks (tiny stills for finding the camera cuts): whatever it has by then goes. */
const MARK_BUDGET_MS = 12_000;
/** Most pictures of a post the server reads. */
const MAX_PHOTOS = 20;
/** YouTube videos up to this long get full-size stills from its player (at 2×, half as long); longer ones its preview pictures. */
const PLAYER_STILLS_MAX_S = 180;

/** Longest wait for a post's page to give up its video, in the background. */
const FIND_MS = 45_000;

/** The platforms read this way; anything else goes to the server as before. */
export function streamsOnPhone(link: string | null | undefined): boolean {
  const l = link ? firstLink(link) : null;
  return !!l && postPlatform(l) !== null;
}

/** Imports reading on this phone right now: a card left "processing" with no job after a restart stopped. */
const reading = new Set<string>();
export const isReadingOnPhone = (workoutId: string) => reading.has(workoutId);

/** Stills from TikTok's or YouTube's own player, taken by the host mounted at the root (components/import/stream-import-host). */
type OfficialTake = (video: OfficialVideo, o: { upright: boolean; rate: number }) => Promise<{ frames: { uri: string; t: number }[]; marks: { uri: string; t: number }[]; duration: number; blank: boolean; line: string }>;
let officialTake: OfficialTake | null = null;
export const setOfficialTake = (take: OfficialTake | null) => {
  officialTake = take;
};

/** What the phone read of a post, ready for the server. Files are in the cache until handed over. */
type Read = StreamedPostInput & {
  cover: string | null;
  avatar: string | null;
  items: SourceItem[] | null;
  /** A single video's frames go on to become each move's still. */
  oneVideo: boolean;
  /** Where the video plays from, found while reading: the workout plays at once with it. */
  found?: () => void;
};

async function jpeg(still: VideoThumbnail, compress: number): Promise<string> {
  const image = await ImageManipulator.manipulate(still).renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress })).uri;
}

const remove = (uri: string | null | undefined) => {
  if (!uri) return;
  try {
    new File(uri).delete();
  } catch {
    // In the cache anyway.
  }
};

/** Keeps a cache file on the phone for good, as the workout's cover. */
const keepCover = async (uri: string | null) => (uri ? keepFile(uri, 'covers', `${uid()}.jpg`).catch(() => null) : null);

/**
 * Starts importing a link. Links from the four platforms are read on this phone (the card shows at
 * once and the reading carries on if the person leaves the screen); any other link, and notes on their
 * own, go to the server as before (lib/import-runner). Returns the workout's id.
 */
export async function beginStreamLinkImport(input: { url: string; text?: string | null }): Promise<string> {
  await ensureAccount();
  const link = firstLink(input.url) ?? input.url;
  const id = useStore.getState().addProcessing({ url: link, text: input.text, jobId: '', stream: {} });
  useStore.getState().setStage(id, 'fetching');
  void readAndSend(id, link, input.text ?? null);
  return id;
}

/** Reads a streamed workout's post again and sends it: Try again on a failed card. */
export function retryStreamImport(workoutId: string): void {
  const w = useStore.getState().workouts.find((x) => x.id === workoutId);
  if (!w?.source?.url) return;
  useStore.getState().update(workoutId, (x) => ({ ...x, status: 'processing', jobId: null, jobStage: 'fetching', error: null, updatedAt: Date.now() }));
  void readAndSend(workoutId, w.source.url, w.sharedText ?? null);
}

async function readAndSend(id: string, link: string, text: string | null): Promise<void> {
  reading.add(id);
  const began = Date.now();
  let read: Read | null = null;
  try {
    read = await readPost(link);
    streamLog(`${shortPost(read.url)}: read on the phone in ${((Date.now() - began) / 1000).toFixed(1)} s, ${read.frames?.length ?? 0} stills, ${read.marks?.length ?? 0} marks, ${read.photos?.length ?? 0} photos, caption ${read.caption ? `${read.caption.length} characters` : 'none'}`);
    if (!read.caption && !read.frames?.length && !read.photos?.length) throw new Error('The post gave no caption and no stills. Check the link opens, then try again.');
    // Still there? The person may have deleted the card while the phone read.
    if (!useStore.getState().workouts.some((w) => w.id === id)) throw new Error('deleted');
    const r = read;
    useStore.getState().update(id, (w) => ({
      ...w,
      source: {
        ...(w.source ?? { url: r.url }),
        url: r.url,
        streamed: true,
        thumbnailUrl: r.cover,
        ...(r.items?.length ? { items: r.items } : {}),
        ...(r.avatar || r.creator ? { creator: { name: r.creator ?? '', handle: r.handle ? `@${r.handle.replace(/^@/, '')}` : null, avatarUrl: r.avatar } } : {}),
      },
      updatedAt: Date.now(),
    }));
    const job = await startStreamImport({ ...read, text });
    if (read.oneVideo && read.frames?.length) holdStills(id, read.frames);
    else for (const f of read.frames ?? []) remove(f.uri);
    for (const m of read.marks ?? []) remove(m.uri);
    for (const p of read.photos ?? []) remove(p.uri);
    read.found?.();
    useStore.getState().update(id, (w) => ({ ...w, jobId: job.id, jobStage: job.stage ?? 'queued', updatedAt: Date.now() }));
    void ensureAccount();
  } catch (e) {
    for (const f of [...(read?.frames ?? []), ...(read?.marks ?? []), ...(read?.photos ?? [])]) remove(f.uri);
    dropHeldStills(id);
    const message = e instanceof Error ? e.message : String(e);
    if (message === 'deleted') {
      dropFile(read?.cover);
      dropFile(read?.avatar);
      return;
    }
    // Out of workouts by the server's count (the phone's count was behind): the account shows it, so the
    // next Save workout goes to the plan page instead of reading a whole post first.
    if (e instanceof ApiError && e.code === 'allowance' && e.body.account) setAccount(e.body.account as Account);
    streamLog(`${shortPost(link)}: the import stopped: ${message}`);
    useStore.getState().failImport(id, /fetch failed|network request failed|failed to fetch/i.test(message) ? 'Couldn’t reach the internet just now. Try again.' : message);
  } finally {
    reading.delete(id);
  }
}

/** Reads a post on the phone, whichever of the four platforms it's on. */
async function readPost(link: string): Promise<Read> {
  const platform = postPlatform(link);
  if (platform === 'tiktok') return readTikTok(link);
  if (platform === 'youtube') return readYouTubePost(link);
  if (platform === 'instagram') return readInstagram(link);
  if (platform === 'facebook') return readFacebookPost(link);
  return readPage(link, null, null);
}

/**
 * A Facebook video or reel: its pages, read by the phone, name the caption, the coach (name, picture,
 * handle) and the video's own address, so nothing has to load in the background unless they don't.
 * The workout keeps the link as shared: the post's page can open from it later, as it did here.
 */
async function readFacebookPost(link: string): Promise<Read> {
  const { data, line } = await readFacebook(link);
  streamLog(`${shortPost(link)}: Facebook, read by the phone: ${line}`);
  const avatar = data?.avatar ? await keepPicture(data.avatar, 'avatars', 320).catch(() => null) : null;
  const known = { caption: data?.caption ?? null, handle: data?.handle ?? null, avatar, creator: data?.name ?? null };
  try {
    return await readPage(link, known, data?.video ?? null);
  } catch (e) {
    // The address its page named didn't open on the phone: the page in the background finds the one it plays.
    if (!data?.video) throw e;
    streamLog(`${shortPost(link)}: the address its page named didn’t open (${(e as Error).message}); finding the one its page plays`);
    return readPage(link, known, null, true);
  }
}

/** The coach's picture, kept on the phone: from the post, else their profile page; their initials show without it. */
async function keepAvatar(url: string | null | undefined, platform: 'instagram' | 'tiktok' | 'youtube' | null, handle: string | null): Promise<string | null> {
  let picture = url ?? null;
  if (!picture && platform && handle) picture = (await profilePicture(platform, handle.replace(/^@/, ''))).url;
  if (!picture) return null;
  return keepPicture(picture, 'avatars', 320).catch(() => null);
}

/** One video's stills, marks and cover from our own player (not on screen). */
async function readVideo(address: string, headers?: Record<string, string>) {
  const r = await readItemVideos([{ item: 0, uri: address, headers }], jpeg, (l) => streamLog(l), MARK_BUDGET_MS, { coverWidth: 720 });
  if (!r.frames.length) {
    remove(r.cover);
    throw new Error(UNREADABLE_VIDEO);
  }
  return { frames: r.frames, marks: r.marks, duration: r.total ? Math.round(r.total * 100) / 100 : null, cover: await keepCover(r.cover) };
}

/** A post's pictures, read once for the server. */
async function readPhotos(urls: string[]): Promise<{ uri: string }[]> {
  const photos: { uri: string }[] = [];
  for (const url of urls.slice(0, MAX_PHOTOS)) {
    try {
      photos.push({ uri: await jpegFromWeb(url, 512) });
    } catch (e) {
      streamLog(`A photo didn’t load: ${(e as Error).message}`);
    }
  }
  return photos;
}

/** Waits for the page in the background (components/workout/stream-resolver) to find a post's video. */
function findAddress(post: string, carousel = false, pageOnly = false): Promise<{ address: string | null; items: (string | null)[] | null }> {
  const store = useStreamAddresses;
  store.getState().want(post, false, carousel, pageOnly);
  return new Promise((resolve, reject) => {
    const check = () => {
      const f = store.getState().posts[post];
      if (f?.state === 'ready' && (f.address || f.items)) return done(() => resolve({ address: f.address ?? null, items: f.items ?? null }));
      if (f?.state === 'failed') return done(() => reject(new Error(f.error ?? 'The post’s page didn’t show its video.')));
      if (f?.state === 'ask') return done(() => reject(new Error(`${postPlatform(post) === 'facebook' ? 'Facebook' : 'Instagram'} wanted an answer (a login or its cookie question) before showing this post. Try again later, or on another connection.`)));
    };
    const timer = setTimeout(() => done(() => reject(new Error('The post’s video didn’t show in time. Try again.'))), FIND_MS);
    const unsub = store.subscribe(check);
    function done(then: () => void) {
      clearTimeout(timer);
      unsub();
      then();
    }
    check();
  });
}

async function readInstagram(link: string): Promise<Read> {
  let code = instagramCode(link);
  if (!code) {
    const { post, line } = await readInstagramShare(link);
    streamLog(`Instagram share link, read by the phone: ${line}`);
    code = post;
  }
  if (!code) return readPage(link, null, null);
  const url = instagramPageUrl(code, 'post');
  const { data, line } = await readInstagramEmbed(code.code);
  streamLog(`${shortPost(url)}: its embed page, read by the phone: ${line}`);
  let caption = data?.caption ?? null;
  if (!caption) {
    // The post's own page's preview text wraps the caption in counts and the handle: only when the embed page had none.
    const page = await fetchPage(url).catch(() => null);
    caption = instagramCaption(page ? captionFromHtml(page.html) : null);
  }
  const handle = data?.owner?.handle ?? null;
  const avatar = await keepAvatar(data?.owner?.avatar, 'instagram', handle);
  if (data?.items?.length) return readCarousel(url, data, caption, handle, avatar);
  return readPage(url, { caption, handle, avatar }, data?.video ?? null);
}

/** A carousel or photo post: its videos read one after another, its photos as photos. */
async function readCarousel(url: string, data: PostData, caption: string | null, handle: string | null, avatar: string | null): Promise<Read> {
  const items = data.items ?? [];
  let videos: { item: number; uri: string; alts?: string[] }[] = items.flatMap((it, i) => (it.kind === 'video' && it.video ? [{ item: i, uri: it.video, alts: it.videos?.slice(1) }] : []));
  // A carousel whose data names no video addresses: the page in the background finds them.
  if (!videos.length && items.some((i) => i.kind === 'video')) {
    const found = await findAddress(url, true).catch(() => null);
    videos = (found?.items ?? []).flatMap((a, i) => (a && items[i]?.kind === 'video' ? [{ item: i, uri: a }] : []));
  }
  // Why a video didn't open, kept to show on the card when none of them did.
  const why: string[] = [];
  const note = (l: string) => {
    streamLog(l);
    if (/didn’t open|no length/.test(l)) why.push(l);
  };
  let read = videos.length ? await readItemVideos(videos, jpeg, note, MARK_BUDGET_MS) : null;
  // Some videos wouldn't open: Instagram may have named them only as VP9. Asked as an older iPhone, it names
  // H.264 ones, which the phone's player opens. Read again with those, if more of them open.
  const code = instagramCode(url)?.code;
  if (read && read.durations.size < videos.length && code) {
    const { data: older, line } = await readInstagramEmbed(code, OLD_SAFARI);
    streamLog(`${shortPost(url)}: ${videos.length - read.durations.size} of its videos didn’t open; its embed page asked as an older iPhone: ${line}`);
    const again = videos.map((v) => {
      const it = older?.items?.[v.item];
      const fresh = it?.kind === 'video' ? [it.video, ...(it.videos ?? [])].filter((u): u is string => !!u) : [];
      const tried = [v.uri, ...(v.alts ?? [])];
      const add = fresh.filter((u) => !tried.includes(u));
      return add.length ? { item: v.item, uri: add[0]!, alts: [...add.slice(1), ...tried] } : v;
    });
    if (again.some((v, i) => v !== videos[i])) {
      // A second try only: when it fails, the first read stands.
      const second = await readItemVideos(again, jpeg, note, MARK_BUDGET_MS).catch((e: Error) => {
        streamLog(`${shortPost(url)}: reading again as an older iPhone failed (${e.message}); keeping the first read`);
        return null;
      });
      if (!second) {
        // Nothing more to do.
      } else if (second.durations.size > read.durations.size) {
        for (const f of [...read.frames, ...read.marks]) remove(f.uri);
        remove(read.cover);
        read = second;
        videos = again;
      } else {
        for (const f of [...second.frames, ...second.marks]) remove(f.uri);
        remove(second.cover);
      }
    }
  }
  // None opened side by side: one at a time, each with the time a single video gets.
  if (videos.length > 1 && !read?.durations.size) {
    streamLog(`${shortPost(url)}: none of its videos opened side by side; opening them one at a time`);
    const third = await readItemVideos(videos, jpeg, note, MARK_BUDGET_MS, { oneByOne: true }).catch((e: Error) => {
      streamLog(`${shortPost(url)}: reading one at a time failed (${e.message})`);
      return null;
    });
    if (third?.durations.size) {
      for (const f of [...(read?.frames ?? []), ...(read?.marks ?? [])]) remove(f.uri);
      remove(read?.cover);
      read = third;
    }
  }
  // Videos named but none opened: saving it would give a workout with no clips and no reason why, so
  // the card says what happened instead (Try again reads the post again).
  if (videos.length && !read?.durations.size) {
    for (const f of [...(read?.frames ?? []), ...(read?.marks ?? [])]) remove(f.uri);
    remove(read?.cover);
    const first = why[0]?.replace(/^Video \d+ of the post /, '') ?? 'they didn’t open';
    throw new Error(`None of this carousel’s ${videos.length} videos opened on your phone (${first}). Tap Try again.`);
  }
  const videoCount = items.filter((i) => i.kind === 'video').length;
  streamLog(`${shortPost(url)}: a carousel of ${items.length} with ${videoCount} ${videoCount === 1 ? 'video' : 'videos'}: ${videos.length} named an address, ${read?.durations.size ?? 0} opened on the phone${read?.durations.size ? '' : ' (no clips can come from it: its videos go as their cover pictures)'}`);
  const kinds: SourceItem[] = items.map((it, i) => (read?.durations.has(i) ? { kind: 'video', d: Math.round(read.durations.get(i)! * 1000) / 1000 } : { kind: it.kind === 'video' && !read ? 'video' : 'photo' }));
  // The photos go as photos; a video that didn't open goes as its cover picture.
  const photoUrls = items.flatMap((it, i) => (read?.durations.has(i) || !it.image ? [] : [it.image]));
  const photos = await readPhotos(photoUrls);
  const first = items[0]?.image;
  const cover = first ? await keepPicture(first, 'covers', 720).catch(() => null) : null;
  // Each video plays from the address it opened from here.
  const addresses = items.map((it, i) => (it.kind === 'video' ? (read?.opened.get(i) ?? it.video ?? null) : null));
  const firstOpened = addresses.find((a): a is string => !!a);
  return {
    url,
    caption,
    handle,
    title: null,
    duration: read?.total ? Math.round(read.total * 100) / 100 : null,
    frames: read?.frames ?? [],
    marks: read?.marks ?? [],
    photos,
    itemStarts: read?.starts ?? [],
    cover,
    avatar,
    items: kinds,
    oneVideo: false,
    found: firstOpened ? () => useStreamAddresses.getState().found(url, firstOpened, addresses) : undefined,
  };
}

/**
 * A post whose video our own player streams from its address (an Instagram reel, a Facebook video): the
 * address its data named, else the one its page plays, found in the background.
 */
async function readPage(url: string, known: { caption: string | null; handle: string | null; avatar: string | null; creator?: string | null } | null, address: string | null, pageOnly = false): Promise<Read> {
  let caption = known?.caption ?? null;
  if (!known) {
    // Facebook and other pages: their preview text is the caption.
    const page = await fetchPage(url).catch(() => null);
    caption = page ? captionFromHtml(page.html) : null;
  }
  const video = address ?? (await findAddress(url, false, pageOnly)).address;
  if (!video) throw new Error('The post’s page didn’t show its video.');
  const v = await readVideo(video);
  return {
    url,
    caption,
    handle: known?.handle ?? null,
    creator: known?.creator ?? null,
    title: null,
    duration: v.duration,
    frames: v.frames,
    marks: v.marks,
    photos: [],
    cover: v.cover,
    avatar: known?.avatar ?? null,
    items: null,
    oneVideo: true,
    found: () => useStreamAddresses.getState().found(url, video),
  };
}

async function readTikTok(link: string): Promise<Read> {
  let page = link;
  let kind: 'video' | 'photo' = 'video';
  let id = tiktokPost(link)?.id ?? null;
  if (isTikTokShort(link)) {
    const v = await resolveTikTokShort(link);
    if (v) {
      page = v.url;
      kind = v.kind;
      id = v.id;
    }
  } else if (tiktokPost(link)) kind = tiktokPost(link)!.kind;
  if (!id) throw new Error('That TikTok link doesn’t name a video.');
  const url = tiktokPost(page) ? (page.split(/[?#]/)[0] ?? page) : `https://www.tiktok.com/@/video/${id}`;

  if (kind === 'photo') {
    const { page: tt, line } = await readTikTokPage(url);
    streamLog(`${shortPost(url)}: TikTok’s page, read by the phone: ${line}`);
    const pics = tt?.photos ?? [];
    if (!pics.length) throw new Error('TikTok didn’t show this photo post’s pictures. Try again.');
    const handle = tiktokHandle(url) ?? tt?.handle ?? null;
    return {
      url,
      caption: tt?.caption ?? tt?.preview ?? null,
      handle,
      title: null,
      duration: null,
      frames: [],
      marks: [],
      photos: await readPhotos(pics),
      cover: await keepPicture(pics[0]!, 'covers', 720).catch(() => null),
      avatar: await keepAvatar(tt?.avatar, 'tiktok', handle),
      items: pics.map(() => ({ kind: 'photo' })),
      oneVideo: false,
    };
  }

  // TikTok's page as its own web player reads it: the video's address and the visitor cookie that goes with it.
  const v = await readTikTokVideo(url);
  streamLog(`${shortPost(url)}: TikTok’s page, read by the phone: ${v.line}`);
  const tt = v.page;
  const handle = tiktokHandle(url) ?? tt?.handle ?? null;
  const caption = tt?.caption ?? tt?.preview ?? null;
  const avatar = await keepAvatar(tt?.avatar, 'tiktok', handle);
  if (v.address && v.cookie) {
    const headers = tiktokVideoHeaders(v.cookie);
    try {
      const got = await readVideo(v.address, headers);
      const address = v.address;
      return { url, caption, handle, title: null, ...got, photos: [], avatar, items: null, oneVideo: true, found: () => useTikTokVideos.getState().found(url, address, headers) };
    } catch (e) {
      streamLog(`${shortPost(url)}: our own player couldn’t read TikTok’s video (${(e as Error).message}): TikTok’s player plays it for stills`);
    }
  }
  const shots = await officialStills({ platform: 'tiktok', id }, { upright: true, rate: SHOTS_RATE.tiktok });
  const cover = tt?.cover ? await keepPicture(tt.cover, 'covers', 720).catch(() => null) : null;
  return { url, caption, handle, title: null, duration: shots.duration || tt?.duration || null, frames: shots.frames, marks: shots.marks, photos: [], cover, avatar, items: null, oneVideo: true };
}

async function readYouTubePost(link: string): Promise<Read> {
  const source = streamSource(link);
  if (source?.platform !== 'youtube') throw new Error('That YouTube link doesn’t name a video.');
  const id = source.id;
  const url = youtubePostUrl(id, link);
  const short = url.includes('/shorts/');
  const { page: yt, line } = await readYouTube(id, url);
  streamLog(`${shortPost(url)}: YouTube, read by the phone: ${line}`);
  const caption = [yt?.title, yt?.description].filter(Boolean).join('\n\n') || null;
  const handle = yt?.handle ?? null;
  // A Short's cover comes wide, with black bars either side: only the middle is kept.
  const image = yt?.cover ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  const cover = await keepPicture(image, 'covers', 720, short).catch(() => null);
  const avatar = await keepAvatar(yt?.avatar, 'youtube', handle);
  let frames: { uri: string; t: number }[] = [];
  let marks: { uri: string; t: number }[] = [];
  let duration = yt?.duration ?? null;
  // Full-size stills, like every other platform's: YouTube's player plays it once, muted, at 2×, while the
  // phone snapshots it (a Short of 30 s takes about 15 s). Its preview pictures (about 100×180 for a Short)
  // only for a long video, or when the player gives none.
  const fromPlayer = short || (duration ?? Infinity) <= PLAYER_STILLS_MAX_S;
  if (fromPlayer) {
    const shots = await officialStills({ platform: 'youtube', id }, { upright: short, rate: SHOTS_RATE.youtube }).catch((e: Error) => {
      streamLog(`${shortPost(url)}: no stills from YouTube’s player: ${e.message}`);
      return null;
    });
    frames = shots?.frames ?? [];
    marks = shots?.marks ?? [];
    duration = shots?.duration || duration;
  }
  if (!frames.length && yt?.storyboard) {
    try {
      const got = await youtubeStoryboardStills(yt.storyboard, yt.duration, { upright: short });
      streamLog(`${shortPost(url)}: stills from YouTube’s preview pictures${fromPlayer ? ' instead' : ''}: ${got.line}`);
      frames = got.frames;
    } catch (e) {
      streamLog(`${shortPost(url)}: YouTube’s preview pictures didn’t load: ${(e as Error).message}`);
    }
  }
  return { url, caption, handle, title: yt?.title ?? null, duration, frames, marks, photos: [], cover, avatar, items: null, oneVideo: true };
}

/** Stills from TikTok's or YouTube's own player, playing the video once, muted (a full-screen sheet). */
async function officialStills(video: OfficialVideo, o: { upright: boolean; rate: number }) {
  if (!officialTake) throw new Error('The app couldn’t open the player for stills. Try again.');
  const got = await officialTake(video, o);
  streamLog(`Stills from ${video.platform === 'tiktok' ? 'TikTok' : 'YouTube'}’s player: ${got.line}`);
  if (got.blank || !got.frames.length) {
    for (const s of [...got.frames, ...got.marks]) remove(s.uri);
    return { frames: [], marks: [], duration: got.duration };
  }
  return got;
}
