import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { mediaUrl } from './api';
import { kv } from './kv';
import { debouncedJSONStorage } from './persist';
import { readTikTokVideo, tiktokVideoHeaders } from './post-info';
import { hasItemVideos, postToFind, streamExpiry, tiktokId, tiktokVideoPost, withStreamVideo, youtubeId } from './stream';
import type { Workout } from './types';

/**
 * Streamed posts: the phone finds the original video each time a workout opens, instead of keeping
 * a copy. Instagram (and most sites) hand over a plain address that our own player streams, so the
 * clips, stills and trimmer work as before. TikTok's video plays in our own player too, with the
 * visitor cookie TikTok's page gives (useTikTokVideos); until that's found, or if TikTok refuses it,
 * a "tiktok:<id>" stand-in (lib/stream) plays in TikTok's own player instead. YouTube's always does.
 *
 * Each address found is remembered on this phone until it runs out (a day or more), so a workout
 * or tile plays straight away; the post's page is only loaded again after that. The workout itself
 * never keeps one, and nothing of the video is stored.
 */

/**
 * The one TikTok clip on screen that has TikTok's player. Each player is a whole web page, so a workout
 * with 15 moves still runs only one: a clip that's asked to play takes it when it's free or its holder is
 * paused, and the others show a play button until they're tapped. A clip on the screen in front (the
 * workout player) also takes it from a clip on a screen under it, which can't be seen anyway, so the
 * workout never waits for a tap.
 */
type TikTokSlot = {
  holder: string | null;
  /** The holder is paused, so a clip that wants to play may take the player. */
  idle: boolean;
  /** The holder is on the screen in front: clips on the screens under it never take its player. */
  front: boolean;
  take: (key: string, front?: boolean, idle?: boolean) => void;
  rest: (key: string, idle: boolean) => void;
  free: (key: string) => void;
};

export const useTikTokSlot = create<TikTokSlot>()((set, get) => ({
  holder: null,
  idle: true,
  front: false,
  take: (key, front = false, idle = false) => set({ holder: key, idle, front }),
  rest: (key, idle) => {
    if (get().holder === key && get().idle !== idle) set({ idle });
  },
  free: (key) => {
    if (get().holder === key) set({ holder: null, idle: true, front: false });
  },
}));

/** Whether a clip that wants to play may take TikTok's player now (see useTikTokSlot). */
export function mayTakeSlot(slot: { holder: string | null; idle: boolean; front: boolean }, front: boolean): boolean {
  return !slot.holder || slot.idle || (front && !slot.front);
}

/** What happened while finding videos, newest first: shown (and copied) on the Dev save workout screen. */
export const useStreamLog = create<{ lines: string[]; add: (line: string) => void; clear: () => void }>()((set, get) => ({
  lines: [],
  add: (line) => set({ lines: [`${new Date().toLocaleTimeString([], { hour12: false })}  ${line}`, ...get().lines].slice(0, 150) }),
  clear: () => set({ lines: [] }),
}));
export const streamLog = (line: string) => useStreamLog.getState().add(line);
/** "instagram.com/reel/DgfIUToJEEU" */
export const shortPost = (post: string) => post.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

/**
 * Where finding one post's video stands. `ask`: the site wants the person (a tap, a login), which waits
 * until they choose to open the post (`show`): nothing ever pops up by itself. `tries`: page loads so
 * far. `quiet`: only a library tile wants it. `carousel`: the post has several items, so its page's data
 * is read for each video's address (`items`, by item, null for photos) instead of the page's first video.
 */
export type Finding = {
  state: 'finding' | 'ask' | 'ready' | 'failed';
  address?: string;
  items?: (string | null)[];
  until?: number;
  error?: string;
  at: number;
  tries?: number;
  quiet?: boolean;
  show?: boolean;
  carousel?: boolean;
  /** Only the post's page will do: what the phone read of it (a Facebook post's address) didn't open. */
  pageOnly?: boolean;
};

type StreamAddresses = {
  posts: Record<string, Finding>;
  /** Find this post's video, unless a fresh enough address is already known. `quiet`: for a library tile. `carousel`: every video of it. */
  want: (post: string, quiet?: boolean, carousel?: boolean, pageOnly?: boolean) => void;
  found: (post: string, address: string, items?: (string | null)[]) => void;
  ask: (post: string) => void;
  /** The person chose to open the post's page to answer it (the workout page's button). */
  show: (post: string) => void;
  /** This page load didn't work: load the page once more, or give up after the last try. */
  again: (post: string, error: string) => void;
  fail: (post: string, error: string) => void;
  retry: (post: string) => void;
  /** Forgets every address found (the Dev save workout screen, to try finding again). */
  forget: () => void;
};

/** An address in use is found again this long before it runs out. */
const MARGIN_MS = 15 * 60_000;
/** How long to trust an address that doesn't say when it runs out. */
const DEFAULT_LIFE_MS = 6 * 3_600_000;
/** Page loads before giving up on a post until someone taps Try again. */
const TRIES = 2;

const fresh = (f: Finding | undefined): f is Finding & { address: string } => Boolean(f?.address && (f.until ?? 0) - MARGIN_MS > Date.now());

/**
 * TikTok's videos for our own player (Nick chose this over TikTok's own player on Dec 5): the phone reads
 * the video's TikTok page once, as a new visitor, for the video's address
 * and the visitor cookie TikTok's video server wants with it, and our player sends that cookie with its
 * requests for the video, as TikTok's own web player does. By TikTok id. Kept in memory only, never
 * saved: after a new launch the page is read again. While it's read, a clip shows its still; if TikTok
 * refuses, the clip plays in TikTok's own player instead (the "tiktok:<id>" stand-in).
 */
export type TikTokFinding = {
  state: 'finding' | 'ready' | 'failed';
  post: string;
  address?: string;
  headers?: Record<string, string>;
  until?: number;
  error?: string;
  at: number;
};

/** A TikTok that couldn't be read, or that refused our player, isn't asked again for this long: TikTok's player plays it meanwhile. */
const TIKTOK_RETRY_MS = 10 * 60_000;
/** TikTok's page gets this long to answer before TikTok's player plays the video instead (a clip shows its still until then). */
const TIKTOK_READ_MS = 12_000;

const tiktokFresh = (f: TikTokFinding | undefined): boolean => Boolean(f?.state === 'ready' && f.address && (f.until ?? 0) - MARGIN_MS > Date.now());

export const useTikTokVideos = create<{
  videos: Record<string, TikTokFinding>;
  /** Read this TikTok's page for our player, unless its video is known and still works, or it failed a moment ago. */
  want: (post: string) => void;
  /** Its address and what to send with it, found by this phone (Dev save workout hands over what it found). */
  found: (post: string, address: string, headers: Record<string, string>) => void;
  /** Our player couldn't play this address: TikTok's own player plays it instead, for a while. */
  refused: (address: string, why: string) => void;
}>()((set, get) => {
  const put = (id: string, f: TikTokFinding) => set({ videos: { ...get().videos, [id]: f } });
  return {
    videos: {},
    want: (post) => {
      const id = tiktokId(post);
      if (!id) return;
      const f = get().videos[id];
      if (f?.state === 'finding' || tiktokFresh(f) || (f?.state === 'failed' && Date.now() - f.at < TIKTOK_RETRY_MS)) return;
      put(id, { state: 'finding', post, at: Date.now() });
      const began = Date.now();
      streamLog(`Reading TikTok’s page for ${shortPost(post)}`);
      const late = setTimeout(() => {
        if (get().videos[id]?.state !== 'finding') return;
        streamLog(`${shortPost(post)}: TikTok’s page didn’t answer in ${TIKTOK_READ_MS / 1000} s. TikTok’s player plays it instead`);
        put(id, { state: 'failed', post, error: 'TikTok’s page didn’t answer', at: Date.now() });
      }, TIKTOK_READ_MS);
      void readTikTokVideo(post).then((v) => {
        clearTimeout(late);
        if (get().videos[id]?.state !== 'finding') return;
        if (v.address && v.cookie) return get().found(post, v.address, tiktokVideoHeaders(v.cookie));
        const error = v.address ? 'TikTok’s page set no visitor cookie' : 'TikTok’s page named no video address';
        streamLog(`${shortPost(post)}: ${error} (${v.line}, ${Date.now() - began} ms). TikTok’s player plays it instead`);
        put(id, { state: 'failed', post, error, at: Date.now() });
      });
    },
    found: (post, address, headers) => {
      const id = tiktokId(post);
      if (!id) return;
      const until = streamExpiry(address)?.getTime() ?? Date.now() + DEFAULT_LIFE_MS;
      streamLog(`Found the TikTok video of ${shortPost(post)} for our own player; it works for ${Math.round((until - Date.now()) / 3_600_000)} h`);
      put(id, { state: 'ready', post, address, headers, until, at: Date.now() });
    },
    refused: (address, why) => {
      const hit = Object.entries(get().videos).find(([, f]) => f.address === address && f.state === 'ready');
      if (!hit) return;
      const [id, f] = hit;
      streamLog(`${shortPost(f.post)}: our own player couldn’t play TikTok’s video (${why}). TikTok’s player plays it instead`);
      put(id, { state: 'failed', post: f.post, error: why, at: Date.now() });
    },
  };
});

/** The address found for a TikTok post that still works, or undefined. */
function tiktokAddress(videos: Record<string, TikTokFinding>, post: string): string | undefined {
  const id = tiktokId(post);
  const f = id ? videos[id] : undefined;
  return f?.state === 'ready' && (f.until ?? 0) > Date.now() ? f.address : undefined;
}

/** What our own player sends with its requests for this address: TikTok's visitor cookie, for a TikTok video this phone found. */
export function headersFor(address: string): Record<string, string> | undefined {
  for (const f of Object.values(useTikTokVideos.getState().videos)) if (f.state === 'ready' && f.address === address) return f.headers;
  return undefined;
}

/** What our own player opens for a video: its address (see mediaUrl), with the headers its server wants. Null when there's nothing to open. */
export function playerSource(uri: string | null | undefined): { uri: string; headers?: Record<string, string> } | null {
  const src = mediaUrl(uri);
  if (!src) return null;
  const headers = headersFor(src);
  return headers ? { uri: src, headers } : { uri: src };
}

/** Our own player couldn't play this address: a TikTok one goes back to TikTok's player for a while (anything else is left as it is). */
export function playerRefused(uri: string | null | undefined, why: string | undefined): void {
  const src = mediaUrl(uri);
  if (src && headersFor(src)) useTikTokVideos.getState().refused(src, why ?? 'no reason given');
}

/** The addresses worth keeping: found and still working for a while. */
export function keepable(posts: Record<string, Finding>): Record<string, Finding> {
  const out: Record<string, Finding> = {};
  for (const [post, f] of Object.entries(posts)) if (fresh(f)) out[post] = { state: 'ready', address: f.address, until: f.until, at: f.at, ...(f.items ? { items: f.items } : {}) };
  return out;
}

export const useStreamAddresses = create<StreamAddresses>()(
  persist<StreamAddresses, [], [], { posts: Record<string, Finding> }>(
    (set, get) => {
      const put = (post: string, f: Finding) => set({ posts: { ...get().posts, [post]: f } });
      return {
        posts: {},
        want: (post, quiet = false, carousel = false, pageOnly = false) => {
          const f = get().posts[post];
          // The address read before didn't open: the post's page finds the one it plays, whatever is known.
          if (pageOnly) {
            streamLog(`Finding the video of ${shortPost(post)} from its page`);
            put(post, { state: 'finding', at: Date.now(), tries: 1, quiet, pageOnly, ...(carousel ? { carousel } : {}) });
            return;
          }
          // A carousel needs every video's address: one found for its first video only isn't enough.
          if (f?.state === 'ready' && fresh(f) && (!carousel || f.items)) return;
          if (f?.state === 'finding' || f?.state === 'ask') {
            // A carousel's page is read for every video instead of waiting on its first one.
            if (carousel && !f.carousel) {
              put(post, { ...f, state: 'finding', show: false, carousel, quiet: f.quiet && quiet, tries: 1, at: Date.now() });
              return;
            }
            // A screen needs it now: it may ask the person after all.
            if (f.quiet && !quiet) put(post, { ...f, quiet: false });
            return;
          }
          // A failure is tried again when the person taps Try again, or when a screen needs a video a tile gave up on.
          if (f?.state === 'failed' && (quiet || !f.quiet)) return;
          streamLog(`Finding the video of ${shortPost(post)}${quiet ? ' for its tile' : ''}`);
          // Keep the old address playing while the new one is found.
          put(post, { state: 'finding', address: f?.address, items: f?.items, until: f?.until, at: Date.now(), tries: 1, quiet, ...(carousel ? { carousel } : {}) });
        },
        found: (post, address, items) => {
          // A carousel works until the first of its videos' addresses runs out.
          const ends = [address, ...(items ?? [])].filter((a): a is string => !!a).map((a) => streamExpiry(a)?.getTime() ?? Date.now() + DEFAULT_LIFE_MS);
          const until = Math.min(...ends);
          const videos = items?.filter(Boolean).length ?? 0;
          streamLog(`Found ${videos > 1 ? `the ${videos} videos` : 'the video'} of ${shortPost(post)}; ${videos > 1 ? 'they work' : 'it works'} for ${Math.round((until - Date.now()) / 3_600_000)} h`);
          put(post, { state: 'ready', address, until, at: Date.now(), ...(items ? { items } : {}) });
        },
        ask: (post) => {
          const f = get().posts[post];
          if (!f || f.state === 'ready' || f.state === 'ask') return;
          streamLog(`${shortPost(post)} wants a tap from you: waiting until you open the post from its workout`);
          put(post, { ...f, state: 'ask', show: false });
        },
        show: (post) => {
          const f = get().posts[post];
          if (f?.state !== 'ask') return;
          streamLog(`Opening ${shortPost(post)} for you`);
          put(post, { ...f, show: true, quiet: false });
        },
        again: (post, error) => {
          const f = get().posts[post];
          if (!f || f.state === 'ready') return;
          const tries = f.tries ?? 1;
          if (tries < TRIES) {
            streamLog(`${shortPost(post)}: ${error} Loading its page again (try ${tries + 1})`);
            put(post, { ...f, state: 'finding', tries: tries + 1, at: Date.now() });
          } else {
            streamLog(`${shortPost(post)}: ${error} Gave up after ${tries} tries`);
            put(post, { ...f, state: 'failed', error });
          }
        },
        fail: (post, error) => {
          const f = get().posts[post];
          if (!f || f.state === 'ready') return;
          streamLog(`${shortPost(post)}: ${error}`);
          put(post, { ...f, state: 'failed', error });
        },
        retry: (post) => {
          streamLog(`Trying ${shortPost(post)} again`);
          const carousel = get().posts[post]?.carousel;
          put(post, { state: 'finding', at: Date.now(), tries: 1, ...(carousel ? { carousel } : {}) });
        },
        forget: () => {
          streamLog('Forgot every saved video address');
          set({ posts: {} });
        },
      };
    },
    {
      name: 'save-fit-stream-addresses',
      storage: debouncedJSONStorage(kv),
      // Only addresses that still work: a search under way or a failure starts over on the next launch.
      partialize: ({ posts }) => ({ posts: keepable(posts) }),
      // Loading the saved ones can finish after a screen started finding: a saved address wins over a
      // search, never over one found since.
      merge: (saved, current) => {
        const posts = { ...current.posts };
        for (const [post, f] of Object.entries(keepable((saved as { posts?: Record<string, Finding> } | undefined)?.posts ?? {}))) {
          if (posts[post]?.state !== 'ready') posts[post] = f;
        }
        return { ...current, posts };
      },
    },
  ),
);

/**
 * Which screen hosts the page that finds videos. iOS takes the screens under a full-screen modal (the
 * player) out of the window, and a page out of the window stops its video, so the player hosts its own.
 */
export const useResolverHost = create<{ hosts: string[]; push: (h: string) => void; pop: (h: string) => void }>()((set, get) => ({
  hosts: [],
  push: (h) => set({ hosts: [...get().hosts.filter((x) => x !== h), h] }),
  pop: (h) => set({ hosts: get().hosts.filter((x) => x !== h) }),
}));

/** Every post a workout streams from (merged workouts can stream from several). */
function postsOf(workout: Workout | undefined): string[] {
  if (!workout) return [];
  return [...new Set([workout.source, ...workout.blocks.map((b) => b.source)].map(postToFind).filter((p): p is string => Boolean(p)))];
}

/** The posts of a workout that are carousels with videos: each of their videos is found. */
function carouselsOf(workout: Workout | undefined): Set<string> {
  const out = new Set<string>();
  for (const s of workout ? [workout.source, ...workout.blocks.map((b) => b.source)] : []) if (s?.url && hasItemVideos(s) && postToFind(s)) out.add(s.url);
  return out;
}

/**
 * The workout as the screens play it: streamed parts get the video address found on this phone, so
 * the clip players, stills and trimmer work unchanged. For showing only: saving goes through the
 * store, which drops these addresses again (see dropStreamAddresses).
 */
export function useResolvedWorkout<W extends Workout | undefined>(workout: W): W {
  const posts = useStreamAddresses((s) => s.posts);
  const tiktok = useTikTokVideos((s) => s.videos);
  const carousels = carouselsOf(workout);
  const wanted = postsOf(workout)
    .map((p) => (carousels.has(p) ? `${p}\tcarousel` : p))
    .join('\n');
  const tiktokWanted = tiktokPostsOf(workout).join('\n');
  useEffect(() => {
    if (!wanted) return;
    const { want } = useStreamAddresses.getState();
    for (const line of wanted.split('\n')) {
      const [post, carousel] = line.split('\t');
      if (post) want(post, false, Boolean(carousel));
    }
  }, [wanted]);
  // TikTok's page is read straight away, by the phone itself: no page has to load for it.
  useEffect(() => {
    if (!tiktokWanted) return;
    for (const post of tiktokWanted.split('\n')) useTikTokVideos.getState().want(post);
  }, [tiktokWanted]);
  return useMemo(() => {
    if (!workout || (!wanted.length && !hasOfficial(workout))) return workout;
    const addressOf = (post: string) => posts[post]?.address ?? tiktokAddress(tiktok, post);
    const itemsOf = (post: string) => posts[post]?.items;
    return {
      ...workout,
      source: withStreamVideo(workout.source, addressOf, itemsOf),
      blocks: workout.blocks.map((b) => (b.source?.streamed ? { ...b, source: withStreamVideo(b.source, addressOf, itemsOf) } : b)),
    } as W;
  }, [workout, posts, tiktok, wanted]);
}

/** Every TikTok video a workout streams from: the phone reads their pages for our own player. */
function tiktokPostsOf(workout: Workout | undefined): string[] {
  if (!workout) return [];
  return [...new Set([workout.source, ...workout.blocks.map((b) => b.source)].map(tiktokVideoPost).filter((p): p is string => Boolean(p)))];
}

/** Whether a workout streams a TikTok or YouTube video: a stand-in for their own players, until our player has a TikTok's video. */
const hasOfficial = (w: Workout) => [w.source, ...w.blocks.map((b) => b.source)].some((s) => s?.streamed && s.url && (tiktokId(s.url) || youtubeId(s.url)));

/** How finding a workout's streamed video is going, for a line on its page. Null when nothing streams or all is found. */
export function useStreamFinding(workout: Workout | undefined): { post: string; finding: Finding } | null {
  const posts = useStreamAddresses((s) => s.posts);
  for (const post of postsOf(workout)) {
    const finding = posts[post];
    if (finding && finding.state !== 'ready' && !(finding.state === 'finding' && finding.address)) return { post, finding };
  }
  return null;
}

/** A tile has to stay on screen this long before its post's page is loaded, so scrolling past loads nothing. */
const TILE_WAIT_MS = 1_200;

/**
 * A library tile's streamed video: the address known for its post, looked for quietly while the tile
 * is on screen. A TikTok's too, read for our own player (TikTok's player is too heavy for a tile, so
 * until then, or if TikTok refuses, the tile keeps its cover). Not YouTube's: only its own player plays it.
 */
export function useTileStream(workout: Workout, onScreen: boolean): string | null {
  const post = postsOf(workout)[0] ?? null;
  const tiktokPost = post ? null : (tiktokPostsOf(workout)[0] ?? null);
  const carousel = post ? carouselsOf(workout).has(post) : false;
  const finding = useStreamAddresses((s) => (post ? s.posts[post] : undefined));
  const tiktok = useTikTokVideos((s) => (tiktokPost ? tiktokAddress(s.videos, tiktokPost) : undefined));
  useEffect(() => {
    if (!onScreen || (!post && !tiktokPost)) return;
    const timer = setTimeout(() => {
      if (post) useStreamAddresses.getState().want(post, true, carousel);
      else if (tiktokPost) useTikTokVideos.getState().want(tiktokPost);
    }, TILE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [post, tiktokPost, onScreen, carousel]);
  if (tiktokPost) return tiktok ?? null;
  return finding?.address && (finding.until ?? 0) > Date.now() ? finding.address : null;
}
