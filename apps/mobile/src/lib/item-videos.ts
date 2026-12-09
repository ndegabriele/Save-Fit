import { createVideoPlayer, type VideoPlayer, type VideoThumbnail } from 'expo-video';
import { videoTag } from './post-data';
import { askVideo } from './post-info';
import { streamFrameTimes, streamMarkTimes } from './stream';

/**
 * A carousel's videos, read by the phone the way it reads a single streamed video: each opens in a
 * player of its own (not on screen), and stills and marks are taken along the videos as if they played
 * one after another, which is how the import times its clips (the server finds cuts the same way, and
 * where one video ends is always a cut). Nothing of any video is kept.
 */

/**
 * Frames from a streamed video, asked for again when iOS can't read the video for a moment: reading a
 * reel's address over the network now and then fails with "Cannot Open" (the video's server dropped
 * the request), and a second try a moment later almost always works.
 */
export async function thumbnails(
  player: VideoPlayer,
  times: number[],
  options: { maxWidth: number },
  tries = 3,
): Promise<VideoThumbnail[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await player.generateThumbnailsAsync(times, options);
    } catch (e) {
      if (attempt >= tries) throw e;
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
}

/** The message shown when a video's frames couldn't be read even after trying again. */
export const UNREADABLE_VIDEO = 'The phone couldn’t read the video just now (a network hiccup). Tap Save again.';

/** Opens a video in a player of its own and waits until it can give frames. Release it when done. */
export async function openVideo(uri: string, timeoutMs = 20_000, headers?: Record<string, string>): Promise<VideoPlayer> {
  const player = createVideoPlayer(headers ? { uri, headers } : { uri });
  player.muted = true;
  if (player.status === 'readyToPlay') return player;
  try {
    await new Promise<void>((resolve, reject) => {
      const sub = player.addListener('statusChange', ({ status, error }) => {
        if (status === 'readyToPlay') done();
        else if (status === 'error') done(new Error(error?.message ?? 'the video didn’t open'));
      });
      // Opened, but nothing buffered yet: a paused player in no view may never buffer some videos (an
      // Instagram carousel's slides stay "loading" for good), and its frames don't need it. Its length is known.
      const loaded = player.addListener('sourceLoad', ({ duration }) => {
        if (duration > 0) done();
      });
      const timer = setTimeout(() => done(new Error('the video didn’t open in time')), timeoutMs);
      function done(e?: Error) {
        clearTimeout(timer);
        sub.remove();
        loaded.remove();
        if (e) reject(e);
        else resolve();
      }
      // It may have opened between creating it and listening.
      if (player.status === 'readyToPlay' || player.duration > 0) done();
    });
  } catch (e) {
    player.release();
    throw e;
  }
  return player;
}

/** Where a still really landed in its video (the frame it shows). */
const landed = (still: VideoThumbnail) => (Number.isFinite(still.actualTime) ? still.actualTime : still.requestedTime);

/** `headers`: what our player sends with its requests (a TikTok's visitor cookie). */
/** `alts`: other addresses of the same video, tried in turn when `uri` won't open. */
export type ItemVideo = { item: number; uri: string; alts?: string[]; headers?: Record<string, string> };

/** Longest a carousel's video gets to open: they open side by side, so a bad one never holds up the rest for long. */
const ITEM_OPEN_MS = 12_000;

export type CarouselRead = {
  /** Stills and marks as JPEG files, with their times along the videos played one after another. */
  frames: { uri: string; t: number }[];
  marks: { uri: string; t: number }[];
  /** Each video's length, by item. */
  durations: Map<number, number>;
  /** Where the second, third… video starts along them. */
  starts: number[];
  total: number;
  /** A bigger still of the first video, for the workout's cover, when asked for. */
  cover: string | null;
  /** The address each video opened from, by item (an alternative when the first wouldn't). */
  opened: Map<number, string>;
};

/**
 * Stills (one a second, as for one video) and marks (four a second, within `markBudgetMs`) along a
 * carousel's videos. `jpeg` saves a still as a JPEG file. Videos that don't open are left out, and said so.
 */
export async function readItemVideos(
  videos: ItemVideo[],
  jpeg: (still: VideoThumbnail, compress: number) => Promise<string>,
  log: (line: string) => void,
  markBudgetMs: number,
  { coverWidth = 0, oneByOne = false }: { coverWidth?: number; oneByOne?: boolean } = {},
): Promise<CarouselRead> {
  const open: { item: number; player: VideoPlayer; d: number; start: number }[] = [];
  const frames: CarouselRead['frames'] = [];
  const marks: CarouselRead['marks'] = [];
  try {
    let total = 0;
    const opened = new Map<number, string>();
    // Side by side: one video that won't open costs seconds, not seconds times the videos. One by one
    // (a second try), each gets the time a single video gets, with the network to itself.
    const tryOne = async (v: ItemVideo) => {
      const single = videos.length === 1 || oneByOne;
      for (const uri of [v.uri, ...(v.alts ?? [])]) {
        try {
          const player = await openVideo(uri, single ? undefined : ITEM_OPEN_MS, v.headers);
          if (!(player.duration > 0)) {
            player.release();
            log(`Video ${v.item + 1} of the post has no length: left out`);
            return null;
          }
          if (uri !== v.uri) log(`Video ${v.item + 1} of the post opened from another of its addresses (${videoTag(uri) ?? 'no encoding named'})`);
          return { v, uri, player };
        } catch (e) {
          const answer = await askVideo(uri, v.headers ?? {});
          log(`Video ${v.item + 1} of the post didn’t open: ${(e as Error).message} (its address answers ${answer.line}; encoding ${videoTag(uri) ?? 'not named'})`);
        }
      }
      return null;
    };
    const tried: Awaited<ReturnType<typeof tryOne>>[] = [];
    if (oneByOne) for (const v of videos) tried.push(await tryOne(v));
    else tried.push(...(await Promise.all(videos.map(tryOne))));
    // In the post's order, as if they played one after another.
    for (const t of tried) {
      if (!t) continue;
      const d = t.player.duration;
      open.push({ item: t.v.item, player: t.player, d, start: total });
      opened.set(t.v.item, t.uri);
      total += d;
    }
    /** Which video a time along them is in, and the time in that video. */
    const place = (t: number) => {
      const k = open.findIndex((o) => t < o.start + o.d);
      const o = open[k < 0 ? open.length - 1 : k]!;
      return { o, local: Math.min(Math.max(0, t - o.start), o.d - 0.05) };
    };
    const take = async (times: number[], width: number, compress: number, into: { uri: string; t: number }[], digits: number, until = Infinity) => {
      for (const o of open) {
        const mine = times.map(place).filter((p) => p.o === o).map((p) => p.local);
        for (let i = 0; i < mine.length && Date.now() < until; i += 40) {
          let stills: VideoThumbnail[];
          try {
            stills = await thumbnails(o.player, mine.slice(i, i + 40), { maxWidth: width });
          } catch (e) {
            // Marks only help find camera cuts: the import goes on without the rest of them.
            if (until !== Infinity) {
              log(`Stopped taking marks: ${(e as Error).message}`);
              return;
            }
            throw new Error(UNREADABLE_VIDEO);
          }
          const files = await Promise.all(stills.map((s) => jpeg(s, compress)));
          stills.forEach((s, k) => into.push({ uri: files[k]!, t: Math.round((o.start + landed(s)) * 10 ** digits) / 10 ** digits }));
        }
      }
    };
    let cover: string | null = null;
    if (open.length) {
      await take(streamFrameTimes(total), 512, 0.7, frames, 1);
      await take(streamMarkTimes(total), 64, 0.5, marks, 3, Date.now() + markBudgetMs);
      if (coverWidth) {
        const first = open[0]!;
        try {
          const [big] = await thumbnails(first.player, [Math.min(1.5, first.d / 2)], { maxWidth: coverWidth });
          if (big) cover = await jpeg(big, 0.8);
        } catch (e) {
          log(`No bigger still for the cover: ${(e as Error).message}`);
        }
      }
    }
    return {
      frames,
      marks,
      durations: new Map(open.map((o) => [o.item, o.d])),
      starts: open.slice(1).map((o) => Math.round(o.start * 1000) / 1000),
      total,
      cover,
      opened,
    };
  } finally {
    for (const o of open) o.player.release();
  }
}
