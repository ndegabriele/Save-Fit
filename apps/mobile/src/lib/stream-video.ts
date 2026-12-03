import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { kv } from './kv';
import { debouncedJSONStorage } from './persist';
import { postToFind, streamExpiry, tiktokId, withStreamVideo } from './stream';
import type { Workout } from './types';

/**
 * Streamed posts: the phone finds the original video each time a workout opens, instead of keeping
 * a copy. Instagram (and most sites) hand over a plain address that our own player streams, so the
 * clips, stills and trimmer work as before. TikTok only plays in TikTok's own player, so its videos
 * get a "tiktok:<id>" stand-in (lib/stream) that the clip players turn into that player.
 *
 * Each address found is remembered on this phone until it runs out (a day or more), so a workout
 * or tile plays straight away; the post's page is only loaded again after that. The workout itself
 * never keeps one, and nothing of the video is stored.
 */

/**
 * The one TikTok clip on screen that has TikTok's player. Each player is a whole web page, so a workout
 * with 15 moves still runs only one: a clip that's asked to play takes it when it's free or its holder is
 * paused, and the others show a play button until they're tapped.
 */
type TikTokSlot = {
  holder: string | null;
  /** The holder is paused, so a clip that wants to play may take the player. */
  idle: boolean;
  take: (key: string, idle?: boolean) => void;
  rest: (key: string, idle: boolean) => void;
  free: (key: string) => void;
};

export const useTikTokSlot = create<TikTokSlot>()((set, get) => ({
  holder: null,
  idle: true,
  take: (key, idle = false) => set({ holder: key, idle }),
  rest: (key, idle) => {
    if (get().holder === key && get().idle !== idle) set({ idle });
  },
  free: (key) => {
    if (get().holder === key) set({ holder: null, idle: true });
  },
}));

/** What happened while finding videos, newest first: shown (and copied) on the Streaming test screen. */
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
 * far. `quiet`: only a library tile wants it.
 */
export type Finding = { state: 'finding' | 'ask' | 'ready' | 'failed'; address?: string; until?: number; error?: string; at: number; tries?: number; quiet?: boolean; show?: boolean };

type StreamAddresses = {
  posts: Record<string, Finding>;
  /** Find this post's video, unless a fresh enough address is already known. `quiet`: for a library tile. */
  want: (post: string, quiet?: boolean) => void;
  found: (post: string, address: string) => void;
  ask: (post: string) => void;
  /** The person chose to open the post's page to answer it (the workout page's button). */
  show: (post: string) => void;
  /** This page load didn't work: load the page once more, or give up after the last try. */
  again: (post: string, error: string) => void;
  fail: (post: string, error: string) => void;
  retry: (post: string) => void;
  /** Forgets every address found (the Streaming test screen, to try finding again). */
  forget: () => void;
};

/** An address in use is found again this long before it runs out. */
const MARGIN_MS = 15 * 60_000;
/** How long to trust an address that doesn't say when it runs out. */
const DEFAULT_LIFE_MS = 6 * 3_600_000;
/** Page loads before giving up on a post until someone taps Try again. */
const TRIES = 2;

const fresh = (f: Finding | undefined): f is Finding & { address: string } => Boolean(f?.address && (f.until ?? 0) - MARGIN_MS > Date.now());

/** The addresses worth keeping: found and still working for a while. */
export function keepable(posts: Record<string, Finding>): Record<string, Finding> {
  const out: Record<string, Finding> = {};
  for (const [post, f] of Object.entries(posts)) if (fresh(f)) out[post] = { state: 'ready', address: f.address, until: f.until, at: f.at };
  return out;
}

export const useStreamAddresses = create<StreamAddresses>()(
  persist<StreamAddresses, [], [], { posts: Record<string, Finding> }>(
    (set, get) => {
      const put = (post: string, f: Finding) => set({ posts: { ...get().posts, [post]: f } });
      return {
        posts: {},
        want: (post, quiet = false) => {
          const f = get().posts[post];
          if (f?.state === 'ready' && fresh(f)) return;
          if (f?.state === 'finding' || f?.state === 'ask') {
            // A screen needs it now: it may ask the person after all.
            if (f.quiet && !quiet) put(post, { ...f, quiet: false });
            return;
          }
          // A failure is tried again when the person taps Try again, or when a screen needs a video a tile gave up on.
          if (f?.state === 'failed' && (quiet || !f.quiet)) return;
          streamLog(`Finding the video of ${shortPost(post)}${quiet ? ' for its tile' : ''}`);
          // Keep the old address playing while the new one is found.
          put(post, { state: 'finding', address: f?.address, until: f?.until, at: Date.now(), tries: 1, quiet });
        },
        found: (post, address) => {
          const until = streamExpiry(address)?.getTime() ?? Date.now() + DEFAULT_LIFE_MS;
          streamLog(`Found the video of ${shortPost(post)}; it works for ${Math.round((until - Date.now()) / 3_600_000)} h`);
          put(post, { state: 'ready', address, until, at: Date.now() });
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
          put(post, { state: 'finding', at: Date.now(), tries: 1 });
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

/**
 * The workout as the screens play it: streamed parts get the video address found on this phone, so
 * the clip players, stills and trimmer work unchanged. For showing only: saving goes through the
 * store, which drops these addresses again (see dropStreamAddresses).
 */
export function useResolvedWorkout<W extends Workout | undefined>(workout: W): W {
  const posts = useStreamAddresses((s) => s.posts);
  const wanted = postsOf(workout).join('\n');
  useEffect(() => {
    if (!wanted) return;
    const { want } = useStreamAddresses.getState();
    for (const post of wanted.split('\n')) want(post);
  }, [wanted]);
  return useMemo(() => {
    if (!workout || (!wanted.length && !hasTikTok(workout))) return workout;
    const addressOf = (post: string) => posts[post]?.address;
    return {
      ...workout,
      source: withStreamVideo(workout.source, addressOf),
      blocks: workout.blocks.map((b) => (b.source?.streamed ? { ...b, source: withStreamVideo(b.source, addressOf) } : b)),
    } as W;
  }, [workout, posts, wanted]);
}

const hasTikTok = (w: Workout) => [w.source, ...w.blocks.map((b) => b.source)].some((s) => s?.streamed && s.url && tiktokId(s.url));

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
 * is on screen. Instagram and the web only: TikTok's player is too heavy for a tile, which keeps its cover.
 */
export function useTileStream(workout: Workout, onScreen: boolean): string | null {
  const post = postsOf(workout)[0] ?? null;
  const finding = useStreamAddresses((s) => (post ? s.posts[post] : undefined));
  useEffect(() => {
    if (!post || !onScreen) return;
    const timer = setTimeout(() => useStreamAddresses.getState().want(post, true), TILE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [post, onScreen]);
  return finding?.address && (finding.until ?? 0) > Date.now() ? finding.address : null;
}
