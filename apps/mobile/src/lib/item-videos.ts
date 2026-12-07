import { createVideoPlayer, type VideoPlayer, type VideoThumbnail } from 'expo-video';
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
      const timer = setTimeout(() => done(new Error('the video didn’t open in time')), timeoutMs);
      function done(e?: Error) {
        clearTimeout(timer);
        sub.remove();
        if (e) reject(e);
        else resolve();
      }
      // It may have opened between creating it and listening.
      if (player.status === 'readyToPlay') done();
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
export type ItemVideo = { item: number; uri: string; headers?: Record<string, string> };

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
  { coverWidth = 0 }: { coverWidth?: number } = {},
): Promise<CarouselRead> {
  const open: { item: number; player: VideoPlayer; d: number; start: number }[] = [];
  const frames: CarouselRead['frames'] = [];
  const marks: CarouselRead['marks'] = [];
  try {
    let total = 0;
    for (const v of videos) {
      try {
        const player = await openVideo(v.uri, undefined, v.headers);
        const d = player.duration;
        if (!(d > 0)) {
          player.release();
          log(`Video ${v.item + 1} of the post has no length: left out`);
          continue;
        }
        open.push({ item: v.item, player, d, start: total });
        total += d;
      } catch (e) {
        log(`Video ${v.item + 1} of the post didn’t open: ${(e as Error).message}`);
      }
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
    };
  } finally {
    for (const o of open) o.player.release();
  }
}
