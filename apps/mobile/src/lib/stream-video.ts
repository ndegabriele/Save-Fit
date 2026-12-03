import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { postToFind, streamExpiry, tiktokId, withStreamVideo } from './stream';
import type { Workout } from './types';

/**
 * Streamed posts: the phone finds the original video each time a workout opens, instead of keeping
 * a copy. Instagram (and most sites) hand over a plain address that our own player streams, so the
 * clips, stills and trimmer work as before. TikTok only plays in TikTok's own player, so its videos
 * get a "tiktok:<id>" stand-in (lib/stream) that the clip players turn into that player.
 *
 * The addresses live in memory only: they run out after a day or two and are never saved.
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

/** Where finding one post's video stands. `ask`: the site wants the person (its cookie question, a tap). */
export type Finding = { state: 'finding' | 'ask' | 'ready' | 'failed'; address?: string; until?: number; error?: string; at: number };

type StreamAddresses = {
  posts: Record<string, Finding>;
  /** Find this post's video, unless a fresh enough address is already known. */
  want: (post: string) => void;
  found: (post: string, address: string) => void;
  ask: (post: string) => void;
  fail: (post: string, error: string) => void;
  retry: (post: string) => void;
};

/** An address in use is found again this long before it runs out. */
const MARGIN_MS = 15 * 60_000;
/** How long to trust an address that doesn't say when it runs out. */
const DEFAULT_LIFE_MS = 6 * 3_600_000;

export const useStreamAddresses = create<StreamAddresses>()((set, get) => {
  const put = (post: string, f: Finding) => set({ posts: { ...get().posts, [post]: f } });
  return {
    posts: {},
    want: (post) => {
      const f = get().posts[post];
      // Already on it, or waiting for the person; a failure is only tried again when asked.
      if (f && f.state !== 'ready') return;
      if (f?.address && (f.until ?? 0) - MARGIN_MS > Date.now()) return;
      // Keep the old address playing while the new one is found.
      put(post, { state: 'finding', address: f?.address, until: f?.until, at: Date.now() });
    },
    found: (post, address) => put(post, { state: 'ready', address, until: streamExpiry(address)?.getTime() ?? Date.now() + DEFAULT_LIFE_MS, at: Date.now() }),
    ask: (post) => {
      const f = get().posts[post];
      if (f && f.state !== 'ready') put(post, { ...f, state: 'ask' });
    },
    fail: (post, error) => {
      const f = get().posts[post];
      if (f && f.state !== 'ready') put(post, { ...f, state: 'failed', error });
    },
    retry: (post) => put(post, { state: 'finding', at: Date.now() }),
  };
});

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
