import { useEventListener } from 'expo';
import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useRouter } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoThumbnail } from 'expo-video';
import { Button, Input, Tabs, TextField } from 'heroui-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, useWindowDimensions, View, type HostInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { X } from '@/components/ui/icons';
import { ModalHeader } from '@/components/ui/modal-header';
import { CreatorAvatar } from '@/components/ui/avatar';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { AppText } from '@/components/ui/text';
import { PageReader } from '@/components/workout/page-reader';
import { discardShots, usePlayerStills, type PlayerShots } from '@/components/workout/player-stills';
import { SHOTS_RATE, TIKTOK_RATES } from '@/lib/player-shots';
import { StreamPlayer, type StreamPlayerHandle } from '@/components/workout/stream-player';
import { canImport, setAccount, useAccount, type Account } from '@/lib/account';
import { ApiError } from '@/lib/api';
import { uid } from '@/lib/id';
import { beginImport, beginStreamImport } from '@/lib/import-runner';
import { holdStills } from '@/lib/move-stills';
import { readItemVideos, thumbnails, UNREADABLE_VIDEO } from '@/lib/item-videos';
import { dropFile, keepFile } from '@/lib/local-files';
import { pickAvatar, postFromTexts, tiktokFromTexts, type PostData, type ShownAvatar, type YouTubePage } from '@/lib/post-data';
import { askVideo, describePost, describeTikTok, jpegFromWeb, keepPicture, profilePicture, readInstagramEmbed, readTikTokPage, readTikTokVideo, readYouTube, SAFARI, tiktokVideoHeaders, youtubeStoryboardStills, type TikTokRead } from '@/lib/post-info';
import {
  firstLink,
  instagramCaption,
  instagramHandle,
  instagramCode,
  instagramPageUrl,
  instagramPostIn,
  officialName,
  isTikTokShort,
  addressLine,
  decodeEntities,
  readInstagramShare,
  resolveTikTokShort,
  streamExpiry,
  streamFrameTimes,
  streamMarkTimes,
  streamSource,
  tiktokHandle,
  tiktokInfo,
  tiktokInfoPages,
  tiktokPlayerUrl,
  tiktokPost,
  youtubeId,
  youtubePostUrl,
  type InstagramPage,
  type OfficialVideo,
  type TikTokInfo,
  type TikTokMode,
  type StreamClip,
  type StreamCommand,
  type StreamMessage,
  type StreamSource,
} from '@/lib/stream';
import { shortPost, useStreamAddresses, useStreamLog, useTikTokVideos } from '@/lib/stream-video';
import type { SourceItem } from '@/lib/types';

/** A still from our own player as a JPEG file on the phone: what the server reads. */
async function jpeg(still: VideoThumbnail, compress: number): Promise<string> {
  const image = await ImageManipulator.manipulate(still).renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress })).uri;
}

/** Where a still really landed in the video (the frame it shows). */
const stillTime = (still: VideoThumbnail) => (Number.isFinite(still.actualTime) ? still.actualTime : still.requestedTime);

/** Longest the phone spends taking marks for finding the cuts: whatever it has by then is sent. */
const MARK_BUDGET_MS = 12_000;

/** A carousel's or photo post's pictures the server reads (it takes 20 at most). */
const MAX_PHOTOS = 20;

/** Longest TikTok's page is read in the background when the phone's own request got nothing from it. */
const READ_PAGE_MS = 25_000;

/** What TikTok told us so far, each detail from wherever it came first. */
const NO_TIKTOK: TikTokRead = { status: null, caption: null, handle: null, name: null, avatar: null, photos: null, cover: null, duration: null, preview: null, previewImage: null };
const fillTikTok = (have: TikTokRead | null, more: Partial<TikTokRead>): TikTokRead => {
  const out: TikTokRead = { ...NO_TIKTOK, ...(have ?? {}) };
  for (const [k, v] of Object.entries(more) as [keyof TikTokRead, never][]) if (out[k] == null && v != null) out[k] = v;
  return out;
};

/** Of two readings of a post's data, the one that says more: a carousel's pictures first, then the coach's picture. */
const morePost = (have: PostData | null, more: PostData): PostData => {
  if (!have) return more;
  const best = (more.items?.length ?? 0) > (have.items?.length ?? 0) ? more : have;
  const other = best === have ? more : have;
  return { ...best, video: best.video ?? other.video, caption: best.caption ?? other.caption, owner: best.owner?.avatar ? best.owner : (other.owner ?? best.owner) };
};

/** "an answer the page fetched (graphql/query)" for the log. */
const fromWhere = (from: string) => (/^https?:/.test(from) ? `an answer the page fetched (${from.replace(/^https?:\/\/[^/]+\//, '').split('?')[0]?.slice(0, 40)})` : from);

/** Deletes a temporary file; it's in the cache anyway, so a failure doesn't matter. */
const discard = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    // Left for the system to clear.
  }
};

/** "0:07.4" */
const fmt = (t: number) => {
  const tenths = Math.round(Math.max(0, t) * 10);
  const m = Math.floor(tenths / 600);
  return `${m}:${((tenths - m * 600) / 10).toFixed(1).padStart(4, '0')}`;
};

const HOW: Record<string, string> = {
  url: 'plain video address (our own player can stream it too)',
  blob: 'the page streams it itself (only the page can play it)',
  none: 'no video address yet',
  official: 'official player',
};

const STRIP_FRAMES = 10;

/** "Thu 14:05 (in 34 h)" */
const expiresAt = (until: Date | null) =>
  until ? `${until.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} (in ${Math.round((until.getTime() - Date.now()) / 3_600_000)} h)` : 'unknown';

type Clock = { t: number; d: number; paused: boolean };
type PageStatus = Clock & { ready: boolean; how: string | null; url: string | null };
const PAGE_EMPTY: PageStatus = { ready: false, how: null, url: null, t: 0, d: 0, paused: true };
const CLOCK_EMPTY: Clock = { t: 0, d: 0, paused: true };

/** What one load showed, for the copied results. */
type Facts = {
  share: string;
  cookies: boolean;
  tapAsked: boolean;
  login: string;
  started: string;
  caption: string;
  own: string;
  strip: string;
  expires: string;
  ownStill: boolean;
  /** TikTok's public embed info: caption, cover and author, without its player. */
  info: string;
  cover: string;
  /** TikTok's page, read on the phone. */
  ttPage: string;
  /** What the post's page and its embed page said about it (a carousel, the coach). */
  post: string;
  embed: string;
  /** YouTube's embed info and the video's page, read on the phone. */
  yt: string;
  /** Stills from snapshots of TikTok's or YouTube's own player. */
  shots: string;
  /** The address TikTok's player in our page plays from, and what it answers a plain request (no TikTok cookies). */
  ttFrame: string;
  /** TikTok's video in our own player with TikTok's visitor cookie (the cookie mode). */
  ttCookie: string;
};
const NO_FACTS: Facts = {
  share: 'not a share link',
  cookies: false,
  tapAsked: false,
  login: 'no',
  started: 'not yet',
  caption: 'not found',
  own: 'no plain address yet',
  strip: 'not made',
  expires: 'unknown',
  ownStill: false,
  info: 'not asked',
  cover: 'not shown',
  ttPage: 'not read',
  post: 'nothing yet',
  embed: 'not read',
  yt: 'not read',
  shots: 'not taken',
  ttFrame: 'not looked for',
  ttCookie: 'not tried',
};

/**
 * Test bench for streaming a post instead of keeping a copy on our server (plan: "Stream, don't store").
 * The post's own page loads in the background and starts its video without a tap; its stream address then plays in
 * our own native player, with a film strip, clip loop and stills. The page only shows when the site asks
 * about cookies or the video needs a tap. Temporary: the Streaming tab of Settings → Dev save workout.
 */
function StreamingTab() {
  const router = useRouter();
  const page = useRef<StreamPlayerHandle>(null);
  const [text, setText] = useState('');
  const [igPage, setIgPage] = useState<InstagramPage>('embed');
  // Our own player with TikTok's cookie, as workouts play a TikTok (Nick, Dec 5); the others are there to compare.
  const [ttMode, setTtMode] = useState<TikTokMode>('cookie');
  const [pageShown, setPageShown] = useState(false);
  const [source, setSource] = useState<StreamSource | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [status, setStatus] = useState<PageStatus>(PAGE_EMPTY);
  const [ownUrl, setOwnUrl] = useState<string | null>(null);
  /** What our own player sends with its requests for the video (TikTok's visitor cookie, in the cookie mode). */
  const [ownHeaders, setOwnHeaders] = useState<Record<string, string> | null>(null);
  /**
   * The cookie mode's TikTok: our own player opening it with TikTok's visitor cookie ('trying'), playing it,
   * or refused, when TikTok's own player loads instead ('failed'). TikTok's player never loads before that.
   */
  const [cookieRoute, setCookieRoute] = useState<'off' | 'trying' | 'playing' | 'failed'>('off');
  /** Our own player has drawn the video's first frame: the cover over it can go. */
  const [firstFrame, setFirstFrame] = useState(false);
  const [ownReady, setOwnReady] = useState(false);
  const [ownClock, setOwnClock] = useState<Clock>(CLOCK_EMPTY);
  const [view, setView] = useState<'page' | 'own'>('page');
  const [ask, setAsk] = useState<string | null>(null);
  const [pageVideo, setPageVideo] = useState(false);
  const [clip, setClip] = useState<StreamClip | null>(null);
  const [loop, setLoop] = useState(false);
  const [muted, setMuted] = useState(true);
  const [fill, setFill] = useState(false);
  /** How fast the video plays: our own player, or TikTok's through our helper inside it. */
  const [speed, setSpeed] = useState(1);
  /** How fast TikTok's player plays for its stills, to compare speeds. */
  const [stillsRate, setStillsRate] = useState<number>(SHOTS_RATE.tiktok);
  const [pageStill, setPageStill] = useState<string | null>(null);
  const [ownStill, setOwnStill] = useState<VideoThumbnail | null>(null);
  const [strip, setStrip] = useState<VideoThumbnail[]>([]);
  const [facts, setFacts] = useState<Facts>(NO_FACTS);
  const [ttInfo, setTtInfo] = useState<TikTokInfo | null>(null);
  const [log, setLog] = useState<string[]>([]);
  /** The post's own address, saved with the workout so it can find the video again. */
  const [postUrl, setPostUrl] = useState<string | null>(null);
  const [pageMeta, setPageMeta] = useState<{ title: string | null; description: string | null }>({ title: null, description: null });
  const [saving, setSaving] = useState<string | null>(null);
  /** What the post's page says about it (Instagram): a carousel's pictures and videos, the coach's picture. */
  const [pagePost, setPagePost] = useState<PostData | null>(null);
  /** The same from the post's public embed page, read on the phone. */
  const [embedPost, setEmbedPost] = useState<PostData | null>(null);
  /** Profile pictures the post's page shows. */
  const [shownAvatars, setShownAvatars] = useState<ShownAvatar[]>([]);
  /** What TikTok's page says about the post: caption, coach, a photo post's pictures. */
  const [ttPage, setTtPage] = useState<TikTokRead | null>(null);
  /** TikTok's page being read in the background, when the phone's own request got nothing from it. */
  const [readUrl, setReadUrl] = useState<string | null>(null);
  /** What YouTube says about the video: title, description, channel and its picture. */
  const [yt, setYt] = useState<YouTubePage | null>(null);
  /** Stills taken from TikTok's or YouTube's own player for this video, until Save as workout sends them. */
  const [taken, setTaken] = useState<PlayerShots | null>(null);
  const takenRef = useRef<PlayerShots | null>(null);
  /** A YouTube video's stills from its preview pictures, read at once when it loads (Save as workout sends them). */
  const [preview, setPreview] = useState<Preview | null>(null);
  const previewRef = useRef<Preview | null>(null);
  /** Where a YouTube video's stills come from: its preview pictures (at once), or snapshots of its player playing it. */
  const [ytStillsFrom, setYtStillsFrom] = useState<'preview' | 'player'>('preview');
  /** The box the post's page shows in: a still from the page is a snapshot of it. */
  const pageBox = useRef<HostInstance>(null);
  const stills = usePlayerStills();
  const account = useAccount((s) => s.account);

  const loadId = useRef(0);
  /** Instagram's embed page for the loaded post, read by the phone (or null when there's no post to read). */
  const embedRead = useRef<Promise<PostData | null> | null>(null);
  const loadAt = useRef(0);
  const played = useRef(false);
  const found = useRef(false);
  const readyKey = useRef('');
  const ownUrlRef = useRef<string | null>(null);
  /** The TikTok mode of the post loading now. */
  const modeRef = useRef<TikTokMode>('cookie');
  /** The address and visitor cookie the cookie mode opened, to see what TikTok answers should our player be refused. */
  const cookieTry = useRef<{ address: string; cookie: string } | null>(null);
  const tookOver = useRef<string | null>(null);
  const ownLast = useRef(0);
  const held = useRef(false);
  const postLine = useRef('');

  const own = useVideoPlayer(ownUrl ? { uri: ownUrl, ...(ownHeaders ? { headers: ownHeaders } : {}) } : null, (p) => {
    p.muted = true;
    p.loop = true;
    p.timeUpdateEventInterval = 0.05;
  });

  const add = (line: string) => setLog((l) => [`${new Date().toLocaleTimeString([], { hour12: false })}  ${line}`, ...l].slice(0, 80));
  const send = (c: StreamCommand) => page.current?.send(c);
  const note = (patch: Partial<Facts>) => setFacts((f) => ({ ...f, ...patch }));
  const generic = source?.driver === 'generic';
  const onOwn = view === 'own';
  /** The cookie mode is on our own player (opening it, or playing): TikTok's player isn't loaded. */
  const cookieOn = cookieRoute === 'trying' || cookieRoute === 'playing';
  const clock: Clock = onOwn ? ownClock : status;
  const tiktok = source?.platform === 'tiktok';
  const youtube = source?.platform === 'youtube';
  /** A video only TikTok's or YouTube's own player plays: its stills come from snapshots of that player. */
  const officialVideo: OfficialVideo | null =
    source?.platform === 'tiktok' && source.driver !== 'photos' ? { platform: 'tiktok', id: source.id } : source?.platform === 'youtube' ? { platform: 'youtube', id: source.id } : null;
  /** What the post is, from its page's data or else its embed page's: a carousel's pictures beat a bare mention. */
  const post = pagePost?.items ? pagePost : embedPost?.items ? embedPost : (pagePost ?? embedPost);
  /** A post of pictures (a photo post or, until each video can play on its own, a carousel): imported from its caption and photos. */
  const photoPost = tiktok ? source?.driver === 'photos' || !!ttPage?.photos?.length : !!post?.items?.length;
  const pictures = (tiktok ? (ttPage?.photos ?? []) : (post?.items ?? []).map((i) => i.image)).filter((u): u is string => !!u);
  const items: SourceItem[] | null = !photoPost ? null : tiktok ? pictures.map(() => ({ kind: 'photo' })) : (post?.items ?? []).map((i) => ({ kind: i.kind, d: i.d ?? null }));
  const coachHandle = tiktok
    ? (tiktokHandle(postUrl) ?? ttPage?.handle ?? ttInfo?.author ?? null)
    : youtube
      ? (yt?.handle ?? null)
      : (instagramHandle(pageMeta.description) ?? post?.owner?.handle ?? null);
  /** The coach's picture and where it was found: kept on the phone with the workout. */
  const coach: { url: string; from: string } | null = (() => {
    if (tiktok) return ttPage?.avatar ? { url: ttPage.avatar, from: 'TikTok’s page' } : null;
    if (youtube) return yt?.avatar ? { url: yt.avatar, from: 'YouTube’s page' } : null;
    if (pagePost?.owner?.avatar) return { url: pagePost.owner.avatar, from: 'the post’s page data' };
    const shown = pickAvatar(shownAvatars, coachHandle);
    if (shown) return { url: shown, from: 'the post’s page' };
    return embedPost?.owner?.avatar ? { url: embedPost.owner.avatar, from: 'the post’s embed page' } : null;
  })();

  // A post of pictures has no video to start: the page stops trying, and nothing asks for a tap.
  useEffect(() => {
    if (!photoPost || held.current) return;
    held.current = true;
    if (source?.driver === 'generic') page.current?.send({ type: 'hold' });
    setAsk(null);
    add(tiktok ? 'A photo post: it’s imported from its caption and photos' : `This post is ${describePost(post).replace(/, (no )?coach picture.*$/, '')}: Save as workout reads its videos one by one, and its photos`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoPost]);

  /**
   * Stills from TikTok's or YouTube's own player: it plays the video once, muted, full screen, while the
   * phone snapshots what it shows (see components/workout/player-stills).
   */
  const takeStills = async (video: OfficialVideo): Promise<PlayerShots | null> => {
    const name = officialName(video);
    // Ours waits: two players of the same video at once only slow each other down.
    send({ type: 'pause' });
    add(`Taking stills from ${name}’s player…`);
    const began = Date.now();
    try {
      const got = await stills.take(video, { upright: video.platform === 'tiktok' || !!postUrl?.includes('/shorts/'), rate: video.platform === 'tiktok' ? stillsRate : SHOTS_RATE.youtube });
      const secs = Math.round((Date.now() - began) / 1000);
      note({ shots: `${got.blank ? 'BLANK, ' : ''}${got.line}, in ${secs} s` });
      add(`Stills from ${name}’s player in ${secs} s: ${got.line}`);
      if (got.blank) add(`The stills look blank: iOS didn’t show the app ${name}’s video, so an import sends the caption only`);
      return got;
    } catch (e) {
      note({ shots: `failed: ${(e as Error).message}` });
      add(`No stills from ${name}’s player: ${(e as Error).message}`);
      return null;
    }
  };

  /** Takes the stills without importing, to see them: Save as workout then sends these. */
  const testStills = async () => {
    if (!officialVideo) return;
    const got = await takeStills(officialVideo);
    discardShots(takenRef.current);
    takenRef.current = got;
    setTaken(got);
  };

  /** Show the page to the person: only they can answer the site or tap its video. */
  const showPage = (why: string) => {
    setAsk(why);
    if (!onOwn) return;
    own.pause();
    setView('page');
  };

  const load = async (value: string, choice: InstagramPage = igPage, tt: TikTokMode = ttMode) => {
    const first = streamSource(value, choice, tt);
    if (!first) return add('No link found in that text');
    const id = ++loadId.current;
    setSource(null);
    setStatus(PAGE_EMPTY);
    ownUrlRef.current = null;
    tookOver.current = null;
    modeRef.current = tt;
    cookieTry.current = null;
    setCookieRoute('off');
    setFirstFrame(false);
    setOwnUrl(null);
    setOwnHeaders(null);
    setOwnReady(false);
    setOwnClock(CLOCK_EMPTY);
    setView('page');
    setAsk(null);
    setPageVideo(false);
    setClip(null);
    setLoop(false);
    setMuted(true);
    setFill(false);
    setSpeed(1);
    setPageStill(null);
    setOwnStill(null);
    setStrip([]);
    setTtInfo(null);
    setPostUrl(null);
    setPageMeta({ title: null, description: null });
    setPagePost(null);
    setEmbedPost(null);
    setShownAvatars([]);
    setTtPage(null);
    setReadUrl(null);
    setYt(null);
    dropPreview(previewRef.current);
    previewRef.current = null;
    setPreview(null);
    discardShots(takenRef.current);
    takenRef.current = null;
    setTaken(null);
    played.current = false;
    found.current = false;
    readyKey.current = '';
    held.current = false;
    postLine.current = '';
    embedRead.current = null;

    let next = first;
    let share = NO_FACTS.share;
    if (first.platform === 'instagram' && first.id === null) {
      add('Reading the share link…');
      const { post, line } = await readInstagramShare(first.url);
      if (id !== loadId.current) return;
      add(`The share link, read by the phone: ${line}`);
      if (post) {
        next = { platform: 'instagram', driver: 'generic', id: post.code, url: instagramPageUrl(post, choice) };
        share = `opened as ${post.kind} ${post.code} before loading (${line})`;
        add(`Share link opened as ${post.kind} ${post.code}`);
      } else {
        share = `couldn't read it first, loaded as it is (${line})`;
        add("Couldn't read the share link first, loading it as it is");
      }
    }
    const link = firstLink(value.trim());
    let videoPage: string | null = null;
    if (link && isTikTokShort(link)) {
      add('Reading the TikTok link…');
      const video = await resolveTikTokShort(link);
      if (id !== loadId.current) return;
      if (video) {
        videoPage = video.url;
        next =
          video.kind === 'photo'
            ? { platform: 'tiktok', driver: 'photos', id: video.id, url: video.url }
            : tt === 'page'
              ? { platform: 'tiktok', driver: 'generic', id: video.id, url: video.url }
              : tt === 'direct'
                ? { platform: 'tiktok', driver: 'generic', id: video.id, url: tiktokPlayerUrl(video.id) }
                : { platform: 'tiktok', driver: 'tiktok', id: video.id };
        share = `TikTok link opened as ${video.kind === 'photo' ? 'photo post' : 'video'} ${video.id} before loading`;
        add(`TikTok link opened as ${video.kind === 'photo' ? 'photo post' : 'video'} ${video.id}`);
      } else {
        share = "couldn't read the TikTok link first, loaded its page as it is";
        add("Couldn't read the TikTok link first, loading its page as it is");
      }
    }
    setFacts({ ...NO_FACTS, share });
    const code = next.platform === 'instagram' ? instagramCode(next.url) : null;
    const own =
      next.platform === 'instagram'
        ? code
          ? instagramPageUrl(code, 'post')
          : next.url
        : next.platform === 'tiktok'
          ? videoPage && tiktokPost(videoPage)
            ? videoPage
            : link && tiktokPost(link)
              ? (link.split(/[?#]/)[0] ?? link)
              : `https://www.tiktok.com/@/video/${next.id}`
          : next.platform === 'youtube'
            ? youtubePostUrl(next.id, link)
            : link;
    setPostUrl(own);
    loadAt.current = Date.now();
    // The cookie mode: our own player only, and TikTok's player only should TikTok refuse it.
    const withCookie = tt === 'cookie' && next.driver === 'tiktok';
    setCookieRoute(withCookie ? 'trying' : 'off');
    setSource(next);
    setLoadKey((k) => k + 1);
    const where =
      next.driver === 'tiktok'
        ? withCookie
          ? "our own player with TikTok's visitor cookie (TikTok's player only if TikTok refuses it)"
          : "TikTok's official player, in our page"
        : next.driver === 'youtube'
          ? "YouTube's official player"
          : next.platform === 'instagram'
            ? `its ${choice} page`
            : next.platform === 'tiktok' && next.url.includes('/player/v1/')
              ? "TikTok's player, opened directly"
              : 'its own page';
    add(
      next.driver === 'photos'
        ? 'This TikTok is a photo post: reading its pictures from TikTok’s page'
        : `Loading ${next.platform} through ${where}${pageShown && next.driver === 'generic' ? ', with its page showing' : ''}`,
    );
    if (next.platform === 'tiktok') {
      void checkTikTokInfo(id, next.id, [videoPage, link]);
      // The cookie mode reads TikTok's page once, for its video and what it says about the post.
      if (own && withCookie) void tryCookie(id, own);
      else if (own) void checkTikTokPage(id, own);
    }
    if (next.platform === 'youtube') void checkYouTube(id, next.id, link);
    if (code) embedRead.current = checkEmbed(id, code.code);
  };

  /** YouTube's embed info and the video's page, read by the phone: title, description, the channel and its picture. */
  const checkYouTube = async (id: number, video: string, link: string | null) => {
    const began = Date.now();
    const { page: read, line } = await readYouTube(video, link);
    if (id !== loadId.current) return;
    note({ yt: `${line}, ${Date.now() - began} ms` });
    add(`YouTube, read by the phone: ${line}`);
    if (read) setYt(read);
    if (read?.storyboard) void readPreview(id, read, link);
    else note({ strip: 'YouTube named no preview pictures' });
  };

  /** Stills at once from YouTube's preview pictures (its scrub bar's): no player has to play the video. */
  const readPreview = async (id: number, page: YouTubePage, link: string | null) => {
    if (!page.storyboard) return null;
    try {
      const got = await youtubeStoryboardStills(page.storyboard, page.duration, { upright: !!link?.includes('/shorts/') });
      if (id !== loadId.current) {
        dropPreview(got);
        return null;
      }
      dropPreview(previewRef.current);
      previewRef.current = got;
      setPreview(got);
      note({ strip: `preview pictures: ${got.line}` });
      add(`Stills from YouTube’s preview pictures: ${got.line}`);
      return got;
    } catch (e) {
      if (id === loadId.current) {
        note({ strip: `preview pictures failed: ${(e as Error).message}` });
        add(`YouTube’s preview pictures didn’t load: ${(e as Error).message}`);
      }
      return null;
    }
  };

  /** TikTok's page, read by the phone the way a link preview reads it: caption, coach's picture, a photo post's pictures. */
  const checkTikTokPage = async (id: number, url: string) => {
    const began = Date.now();
    const { page: read, line } = await readTikTokPage(url);
    if (id !== loadId.current) return;
    note({ ttPage: `read by the phone: ${line}, ${Date.now() - began} ms` });
    add(`TikTok’s page, read by the phone: ${line}`);
    if (read) setTtPage((p) => fillTikTok(p, read));
    if (read?.caption || read?.photos) return;
    // Nothing to make a workout from: read it in the background as a browser would.
    setReadUrl(url);
    add('Reading TikTok’s page in the background instead…');
  };

  /** The post's public embed page, read by the phone: a carousel's pictures and the coach's picture, should the post's own page not give them. */
  const checkEmbed = async (id: number, code: string): Promise<PostData | null> => {
    const began = Date.now();
    const { data, line } = await readInstagramEmbed(code);
    if (id !== loadId.current) return null;
    note({ embed: `${line}, ${Date.now() - began} ms` });
    add(`The post’s embed page, read by the phone: ${line}`);
    if (data) setEmbedPost(data);
    return data;
  };

  /**
   * The post's page asks for a login: Instagram stops showing posts to people who aren't signed in after a
   * number of views. Its embed page, which Instagram serves to other sites without a login, may still have
   * the post: a single video plays in our own player from the address it names, and a carousel imports from
   * it. Only when it has nothing does the page show, for the person to see.
   */
  const onLogin = (url: string) => {
    if (facts.login !== NO_FACTS.login) return;
    note({ login: `shown, at ${addressLine(url)}` });
    add(`${source?.platform === 'instagram' ? 'Instagram' : 'The site'} showed its login page instead of the post: ${addressLine(url)}`);
    void afterLogin(loadId.current, url);
  };

  const afterLogin = async (id: number, url: string) => {
    let read = embedRead.current;
    if (!read) {
      // A share link that went straight to the login page may still name its post (`next`).
      const post = instagramPostIn(url);
      if (post) {
        setPostUrl(instagramPageUrl(post, 'post'));
        read = embedRead.current = checkEmbed(id, post.code);
      }
    }
    if (!read) {
      add('Nothing says which post it is, so there’s no embed page to try');
      return showPage('Instagram showed its login page instead of the post.');
    }
    add('Trying the post’s embed page instead…');
    const data = await read;
    if (id !== loadId.current) return;
    const videos = data?.items?.filter((i) => i.kind === 'video' && i.video).length ?? 0;
    if (data?.video && !data.items) {
      if (ownUrlRef.current) return;
      add('The post’s embed page names its video: opening that in our own player instead');
      return openOwn(data.video);
    }
    if (data?.items?.length) {
      const what = data.items.length > 1 ? 'the carousel' : 'the post';
      return add(`The post’s embed page has ${what}${videos ? ` and the addresses of its ${videos === 1 ? 'video' : `${videos} videos`}` : ''}: Save as workout reads it from there`);
    }
    showPage('Instagram showed its login page instead of the post.');
  };

  /** What TikTok's page says when it's read in the background. */
  const onReader = (m: StreamMessage) => {
    if (m.type === 'data') {
      const found = tiktokFromTexts(m.texts);
      if (!found) return add(`TikTok’s page in the background sent data we couldn’t read (${fromWhere(m.from)})`);
      setTtPage((p) => fillTikTok(p, found));
      note({ ttPage: `read in the background: ${describeTikTok(found)}` });
      add(`TikTok’s page in the background: ${describeTikTok(found)}`);
      if (found.caption || found.photos) setReadUrl(null);
    } else if (m.type === 'meta') {
      setTtPage((p) => fillTikTok(p, { preview: m.description, previewImage: m.image ?? null }));
      if (m.description) add(`TikTok’s page in the background has a preview caption (${m.description.length} characters)`);
    } else if (m.type === 'log' || m.type === 'error') add(`TikTok’s page in the background: ${m.message}`);
  };

  useEffect(() => {
    if (!readUrl) return;
    const timer = setTimeout(() => {
      setReadUrl(null);
      add('Stopped reading TikTok’s page in the background');
    }, READ_PAGE_MS);
    return () => clearTimeout(timer);
  }, [readUrl]);

  /** TikTok's public embed info: the caption and cover image an import and a card could use without TikTok's video. */
  const checkTikTokInfo = async (id: number, video: string, links: (string | null)[]) => {
    const began = Date.now();
    const { info, tried } = await tiktokInfo(tiktokInfoPages(video, links));
    if (id !== loadId.current) return;
    const ms = Date.now() - began;
    if (!info) {
      note({ info: `no answer (${tried.join('; ')})` });
      return add(`TikTok's embed info gave nothing: ${tried.join('; ')}`);
    }
    setTtInfo(info);
    const caption = info.caption ? `caption ${info.caption.length} characters` : 'no caption';
    const cover = info.cover ? `cover ${info.coverWidth ?? '?'}×${info.coverHeight ?? '?'} until ${expiresAt(streamExpiry(info.cover))}` : 'no cover';
    note({ info: `${caption}, ${cover}, by ${info.author ?? 'unknown'}, ${ms} ms, from ${info.page}` });
    add(`TikTok's embed info answered in ${ms} ms: ${caption}, ${cover}, by ${info.author ?? 'unknown'}`);
    if (tried.length > 1) add(`Embed info tried first: ${tried.slice(0, -1).join('; ')}`);
    if (info.caption) add(`Embed caption: ${info.caption.slice(0, 90)}${info.caption.length > 90 ? '…' : ''}`);
  };

  /** The page plays a plain address: open the same address in our own player (with these headers, if any). */
  const openOwn = (url: string, headers?: Record<string, string>) => {
    ownUrlRef.current = url;
    setOwnHeaders(headers ?? null);
    setOwnUrl(url);
    const expires = expiresAt(streamExpiry(url));
    note({ own: 'loading', expires });
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      // Logged without the host.
    }
    add(`Opening the same address in our own player${host ? ` (${host})` : ''}. It works until ${expires}`);
  };

  /**
   * What TikTok's video address answers a plain request from the phone, with no TikTok cookies at all: whether
   * the address alone is enough, or TikTok wants its own session too (then our own player can't stream it).
   */
  const checkAddress = async (id: number, url: string) => {
    try {
      const r = await fetch(url, { headers: { Range: 'bytes=0-1' }, credentials: 'omit' });
      if (id !== loadId.current) return;
      const type = r.headers.get('content-type');
      const line = `${r.status}${type ? `, ${type}` : ''}`;
      setFacts((f) => ({ ...f, ttFrame: `${f.ttFrame}; a plain request got ${line}` }));
      add(`TikTok’s video address answered a plain request from the phone (no TikTok cookies): ${line}`);
    } catch (e) {
      if (id !== loadId.current) return;
      setFacts((f) => ({ ...f, ttFrame: `${f.ttFrame}; a plain request failed` }));
      add(`TikTok’s video address didn’t answer a plain request from the phone: ${(e as Error).message}`);
    }
  };

  /**
   * TikTok's video in our own player with TikTok's visitor cookie (the cookie mode, Streaming test only):
   * TikTok's player doesn't load at all. The phone reads the video's TikTok page once, as a new visitor,
   * for what a link preview shows (caption, cover, coach) and for the video's address and the visitor
   * cookie TikTok's video server wants with it, and our own player opens it straight away, the cover
   * showing until its first frame. Nothing is kept. TikTok's own player loads only if this fails.
   */
  const tryCookie = async (id: number, url: string) => {
    const began = Date.now();
    const video = await readTikTokVideo(url);
    if (id !== loadId.current) return;
    const ms = Date.now() - began;
    note({ ttPage: `read by the phone: ${video.pageLine}, ${ms} ms` });
    add(`TikTok’s page, read by the phone in ${ms} ms: ${video.line}`);
    const read = video.page;
    if (read) setTtPage((p) => fillTikTok(p, read));
    if (!read?.caption && !read?.photos) {
      // Nothing to make a workout from: read it in the background as a browser would.
      setReadUrl(url);
      add('Reading TikTok’s page in the background for its caption…');
    }
    if (!video.address || !video.cookie) {
      note({ ttCookie: `nothing to try (${video.line}), so TikTok’s player loaded` });
      add(`${video.address ? 'TikTok’s page set no visitor cookie' : 'TikTok’s page named no video address'}: loading TikTok’s player instead`);
      return setCookieRoute('failed');
    }
    cookieTry.current = { address: video.address, cookie: video.cookie };
    note({ ttCookie: `page read in ${ms} ms` });
    openOwn(video.address, tiktokVideoHeaders(video.cookie));
  };

  /** Our own player was refused even with the cookie: what TikTok's video server answers each way, for the results. */
  const askWhyRefused = async (id: number) => {
    const tried = cookieTry.current;
    if (!tried) return;
    const ways: { name: string; headers: Record<string, string> }[] = [
      { name: 'no cookie', headers: { 'User-Agent': SAFARI } },
      { name: 'its cookie', headers: { 'User-Agent': SAFARI, Cookie: tried.cookie } },
      { name: 'its cookie and TikTok as the referring page', headers: tiktokVideoHeaders(tried.cookie) },
    ];
    const answers: string[] = [];
    for (const w of ways) {
      const a = await askVideo(tried.address, w.headers);
      if (id !== loadId.current) return;
      answers.push(`${w.name} ${a.line}`);
    }
    setFacts((f) => ({ ...f, ttCookie: `${f.ttCookie}; TikTok’s video server answered the phone: ${answers.join(', ')}` }));
    add(`TikTok’s video server answered the phone: ${answers.join('; ')}`);
  };

  /** An address TikTok's player in our page plays from: tried in our own player, as Instagram's is. */
  const onFrameVideo = (url: string, how: string) => {
    // The cookie mode opens the page's own address instead, with its cookie.
    if (modeRef.current === 'cookie') return add(`TikTok’s player in our page plays from ${url ? url.slice(0, 48) : 'no address'} (${how})`);
    if (!url) {
      if (!ownUrlRef.current) note({ ttFrame: 'no address found in 20 s' });
      return add('TikTok’s player in our page showed no video address in 20 s');
    }
    let host = url.slice(0, 40);
    try {
      host = new URL(url).hostname;
    } catch {
      // Logged as it is.
    }
    const session = url.includes('tt_chain_token') ? ', and the address asks for TikTok’s session cookie' : '';
    if (!/^https?:/i.test(url)) {
      if (!ownUrlRef.current) note({ ttFrame: `${how} (${url.slice(0, 5)}), no plain address` });
      return add(`TikTok’s player in our page plays its video from a ${url.slice(0, url.indexOf(':'))} address (${how}): no other player can open that`);
    }
    if (ownUrlRef.current) return add(`TikTok’s player in our page also has ${host} (${how})${session}`);
    note({ ttFrame: `${host}, ${how}${session}` });
    add(`TikTok’s player in our page plays from ${host} (${how})${session}. Trying the same address in our own player, as for a reel`);
    openOwn(url);
    void checkAddress(loadId.current, url);
  };

  const makeStrip = async (range: StreamClip | null) => {
    const id = loadId.current;
    const d = own.duration || status.d;
    if (!d) return add('Film strip: the video has no length yet');
    const from = range ? range.start : 0;
    const to = range ? range.end : d;
    const times = Array.from({ length: STRIP_FRAMES }, (_, i) => from + ((to - from) * (i + 0.5)) / STRIP_FRAMES);
    const began = Date.now();
    try {
      const frames = await own.generateThumbnailsAsync(times, { maxWidth: 120 });
      if (id !== loadId.current) return;
      const ms = Date.now() - began;
      setStrip(frames);
      note({ strip: `${frames.length} frames in ${ms} ms` });
      add(`Film strip from our own player: ${frames.length} frames in ${ms} ms${range ? ', across the clip' : ''}`);
    } catch (e) {
      if (id !== loadId.current) return;
      note({ strip: `failed: ${(e as Error).message}` });
      add(`Film strip failed: ${(e as Error).message}`);
    }
  };

  const switchTo = (next: 'page' | 'own') => {
    if (next === view) return;
    if (next === 'own') {
      send({ type: 'pause' });
      own.currentTime = clip && loop ? clip.start : status.t;
      own.muted = muted;
      own.playbackRate = speed;
      own.play();
    } else {
      own.pause();
      send({ type: 'seek', t: ownClock.t });
      send({ type: 'play' });
    }
    setView(next);
    add(next === 'own' ? 'Watching in our own player (the page is paused behind it)' : 'Watching the page');
  };

  useEventListener(own, 'statusChange', ({ status: state, error }) => {
    const url = ownUrlRef.current;
    if (!url) return;
    if (state === 'error') {
      note({ own: `failed: ${error?.message ?? 'no reason given'}` });
      add(`Our own player couldn't play it: ${error?.message ?? 'no reason given'}`);
      if (source?.driver === 'tiktok' && modeRef.current === 'cookie') {
        setFacts((f) => ({ ...f, ttCookie: `${f.ttCookie}; our player refused (${error?.message ?? 'no reason given'}), so TikTok’s player loaded` }));
        add('TikTok refused our own player even with its visitor cookie: loading TikTok’s player instead');
        setCookieRoute('failed');
        void askWhyRefused(loadId.current);
      } else if (source?.driver === 'tiktok') add('So TikTok’s video plays only in TikTok’s player: Save as workout takes stills from that player');
      if (onOwn) {
        setView('page');
        send({ type: 'play' });
      }
      // The page can still play it: show only its video, under our controls, as our own player would look.
      if (!pageShown && generic) {
        setPageVideo(true);
        setFill(true);
        send({ type: 'fill', on: true });
        send({ type: 'play' });
        add("Showing the page's own video under our controls instead");
      }
      return;
    }
    if (state !== 'readyToPlay' || tookOver.current === url) return;
    tookOver.current = url;
    setOwnReady(true);
    add(`Our own player opened it${own.duration ? `, ${fmt(own.duration)} long` : ''}`);
    if (source?.driver === 'tiktok') add('TikTok’s video plays in our own player, as a reel does: its stills come from our own player at once');
    if (source?.driver === 'tiktok' && modeRef.current === 'cookie') {
      const secs = ((Date.now() - loadAt.current) / 1000).toFixed(1);
      setFacts((f) => ({ ...f, ttCookie: `${f.ttCookie}, our player ready ${secs} s after loading` }));
      setCookieRoute('playing');
    }
    // Whatever the page needed from the person (cookies, a tap) is done once the video plays here.
    if (!pageShown && (generic || source?.driver === 'tiktok')) {
      setAsk(null);
      switchTo('own');
    }
    void makeStrip(null);
  });
  useEventListener(own, 'playingChange', ({ isPlaying }) => {
    setOwnClock((c) => ({ ...c, paused: !isPlaying }));
    if (isPlaying && ownUrlRef.current) note({ own: 'plays' });
  });
  useEventListener(own, 'timeUpdate', ({ currentTime }) => {
    if (onOwn && loop && clip && (currentTime >= clip.end - 0.03 || currentTime < clip.start - 0.5)) own.currentTime = clip.start;
    const now = Date.now();
    if (now - ownLast.current < 200) return;
    ownLast.current = now;
    setOwnClock((c) => ({ ...c, t: currentTime, d: own.duration || c.d }));
  });

  const onMessage = (m: StreamMessage) => {
    switch (m.type) {
      case 'time':
        return setStatus((s) => ({ ...s, t: m.t, d: m.d || s.d, paused: m.paused }));
      case 'ready': {
        setStatus((s) => ({ ...s, ready: true, how: m.src, url: m.url ?? s.url, d: m.d || s.d }));
        const key = `${m.src}|${m.d ? 'd' : '-'}|${m.w ?? 0}`;
        if (!found.current) {
          found.current = true;
          const secs = ((Date.now() - loadAt.current) / 1000).toFixed(1);
          const how = pageShown || !generic ? 'with the page showing' : facts.tapAsked ? 'after your tap' : facts.cookies ? 'by itself after the cookie question' : 'by itself';
          note({ started: `${how}, video found ${secs} s after loading` });
          add(`Video found ${how}, ${secs} s after loading`);
        }
        if (key !== readyKey.current) {
          readyKey.current = key;
          add(`Ready: ${HOW[m.src] ?? m.src}${m.d ? `, ${fmt(m.d)} long` : ''}${m.w ? `, ${m.w}×${m.h}` : ''}`);
        }
        if (m.src === 'url' && m.url && !ownUrlRef.current) openOwn(m.url);
        if (m.src === 'blob' && !pageShown && generic && !ask) showPage('This site streams the video in pieces, so only its page can play it.');
        return;
      }
      case 'event': {
        // Every loop seeks, waits and plays again: only the first 'playing' is news.
        if (m.name === 'seeked' || m.name === 'waiting' || (m.name === 'playing' && played.current)) return;
        if (m.name === 'playing') played.current = true;
        return add(`Page video: ${m.name}${m.t != null ? ` at ${fmt(m.t)}` : ''}`);
      }
      case 'still':
        setPageStill(m.data);
        return add(`Still taken from the page at ${fmt(m.t)}`);
      case 'consent':
        if (m.showing) {
          note({ cookies: true });
          showPage('The site is asking about cookies. Answer it in the page below; it should only ask once.');
          return add('The site asked about cookies: showing the page so you can answer');
        }
        if (ask?.includes('cookies')) setAsk(null);
        return add('Cookie question answered');
      case 'login':
        return onLogin(m.url);
      case 'needs-tap': {
        // A post of pictures has nothing to start, and a login page has nothing to tap.
        if (photoPost || facts.login !== NO_FACTS.login) return;
        // The post's data names its video: our own player can open it without the page playing it.
        const named = post?.video;
        if (named && !ownUrlRef.current) {
          add('Couldn’t start it without a tap, but the post’s data names its video: opening that in our own player');
          return openOwn(named);
        }
        note({ tapAsked: true });
        showPage('Tap the video in the page once to start it.');
        return add("Couldn't start it without a tap: showing the page so you can tap it");
      }
      case 'data': {
        if (source?.platform === 'tiktok') return onReader(m);
        const code = (postUrl ? instagramCode(postUrl)?.code : null) ?? (source?.platform === 'instagram' ? source.id : null);
        const read = postFromTexts(m.texts, code);
        if (!read) return;
        setPagePost((p) => morePost(p, read));
        const line = describePost(read);
        if (line === postLine.current) return;
        postLine.current = line;
        note({ post: `${line}, from ${fromWhere(m.from)}` });
        return add(`The post’s page has its data (${fromWhere(m.from)}): ${line}`);
      }
      case 'avatars':
        setShownAvatars(m.list);
        return add(`The post’s page shows ${m.list.length === 1 ? 'a profile picture' : `${m.list.length} profile pictures`}: ${m.list.map((a) => a.alt).join('; ').slice(0, 160)}`);
      case 'page': {
        const path = m.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0] ?? '';
        if (/^\/(accounts\/login|challenge)/.test(path)) return onLogin(m.url);
        const post = instagramCode(m.url);
        if (source?.platform === 'instagram' && source.id === null && post) {
          setPostUrl(instagramPageUrl(post, 'post'));
          note({ share: `led to ${post.kind} ${post.code} in the page` });
          return add(`The share link led to ${post.kind} ${post.code}`);
        }
        return;
      }
      case 'meta': {
        // Instagram's page escapes its description twice: the page hands over "&#34;" where a quote mark goes.
        const description = m.description ? decodeEntities(m.description) : m.description;
        const title = m.title ? decodeEntities(m.title) : m.title;
        if (source?.platform === 'tiktok') setTtPage((p) => fillTikTok(p, { preview: description, previewImage: m.image ?? null }));
        setPageMeta({ title, description });
        note({ caption: description ? `found, ${description.length} characters` : 'not found' });
        return add(description ? `Caption: ${description.slice(0, 90)}${description.length > 90 ? '…' : ''}` : 'No caption on the page');
      }
      case 'frame-video':
        return onFrameVideo(m.url, m.how);
      case 'error':
        return add(`Problem: ${m.message}`);
      case 'log':
        // The page answers a cookie question by itself (declining the optional ones).
        if (m.message.startsWith('Answered the cookie question')) note({ cookies: true });
        return add(m.message);
    }
  };

  const play = () => (onOwn ? own.play() : send({ type: 'play' }));
  const pause = () => (onOwn ? own.pause() : send({ type: 'pause' }));
  const seek = (t: number) => {
    if (onOwn) own.currentTime = t;
    else send({ type: 'seek', t });
  };

  const setStart = () => {
    const next = { start: clock.t, end: clip && clip.end > clock.t + 0.5 ? clip.end : Math.min(clock.d || clock.t + 3, clock.t + 3) };
    setClip(next);
    if (loop) send({ type: 'clip', clip: next, loop: true });
  };
  const setEnd = () => {
    if (!clip || clock.t <= clip.start + 0.5) return add('Set the start first, then play past it');
    const next = { ...clip, end: clock.t };
    setClip(next);
    if (loop) send({ type: 'clip', clip: next, loop: true });
  };
  const toggleLoop = () => {
    const on = !loop;
    setLoop(on);
    send({ type: 'clip', clip: on ? clip : null, loop: on });
    if (!on || !clip) return;
    if (onOwn) {
      own.currentTime = clip.start;
      own.play();
    } else send({ type: 'play' });
  };

  /** A still of what the page shows: the page's own (a reel's), or a snapshot of the box (YouTube's or TikTok's player). */
  const pageStillNow = async () => {
    if (!officialVideo) return send({ type: 'still' });
    try {
      const uri = await captureRef(pageBox, { format: 'jpg', quality: 0.8, result: 'tmpfile' });
      setPageStill(uri.startsWith('file://') ? uri : `file://${uri}`);
      add(`Still from ${officialName(officialVideo)}’s player at ${fmt(status.t)}: a snapshot of the page`);
    } catch (e) {
      add(`No still from ${officialName(officialVideo)}’s player: ${(e as Error).message}`);
    }
  };

  const ownStillNow = async () => {
    try {
      const [frame] = await own.generateThumbnailsAsync([own.currentTime], { maxWidth: 360 });
      setOwnStill(frame ?? null);
      note({ ownStill: !!frame });
      add(frame ? `Still from our own player at ${fmt(own.currentTime)}` : 'Our own player made no still');
    } catch (e) {
      add(`Our own player couldn't make a still: ${(e as Error).message}`);
    }
  };

  /** Out of conversions: the paywall for a free account, packs for a subscriber (as on the import screen). */
  const getMore = (a: Account | null) => router.push(a && a.plan !== 'free' ? '/credits' : { pathname: '/paywall', params: { reason: 'limit' } });

  /**
   * Makes a workout of the post the way an import does, without keeping its video: the server gets the
   * caption and stills from our own player (TikTok and YouTube: their caption, and stills from snapshots
   * of their own players; a post of pictures: its photos), and the workout streams the post. The cover,
   * the coach's picture and one still per move are kept on the phone. Then the usual import progress and
   * review screen take over.
   */
  const saveAsWorkout = async () => {
    if (!source || !postUrl || saving) return;
    if (!canImport(account)) return getMore(account);
    const frames: { uri: string; t: number }[] = [];
    const marks: { uri: string; t: number }[] = [];
    const photos: { uri: string }[] = [];
    let cover: string | null = null;
    let avatar: string | null = null;
    /** The stills went on to wait for the moves' clips (lib/move-stills). */
    let handedOver = false;
    try {
      let caption: string | null;
      let title: string | null = null;
      let handle = coachHandle;
      let duration: number | null = null;
      let tt = ttPage;
      let yv = yt;
      const ytId = youtube ? youtubeId(postUrl) : null;
      /** Stills from TikTok's or YouTube's own player: the ones taken already for this video, or a take now. */
      const playerStills = async () => {
        if (!officialVideo) return;
        let got = takenRef.current;
        takenRef.current = null;
        setTaken(null);
        if (!got) {
          setSaving('Taking stills…');
          got = await takeStills(officialVideo);
        }
        if (!got || got.blank || !got.frames.length) {
          discardShots(got);
          add('No stills to send: the import reads the caption only');
          return;
        }
        // Handed over: sent with the import, then deleted with its other files.
        frames.push(...got.frames);
        marks.push(...got.marks);
        if (got.duration) duration = Math.round(got.duration * 100) / 100;
      };
      if (tiktok) {
        setSaving('Reading the caption…');
        if (!ttInfo?.caption && !tt?.caption && !tt?.photos) {
          // Nothing from TikTok yet: its page once more, as a link preview reads it.
          const { page: read, line } = await readTikTokPage(postUrl);
          add(`TikTok’s page for the import: ${line}`);
          if (read) {
            tt = fillTikTok(tt, read);
            setTtPage(tt);
          }
        }
        caption = ttInfo?.caption ?? tt?.caption ?? tt?.preview ?? pageMeta.description;
        handle = tiktokHandle(postUrl) ?? tt?.handle ?? ttInfo?.author ?? null;
      } else if (youtube) {
        setSaving('Reading the description…');
        if (!yv?.title && !yv?.description && ytId) {
          // Nothing from YouTube yet: once more, as a link preview reads it.
          const { page: read, line } = await readYouTube(ytId, postUrl);
          add(`YouTube for the import: ${line}`);
          if (read) {
            yv = read;
            setYt(read);
          }
        }
        caption = [yv?.title, yv?.description].filter(Boolean).join('\n\n') || null;
        title = yv?.title ?? null;
        handle = yv?.handle ?? null;
      } else {
        // The post's own caption (from its page's data or its embed page) is whole; the page's preview text
        // wraps it in counts and the handle, and may cut it short. The preview only when there's nothing else.
        caption = post?.caption ?? instagramCaption(pageMeta.description) ?? null;
        title = pageMeta.title;
        add(`Caption for the import: ${caption ? `${caption.length} characters, from ${post?.caption ? 'the post’s data' : 'the page’s preview text'}` : 'none'}`);
      }
      // A post of pictures or a carousel: its photos, read once for the import (the first picture stays, as the
      // cover), and a carousel's videos read one after another, each move's clip later playing from its own.
      const shots = tiktok ? (tt?.photos ?? []) : pictures;
      const ofPictures = tiktok ? source.driver === 'photos' || shots.length > 0 : photoPost;
      let kinds: SourceItem[] | null = !ofPictures ? null : tiktok ? shots.map(() => ({ kind: 'photo' })) : items;
      let itemStarts: number[] = [];
      let photoUrls = shots;
      const videos = !tiktok && ofPictures ? (post?.items ?? []).flatMap((it, i) => (it.kind === 'video' && it.video ? [{ item: i, uri: it.video, alts: it.videos?.slice(1) }] : [])) : [];
      /** Each carousel video's address that opened here, for the workout to play. */
      let openedItems: Map<number, string> | null = null;
      if (ofPictures) {
        if (!shots.length) throw new Error('The post’s photos aren’t known yet: wait a moment and try again');
        if (videos.length && post?.items) {
          setSaving('Reading the carousel’s videos…');
          const began = Date.now();
          const read = await readItemVideos(videos, jpeg, add, MARK_BUDGET_MS);
          openedItems = read.opened;
          frames.push(...read.frames);
          marks.push(...read.marks);
          itemStarts = read.starts;
          duration = read.total ? Math.round(read.total * 100) / 100 : null;
          kinds = post.items.map((_, i) => (read.durations.has(i) ? { kind: 'video', d: Math.round(read.durations.get(i)! * 1000) / 1000 } : { kind: 'photo' }));
          // The photos go as photos; a video that didn't open goes as its cover picture.
          photoUrls = post.items.flatMap((it, i) => (read.durations.has(i) || !it.image ? [] : [it.image]));
          add(`Read ${read.durations.size} of ${videos.length} videos (${fmt(read.total)} in all): ${read.frames.length} stills and ${read.marks.length} marks in ${Date.now() - began} ms`);
        }
        if (photoUrls.length) {
          setSaving('Reading the photos…');
          const began = Date.now();
          for (const url of photoUrls.slice(0, MAX_PHOTOS)) {
            try {
              photos.push({ uri: await jpegFromWeb(url, 512) });
            } catch (e) {
              add(`A photo didn’t load: ${(e as Error).message}`);
            }
          }
          add(`Read ${photos.length} of ${Math.min(photoUrls.length, MAX_PHOTOS)} photos for the import in ${Date.now() - began} ms`);
        }
        if (!photos.length && !frames.length && !caption) throw new Error('The post’s photos didn’t load');
        try {
          cover = await keepPicture(shots[0]!, 'covers', 720);
        } catch (e) {
          add(`The cover didn’t save: ${(e as Error).message}`);
        }
      } else if (youtube) {
        duration = status.d || yv?.duration || null;
        // A Short's cover comes wide, with black bars either side: only the middle is kept.
        const image = yv?.cover ?? (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null);
        if (image) {
          try {
            cover = await keepPicture(image, 'covers', 720, /\/shorts\//.test(postUrl));
          } catch (e) {
            add(`YouTube’s cover didn’t save: ${(e as Error).message}`);
          }
        }
        // Its preview pictures first, read at once (when it loaded, or now); else its player plays it for snapshots.
        let pics = ytStillsFrom === 'preview' ? previewRef.current : null;
        if (ytStillsFrom === 'preview' && !pics?.frames.length && yv?.storyboard) {
          setSaving('Reading the preview pictures…');
          pics = await readPreview(loadId.current, yv, postUrl);
        }
        if (pics?.frames.length) {
          // Handed over: sent with the import, then deleted with its other files.
          previewRef.current = null;
          setPreview(null);
          frames.push(...pics.frames);
          add(`Sending ${pics.frames.length} stills from YouTube’s preview pictures`);
        } else {
          if (ytStillsFrom === 'preview') add('No preview pictures from YouTube: its player plays the video for stills instead');
          await playerStills();
        }
        if (!caption && !frames.length) throw new Error('YouTube gave no title or description, and its player no stills');
      } else if (tiktok && !ownReady) {
        duration = status.d || tt?.duration || null;
        const image = ttInfo?.cover ?? tt?.cover ?? tt?.previewImage ?? null;
        if (image) {
          try {
            cover = await keepPicture(image, 'covers', 720);
          } catch (e) {
            add(`TikTok’s cover didn’t save: ${(e as Error).message}`);
          }
        }
        await playerStills();
        if (!caption && !frames.length) throw new Error('TikTok gave no caption, and its player no stills');
      } else {
        // A reel, or a TikTok our own player plays: its stills come from our own player at once.
        if (!ownReady) throw new Error('Wait until our own player has the video');
        if (tiktok) {
          discardShots(takenRef.current);
          takenRef.current = null;
          setTaken(null);
        }
        duration = own.duration || status.d || null;
        if (!duration) throw new Error('The video has no length yet');
        setSaving('Taking stills…');
        const began = Date.now();
        let stills: VideoThumbnail[];
        try {
          stills = await thumbnails(own, streamFrameTimes(duration), { maxWidth: 512 });
        } catch (e) {
          add(`The stills didn’t come, even after trying again: ${(e as Error).message}`);
          throw new Error(UNREADABLE_VIDEO);
        }
        for (const still of stills) frames.push({ uri: await jpeg(still, 0.7), t: Math.round(stillTime(still) * 10) / 10 });
        add(`Took ${frames.length} stills for the import in ${Date.now() - began} ms`);
        // Marks: tiny stills four times a second, only for the server to find the camera cuts in, which
        // clip edges then snap to (as for a downloaded video). Never more than the time budget allows.
        setSaving('Finding the camera cuts…');
        const markBegan = Date.now();
        const wanted = streamMarkTimes(duration);
        try {
          for (let i = 0; i < wanted.length && Date.now() - markBegan < MARK_BUDGET_MS; i += 40) {
            const batch = await thumbnails(own, wanted.slice(i, i + 40), { maxWidth: 64 });
            const files = await Promise.all(batch.map((m) => jpeg(m, 0.5)));
            batch.forEach((m, k) => marks.push({ uri: files[k]!, t: Math.round(stillTime(m) * 1000) / 1000 }));
          }
        } catch (e) {
          // Marks only help clip edges land on camera cuts: the import goes on with what it has.
          add(`Stopped taking marks: ${(e as Error).message}`);
        }
        add(`Took ${marks.length} of ${wanted.length} marks for finding the camera cuts in ${Date.now() - markBegan} ms`);
        try {
          const [big] = await thumbnails(own, [Math.min(1.5, duration / 2)], { maxWidth: 720 });
          if (big) cover = await keepFile(await jpeg(big, 0.8), 'covers', `${uid()}.jpg`);
        } catch (e) {
          add(`The cover didn’t come from our own player, using the first still: ${(e as Error).message}`);
          if (frames[0]) cover = await keepFile(frames[0].uri, 'covers', `${uid()}.jpg`).catch(() => null);
        }
      }
      // The coach's picture, kept on the phone with the workout: their initials show without it.
      setSaving('Getting the coach’s picture…');
      let picture = tiktok ? (tt?.avatar ?? null) : youtube ? (yv?.avatar ?? null) : (coach?.url ?? null);
      let from = tiktok ? 'TikTok’s page' : youtube ? 'YouTube’s page' : (coach?.from ?? '');
      if (!picture && handle) {
        const profile = await profilePicture(tiktok ? 'tiktok' : youtube ? 'youtube' : 'instagram', handle.replace(/^@/, ''));
        add(`The coach’s profile page, read by the phone: ${profile.line}`);
        picture = profile.url;
        from = 'their profile page';
      }
      if (picture) {
        try {
          avatar = await keepPicture(picture, 'avatars', 320);
          add(`Kept the coach’s picture, from ${from}`);
        } catch (e) {
          add(`The coach’s picture didn’t save: ${(e as Error).message}`);
        }
      } else add('Found no picture of the coach: the workout shows their initials');
      setSaving('Sending…');
      const workoutId = await beginStreamImport({ url: postUrl, caption, title, handle, duration, frames, marks, photos, itemStarts, thumbnailUrl: cover, avatarUrl: avatar, items: kinds });
      // One video: once the server names each move's clip, its card keeps the still nearest it.
      if (!ofPictures && frames.length) {
        holdStills(workoutId, frames);
        handedOver = true;
      }
      const sent = [frames.length ? `${frames.length} stills` : null, photos.length ? `${photos.length} photos` : null].filter(Boolean).join(' and ');
      add(`Saving as a workout: the server is reading the caption${sent ? ` and ${sent}` : ''}`);
      // The review screen can play straight away with the addresses this screen already found.
      if (!tiktok && !ofPictures && ownUrlRef.current) useStreamAddresses.getState().found(postUrl, ownUrlRef.current);
      // A TikTok our player played: the same address and cookie, kept in memory only like any TikTok's.
      const tried = cookieTry.current;
      if (tiktok && !ofPictures && ownReady && tried && ownUrlRef.current === tried.address) useTikTokVideos.getState().found(postUrl, tried.address, tiktokVideoHeaders(tried.cookie));
      if (videos[0] && post?.items) {
        const addresses = post.items.map((it, i) => (it.kind === 'video' ? (openedItems?.get(i) ?? it.video ?? null) : null));
        const firstOpened = addresses.find((a): a is string => !!a);
        if (firstOpened) useStreamAddresses.getState().found(postUrl, firstOpened, addresses);
      }
      router.replace({ pathname: '/import', params: { workout: workoutId } });
    } catch (e) {
      dropFile(cover);
      dropFile(avatar);
      if (e instanceof ApiError && e.code === 'allowance') {
        const latest = (e.body.account as Account | undefined) ?? account;
        if (e.body.account) setAccount(e.body.account as Account);
        add(e.message);
        getMore(latest);
      } else add(`Couldn't save it as a workout: ${(e as Error).message}`);
    } finally {
      for (const f of [...(handedOver ? [] : frames), ...marks, ...photos]) discard(f.uri);
      setSaving(null);
    }
  };

  const copy = async () => {
    const setup = !source
      ? 'nothing loaded'
      : source.platform === 'instagram'
        ? `Instagram ${igPage} page`
        : source.platform === 'tiktok'
          ? source.driver === 'tiktok'
            ? modeRef.current === 'cookie'
              ? cookieRoute === 'failed'
                ? "our own player with TikTok's cookie (test), refused, so TikTok's official player"
                : "our own player with TikTok's cookie (test), no TikTok player"
              : "TikTok's official player, in our page"
            : source.url.includes('/player/v1/')
              ? "TikTok's player, opened directly"
              : 'TikTok page'
          : source.platform === 'youtube'
            ? "YouTube's official player"
            : 'its own page';
    const summary = [
      `Link: ${text.trim()}`,
      `Setup: ${setup}, ${pageShown ? 'its page showing' : 'our player in front'}`,
      `Played as: ${source ? `${source.platform}, ${source.driver}` : 'nothing loaded'}`,
      `Share link: ${facts.share}`,
      `Cookie question: ${facts.cookies ? 'asked' : 'not asked'}`,
      `Login page: ${facts.login}`,
      `Started: ${facts.started}`,
      `Page: ${status.ready ? 'ready' : 'not ready'}, ${HOW[status.how ?? 'none']}`,
      `Our own player: ${facts.own}; film strip ${facts.strip}; address works until ${facts.expires}`,
      `Watching: ${onOwn ? 'our own player' : 'the page'}, ${fmt(clock.t)} of ${clock.d ? fmt(clock.d) : 'unknown'}`,
      `Caption from the page: ${facts.caption}`,
      `Post: ${postLabel}`,
      `Coach picture: ${coach ? `found on ${coach.from}` : 'not found yet'}${coachHandle ? ` (@${coachHandle.replace(/^@/, '')})` : ''}`,
      ...(tiktok
        ? [`TikTok embed info: ${facts.info}`, `TikTok page: ${facts.ttPage}`, `TikTok cover image: ${facts.cover}`, `TikTok player’s video address: ${facts.ttFrame}`, `TikTok with its cookie: ${facts.ttCookie}`]
        : youtube
          ? [`YouTube info: ${facts.yt}`, `Preview pictures: ${facts.strip}; Save as workout uses ${ytStillsFrom === 'preview' ? 'them' : 'the player'}`]
          : [`Post data from its page: ${facts.post}`, `Embed page: ${facts.embed}`]),
      ...(officialVideo ? [`Stills from the player: ${facts.shots}${officialVideo.platform === 'tiktok' ? ` (asked for ${stillsRate}×)` : ''}`] : []),
      `Clip: ${clip ? `${fmt(clip.start)} to ${fmt(clip.end)}` : 'none'}`,
      `Stills: page ${pageStill ? 'yes' : 'no'}, our own player ${facts.ownStill ? 'yes' : 'no'}`,
      '',
      ...[...log].reverse(),
    ].join('\n');
    await Clipboard.setStringAsync(summary);
    add('Results copied');
  };

  const covered = !!source && generic && !pageShown && !ask && !onOwn && !pageVideo;
  const ttCover = ttInfo?.cover ?? ttPage?.cover ?? ttPage?.previewImage ?? null;
  const ttCaption = ttInfo?.caption ? { text: ttInfo.caption, from: 'TikTok’s embed info' } : ttPage?.caption ? { text: ttPage.caption, from: 'TikTok’s page data' } : ttPage?.preview ? { text: ttPage.preview, from: 'TikTok’s page preview' } : null;
  const coverState = !ttCover
    ? facts.info === NO_FACTS.info || facts.ttPage === NO_FACTS.ttPage
      ? 'Asking TikTok…'
      : 'No cover'
    : facts.cover.startsWith('shown')
      ? 'Cover shown'
      : facts.cover.startsWith('refused')
        ? 'Cover refused'
        : 'Loading the cover…';
  const postLabel = tiktok
    ? source?.driver === 'photos' || ttPage?.photos?.length
      ? `Photo post, ${pictures.length} ${pictures.length === 1 ? 'photo' : 'photos'}`
      : 'Video'
    : youtube
      ? postUrl?.includes('/shorts/')
        ? 'Short'
        : 'Video'
      : !post
      ? 'Reading it…'
      : !post.items
        ? 'One video'
        : post.items.length === 1
          ? 'One photo'
          : `Carousel of ${post.items.length}`;
  const coverText = !status.ready ? 'Getting the video from the post…' : status.how === 'url' && !ownReady ? 'Found the video. Opening it in our own player…' : 'The post’s page is loaded. Show it with the button above.';

  return (
    <>
      <ScrollView contentContainerClassName="gap-6 px-5 pt-3" contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <View className="gap-3">
          <TextField>
            <Input value={text} onChangeText={setText} placeholder="Paste a reel, TikTok or YouTube link" autoCapitalize="none" autoCorrect={false} keyboardType="url" onSubmitEditing={() => void load(text)} />
          </TextField>
          <View className="flex-row gap-2">
            <Button
              className="flex-1"
              variant="secondary"
              onPress={async () => {
                const pasted = await Clipboard.getStringAsync();
                setText(pasted);
                void load(pasted);
              }}
            >
              <Button.Label>Paste and load</Button.Label>
            </Button>
            <Button className="flex-1" variant="tertiary" onPress={() => void load(text)} isDisabled={!text.trim()}>
              <Button.Label>Load</Button.Label>
            </Button>
          </View>
          <View className="flex-row flex-wrap gap-2">
            {(['post', 'embed'] as const).map((choice) => (
              <Button
                key={choice}
                size="sm"
                variant={igPage === choice ? 'primary' : 'secondary'}
                onPress={() => {
                  setIgPage(choice);
                  if (source && text.trim()) void load(text, choice);
                }}
              >
                <Button.Label>{choice === 'post' ? 'Instagram post page' : 'Instagram embed page'}</Button.Label>
              </Button>
            ))}
            {(['cookie', 'player', 'direct', 'page'] as const).map((mode) => (
              <Button
                key={mode}
                size="sm"
                variant={ttMode === mode ? 'primary' : 'secondary'}
                onPress={() => {
                  setTtMode(mode);
                  if (source && text.trim()) void load(text, igPage, mode);
                }}
              >
                <Button.Label>{mode === 'player' ? 'TikTok player' : mode === 'direct' ? 'TikTok player, opened directly' : mode === 'page' ? 'TikTok page' : 'TikTok in our player'}</Button.Label>
              </Button>
            ))}
            <Button size="sm" variant="secondary" onPress={() => setPageShown(!pageShown)}>
              <Button.Label>{pageShown ? 'Back to our player' : 'Show the post’s page'}</Button.Label>
            </Button>
          </View>
        </View>

        {ask ? (
          <AppText variant="body" className="text-center">
            {ask}
          </AppText>
        ) : null}

        <View ref={pageBox} collapsable={false} className="overflow-hidden rounded-3xl bg-black" style={{ height: 460 }}>
          {source?.driver === 'photos' ? (
            <Pictures urls={pictures} empty="Reading the photo post from TikTok’s page…" />
          ) : source && !cookieOn ? (
            <StreamPlayer key={loadKey} ref={page} source={source} onMessage={onMessage} read tiktokFrame />
          ) : source ? null : (
            <View className="flex-1 items-center justify-center px-8">
              <AppText variant="body" className="text-center text-white/70">
                Paste a link. Its video should start by itself and play in our own player.
              </AppText>
            </View>
          )}
          {covered && photoPost ? (
            <View style={StyleSheet.absoluteFill} className="bg-black">
              <Pictures urls={pictures} empty="Reading the post’s pictures…" />
            </View>
          ) : covered ? (
            <View style={StyleSheet.absoluteFill} className="items-center justify-center bg-black px-8">
              <AppText variant="body" className="text-center text-white/70">
                {coverText}
              </AppText>
            </View>
          ) : null}
          {ownUrl && (onOwn || cookieOn) ? (
            <VideoView
              player={own}
              style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]}
              contentFit="contain"
              nativeControls={false}
              onFirstFrameRender={() => {
                if (firstFrame) return;
                setFirstFrame(true);
                // Timed for a TikTok in our player only (the default mode applies to TikTok links alone).
                if (modeRef.current !== 'cookie' || source?.driver !== 'tiktok') return;
                const secs = ((Date.now() - loadAt.current) / 1000).toFixed(1);
                setFacts((f) => ({ ...f, ttCookie: `${f.ttCookie}, first frame ${secs} s after loading` }));
                add(`Our own player showed TikTok’s video ${secs} s after loading`);
              }}
            />
          ) : null}
          {/* The cookie mode: the video's cover, until our own player shows its first frame (never TikTok's player). */}
          {cookieOn && !firstFrame && !(onOwn && ownClock.t > 0.3) ? (
            <View style={StyleSheet.absoluteFill} className="items-center justify-center bg-black">
              {ttCover ? <Image source={{ uri: ttCover }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : null}
        </View>

        <AppText variant="label" className="text-center">
          {onOwn || cookieOn ? 'Our own player' : 'The page'} · {onOwn ? (ownReady ? 'ready' : 'loading') : cookieOn ? 'opening' : status.ready ? 'ready' : source ? 'loading' : 'nothing loaded'} · {fmt(clock.t)} /{' '}
          {clock.d ? fmt(clock.d) : '–'} ·{' '}
          {clock.paused ? 'paused' : 'playing'}
        </AppText>

        {ownReady && !cookieOn ? (
          <View className="flex-row gap-2">
            <Button className="flex-1" size="sm" variant={onOwn ? 'primary' : 'secondary'} onPress={() => switchTo('own')}>
              <Button.Label>Our own player</Button.Label>
            </Button>
            <Button className="flex-1" size="sm" variant={onOwn ? 'secondary' : 'primary'} onPress={() => switchTo('page')}>
              <Button.Label>The page</Button.Label>
            </Button>
          </View>
        ) : null}

        {source && (source.platform === 'tiktok' || source.platform === 'youtube' || source.driver === 'generic') ? (
          <Section title="Save as workout">
            <AppText variant="caption">
              {photoPost && post?.items?.some((i) => i.kind === 'video')
                ? `Makes a workout from the caption and the carousel’s ${post.items.length} items, like a normal import: stills from its videos, read one after another, and its photos. Each move’s clip then plays from its own video. Nothing is kept but the first picture, as the workout’s cover.`
                : photoPost
                ? `Makes a workout from the caption and the post’s ${pictures.length} ${pictures.length === 1 ? 'photo' : 'photos'}, like a normal import. The photos stay on ${tiktok ? 'TikTok' : 'Instagram'}: this phone keeps only the first, as the workout’s cover.`
                : tiktok && cookieRoute === 'trying'
                  ? 'Waiting for our own player to open TikTok’s video: its stills then come from our own player at once.'
                : tiktok && ownReady
                  ? 'Makes a workout from TikTok’s caption and stills from our own player, taken at once, as for a reel. Nothing of the video is kept: the workout streams it from TikTok.'
                  : tiktok
                  ? 'Makes a workout from TikTok’s caption and stills, like a normal import. TikTok never hands the app its video, so its own player plays it once, muted, while the app snapshots what it shows. The video stays on TikTok.'
                  : youtube
                  ? 'Makes a workout from the video’s title, description and stills, like a normal import. YouTube’s own player plays it once, muted, while the app snapshots what it shows. The video stays on YouTube.'
                  : 'Makes a workout from the caption and stills of our own player, like a normal import. Nothing of the video is kept: the workout streams the post.'}
            </AppText>
            <Button onPress={() => void saveAsWorkout()} isDisabled={!!saving || stills.taking || !postUrl || cookieRoute === 'trying' || (!tiktok && !youtube && !ownReady && !photoPost)}>
              <Button.Label>{saving ?? 'Save as workout'}</Button.Label>
            </Button>
            {officialVideo && !photoPost && !cookieOn ? (
              <Button variant="secondary" onPress={() => void testStills()} isDisabled={!!saving || stills.taking}>
                <Button.Label>{taken ? 'Take the stills again' : `Test the stills from ${officialName(officialVideo)}’s player`}</Button.Label>
              </Button>
            ) : null}
            {officialVideo?.platform === 'tiktok' && !photoPost && !cookieOn ? (
              <View className="flex-row items-center gap-2">
                <AppText variant="caption">Stills speed</AppText>
                {TIKTOK_RATES.map((r) => (
                  <Button key={r} size="sm" variant={stillsRate === r ? 'primary' : 'secondary'} onPress={() => setStillsRate(r)} isDisabled={stills.taking}>
                    <Button.Label>{`${r}×`}</Button.Label>
                  </Button>
                ))}
              </View>
            ) : null}
            {taken ? (
              <View className="gap-2">
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1">
                  {taken.frames.map((f) => (
                    <Image key={f.uri} source={{ uri: f.uri }} style={{ width: 48, height: 84, borderRadius: 4 }} contentFit="cover" />
                  ))}
                </ScrollView>
                <AppText variant="caption" selectable>
                  {taken.blank ? 'These look blank: iOS didn’t show the app the video, so Save as workout would send the caption only. ' : 'Save as workout sends these. '}
                  {taken.line}
                </AppText>
              </View>
            ) : null}
          </Section>
        ) : null}

        {source ? (
          <Section title="The post" right={<AppText variant="label">{postLabel}</AppText>}>
            <View className="flex-row items-center gap-3">
              <CreatorAvatar creator={{ name: coachHandle?.replace(/^@/, '') ?? '?', handle: coachHandle, avatarUrl: coach?.url ?? null }} size={56} className="border-0" />
              <AppText variant="caption" className="flex-1">
                {coach
                  ? `The coach’s picture, from ${coach.from}${coachHandle ? ` (@${coachHandle.replace(/^@/, '')})` : ''}. Saving keeps it on this phone with the workout.`
                  : `No picture of the coach yet${coachHandle ? ` (@${coachHandle.replace(/^@/, '')})` : ''}. Saving also looks at their profile page; without one, the workout shows their initials.`}
              </AppText>
            </View>
            {!tiktok && post?.items && post.items.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                {post.items.map((item, i) => (
                  <View key={`${i}-${item.image}`} className="gap-1">
                    {item.image ? <Image source={{ uri: item.image }} style={{ width: 72, height: 96, borderRadius: 12 }} contentFit="cover" /> : <View style={{ width: 72, height: 96, borderRadius: 12 }} className="bg-surface" />}
                    <AppText variant="label" className="text-[11px]">
                      {item.kind === 'video' ? `Video${item.d ? ` ${fmt(item.d)}` : ''}` : 'Photo'}
                    </AppText>
                  </View>
                ))}
              </ScrollView>
            ) : null}
            <AppText variant="caption" selectable>
              {tiktok ? `TikTok’s page: ${facts.ttPage}` : youtube ? `YouTube: ${facts.yt}` : `From its page: ${facts.post}. Its embed page: ${facts.embed}.`}
            </AppText>
          </Section>
        ) : null}

        <Section title="Our controls">
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" onPress={play} isDisabled={!source}>
              <Button.Label>Play</Button.Label>
            </Button>
            <Button size="sm" variant="secondary" onPress={pause} isDisabled={!source}>
              <Button.Label>Pause</Button.Label>
            </Button>
            <Button size="sm" variant="secondary" onPress={() => seek(Math.max(0, clock.t - 5))} isDisabled={!source}>
              <Button.Label>Back 5 s</Button.Label>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={!source}
              onPress={() => {
                own.muted = !muted;
                send({ type: 'mute', on: !muted });
                setMuted(!muted);
              }}
            >
              <Button.Label>{muted ? 'Sound on' : 'Sound off'}</Button.Label>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={!source}
              onPress={() => {
                const next = speed === 1 ? 2 : speed === 2 ? 4 : 1;
                own.playbackRate = next;
                send({ type: 'rate', r: next });
                setSpeed(next);
              }}
            >
              <Button.Label>{speed === 4 ? 'Normal speed' : speed === 2 ? '4× speed' : 'Double speed'}</Button.Label>
            </Button>
            {generic && !status.ready ? (
              <Button size="sm" variant="secondary" onPress={() => send({ type: 'start' })}>
                <Button.Label>Start it</Button.Label>
              </Button>
            ) : null}
            {generic && !onOwn ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => {
                  send({ type: 'fill', on: !fill });
                  setFill(!fill);
                }}
              >
                <Button.Label>{fill ? 'Show whole page' : 'Video only'}</Button.Label>
              </Button>
            ) : null}
          </View>
        </Section>

        <Section title="Clip" right={<AppText variant="label">{clip ? `${fmt(clip.start)} – ${fmt(clip.end)}` : 'Not set'}</AppText>}>
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" variant="secondary" onPress={setStart} isDisabled={onOwn ? !ownReady : !status.ready}>
              <Button.Label>Start here</Button.Label>
            </Button>
            <Button size="sm" variant="secondary" onPress={setEnd} isDisabled={!clip}>
              <Button.Label>End here</Button.Label>
            </Button>
            <Button size="sm" variant={loop ? 'primary' : 'secondary'} onPress={toggleLoop} isDisabled={!clip}>
              <Button.Label>{loop ? 'Looping clip' : 'Loop clip'}</Button.Label>
            </Button>
          </View>
        </Section>

        {ownReady ? (
          <Section title="Film strip" right={<AppText variant="label">{facts.strip}</AppText>}>
            <View className="flex-row">
              {strip.map((frame, i) => (
                <Image key={i} source={frame} style={{ width: 32, height: 56 }} contentFit="cover" />
              ))}
            </View>
            <Button size="sm" variant="secondary" onPress={() => void makeStrip(clip)}>
              <Button.Label>{clip ? 'Make it for the clip' : 'Make it again'}</Button.Label>
            </Button>
          </Section>
        ) : null}

        {youtube ? (
          <Section title="YouTube title and description" right={<AppText variant="label">{yt ? (yt.description ? 'Found' : 'Title only') : facts.yt === NO_FACTS.yt ? 'Asking YouTube…' : 'Nothing found'}</AppText>}>
            {yt?.cover ? <Image source={{ uri: yt.cover }} style={{ width: 240, height: 136, borderRadius: 16 }} contentFit="cover" /> : null}
            <AppText variant="caption" selectable>
              {yt
                ? `${yt.title ?? 'No title'}${yt.description ? `\n\n${yt.description.length > 600 ? `${yt.description.slice(0, 600)}…` : yt.description}` : ''}`
                : facts.yt === NO_FACTS.yt
                  ? 'Asking YouTube…'
                  : `Nothing yet: ${facts.yt}.`}
            </AppText>
          </Section>
        ) : null}

        {youtube ? (
          <Section title="Preview pictures" right={<AppText variant="label">{preview ? `${preview.frames.length} stills` : facts.strip}</AppText>}>
            {preview?.frames.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1">
                {preview.frames.map((f) => (
                  <Image key={f.uri} source={{ uri: f.uri }} style={{ width: 56, height: 100, borderRadius: 8 }} contentFit="cover" />
                ))}
              </ScrollView>
            ) : null}
            <AppText variant="caption">{`Save as workout takes its stills from ${ytStillsFrom === 'preview' ? 'YouTube’s preview pictures, at once' : 'YouTube’s player, playing the video once'}.`}</AppText>
            <View className="flex-row gap-2">
              <Button className="flex-1" size="sm" variant={ytStillsFrom === 'preview' ? 'primary' : 'secondary'} onPress={() => setYtStillsFrom('preview')}>
                <Button.Label>Preview pictures</Button.Label>
              </Button>
              <Button className="flex-1" size="sm" variant={ytStillsFrom === 'player' ? 'primary' : 'secondary'} onPress={() => setYtStillsFrom('player')}>
                <Button.Label>The player</Button.Label>
              </Button>
            </View>
          </Section>
        ) : null}

        {source?.platform === 'tiktok' ? (
          <Section title="TikTok cover and caption" right={<AppText variant="label">{coverState}</AppText>}>
            {ttCover ? (
              <Image
                source={{ uri: ttCover }}
                style={{ width: 152, height: 268, borderRadius: 20 }}
                contentFit="cover"
                onLoad={({ source: image }) => {
                  note({ cover: `shown, ${image.width}×${image.height}` });
                  add(`TikTok's cover image loaded in our app (${image.width}×${image.height})`);
                }}
                onError={({ error }) => {
                  note({ cover: `refused: ${error}` });
                  add(`TikTok's cover image didn't load in our app: ${error}`);
                }}
              />
            ) : null}
            <AppText variant="caption" selectable>
              {ttCaption
                ? `From ${ttCaption.from}: ${ttCaption.text.length > 600 ? `${ttCaption.text.slice(0, 600)}…` : ttCaption.text}`
                : facts.info === NO_FACTS.info && facts.ttPage === NO_FACTS.ttPage
                  ? 'Asking TikTok…'
                  : `No caption yet. Embed info: ${facts.info}. TikTok’s page: ${facts.ttPage}.`}
            </AppText>
          </Section>
        ) : null}

        <Section title="Stills">
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" variant="secondary" onPress={() => void pageStillNow()} isDisabled={!status.ready}>
              <Button.Label>Still from the page</Button.Label>
            </Button>
            <Button size="sm" variant="secondary" onPress={() => void ownStillNow()} isDisabled={!ownReady}>
              <Button.Label>Still from our own player</Button.Label>
            </Button>
          </View>
          {pageStill || ownStill ? (
            <View className="flex-row gap-3">
              {pageStill ? <Image source={{ uri: pageStill }} style={{ width: 152, height: 268, borderRadius: 20 }} contentFit="cover" /> : null}
              {ownStill ? <Image source={ownStill} style={{ width: 152, height: 268, borderRadius: 20 }} contentFit="cover" /> : null}
            </View>
          ) : null}
        </Section>

        <Section
          title="What happened"
          right={
            <Button size="sm" variant="tertiary" onPress={copy}>
              <Button.Label>Copy results</Button.Label>
            </Button>
          }
        >
          <View className="gap-1">
            {log.length ? (
              log.map((line, i) => (
                <AppText key={`${i}-${line}`} variant="caption" selectable>
                  {line}
                </AppText>
              ))
            ) : (
              <AppText variant="caption">Nothing yet.</AppText>
            )}
          </View>
        </Section>

        <SavedVideos />
      </ScrollView>
      {readUrl ? <PageReader key={readUrl} url={readUrl} onMessage={onReader} /> : null}
      {stills.element}
    </>
  );
}

/** A post's pictures side by side, one at a time: what the import reads for a photo post or a carousel. */
function Pictures({ urls, empty }: { urls: string[]; empty: string }) {
  const { width } = useWindowDimensions();
  // The player's box: the screen less its side margins.
  const w = width - 40;
  if (!urls.length) {
    return (
      <View className="flex-1 items-center justify-center px-8">
        <AppText variant="body" className="text-center text-white/70">
          {empty}
        </AppText>
      </View>
    );
  }
  return (
    <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
      {urls.map((u, i) => (
        <Image key={`${i}-${u}`} source={{ uri: u }} style={{ width: w, height: 460 }} contentFit="contain" />
      ))}
    </ScrollView>
  );
}

/**
 * How saved streamed workouts found their videos on this phone (lib/stream-video): the addresses it
 * remembers and what each post's page did, oldest last, to copy into a report.
 */
function SavedVideos() {
  const lines = useStreamLog((s) => s.lines);
  const posts = useStreamAddresses((s) => s.posts);
  const [copied, setCopied] = useState(false);
  const entries = Object.entries(posts);
  const known = entries.filter(([, f]) => f.state === 'ready').length;
  const states = entries.map(
    ([post, f]) =>
      `${shortPost(post)}: ${f.state}${f.quiet ? ' (for its tile)' : ''}${f.tries && f.state !== 'ready' ? `, try ${f.tries}` : ''}${f.until ? `, address works until ${new Date(f.until).toLocaleString()}` : ''}${f.error ? `. ${f.error}` : ''}`,
  );
  const copyAll = async () => {
    await Clipboard.setStringAsync([`Saved workouts’ videos: ${known} ${known === 1 ? 'address' : 'addresses'} remembered`, ...states, '', ...[...lines].reverse()].join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Section
      title="Saved workouts’ videos"
      right={
        <Button size="sm" variant="tertiary" onPress={() => void copyAll()}>
          <Button.Label>{copied ? 'Copied' : 'Copy'}</Button.Label>
        </Button>
      }
    >
      <AppText variant="caption">
        {known
          ? `This phone remembers where ${known} streamed ${known === 1 ? 'post’s video plays' : 'posts’ videos play'} from, until each address runs out.`
          : 'This phone remembers no streamed videos yet: opening a streamed workout finds its video.'}
      </AppText>
      <View className="gap-1">
        {states.map((line) => (
          <AppText key={line} variant="caption" selectable>
            {line}
          </AppText>
        ))}
      </View>
      <View className="gap-1">
        {lines.length ? (
          lines.map((line, i) => (
            <AppText key={`${i}-${line}`} variant="caption" selectable>
              {line}
            </AppText>
          ))
        ) : (
          <AppText variant="caption">Nothing found since the app started.</AppText>
        )}
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" variant="secondary" onPress={() => useStreamAddresses.getState().forget()} isDisabled={!entries.length}>
          <Button.Label>Forget the addresses</Button.Label>
        </Button>
        <Button size="sm" variant="secondary" onPress={() => useStreamLog.getState().clear()} isDisabled={!lines.length}>
          <Button.Label>Clear the log</Button.Label>
        </Button>
      </View>
    </Section>
  );
}

/** Stills from YouTube's preview pictures, with what reading them said. */
type Preview = { frames: { uri: string; t: number }[]; line: string };

/** Deletes the files of preview stills that aren't sent after all. */
function dropPreview(p: Preview | null | undefined) {
  for (const f of p?.frames ?? []) {
    try {
      new File(f.uri).delete();
    } catch {
      // In the cache anyway.
    }
  }
}

type DevTab = 'streaming' | 'downloads';

/**
 * Dev save workout (Settings → Developer): the streaming test bench and the old downloading import side by
 * side, for comparing while streaming beds in. The normal Save workout streams and shows none of this.
 * Temporary: comes out once streaming runs smoothly.
 */
export default function DevSaveWorkoutScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<DevTab>('streaming');
  return (
    <Screen top={false} className="pt-8">
      <ModalHeader
        title="Dev save workout"
        caption={tab === 'streaming' ? 'Streams the post. Nothing is downloaded or kept.' : 'Our server downloads the video, the old way.'}
        action={<RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />}
      />
      <View className="px-5 pb-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as DevTab)}>
          <Tabs.List className="w-full">
            <Tabs.Indicator />
            {(['streaming', 'downloads'] as const).map((t) => (
              <Tabs.Trigger key={t} value={t} className="flex-1">
                <Tabs.Label className="capitalize">{t}</Tabs.Label>
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs>
      </View>
      {tab === 'streaming' ? <StreamingTab /> : <DownloadsTab />}
    </Screen>
  );
}

/** The downloading import as it was: the server fetches the link's video itself, then shows Preparing your workout. */
function DownloadsTab() {
  const router = useRouter();
  const account = useAccount((s) => s.account);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const getMore = (a: Account | null) => router.push(a && a.plan !== 'free' ? '/credits' : { pathname: '/paywall', params: { reason: 'limit' } });

  const save = async () => {
    const url = link.match(/https?:\/\/\S+/)?.[0] ?? null;
    if (busy) return;
    if (!url) return setError('Paste a link first.');
    if (!canImport(account)) return getMore(account);
    setBusy(true);
    setError(null);
    try {
      const workoutId = await beginImport({ url });
      router.replace({ pathname: '/import', params: { workout: workoutId } });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'allowance') {
        if (e.body.account) setAccount(e.body.account as Account);
        setError(e.message);
        return getMore((e.body.account as Account | undefined) ?? account);
      }
      setError(e instanceof Error ? e.message : 'Could not start the import.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerClassName="gap-6 px-5 pt-3" contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
      <Section title="Link">
        <TextField isInvalid={!!error}>
          <Input value={link} onChangeText={setLink} placeholder="Paste any video link" autoCapitalize="none" autoCorrect={false} keyboardType="url" onSubmitEditing={() => void save()} />
        </TextField>
        <View className="flex-row gap-2">
          <Button className="flex-1" variant="secondary" onPress={async () => setLink(await Clipboard.getStringAsync())}>
            <Button.Label>Paste</Button.Label>
          </Button>
          <Button className="flex-1" onPress={() => void save()} isDisabled={busy || !link.trim()}>
            <Button.Label>{busy ? 'Sending…' : 'Save workout'}</Button.Label>
          </Button>
        </View>
        {error ? (
          <AppText variant="label" className="text-danger">
            {error}
          </AppText>
        ) : null}
        <AppText variant="caption">Any link our server can open, Instagram, TikTok, YouTube and Facebook included. The server keeps a copy of the video, so this stays in Dev only.</AppText>
      </Section>
    </ScrollView>
  );
}
