import { useEventListener } from 'expo';
import { useVideoPlayer, type VideoPlayer, type VideoThumbnail } from 'expo-video';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { mediaUrl } from '@/lib/api';
import { openVideo } from '@/lib/item-videos';
import { playerSource } from '@/lib/stream-video';

type Clip = { start: number; end: number };

/**
 * Still frames for a list of clips from one coach video: one player that never plays or shows
 * per video grabs a frame a moment into each clip. Lets a carousel show every move without
 * a live player per card. Returns null for a clip until its frame is ready (and always on web,
 * where expo-video can't make thumbnails).
 */
export function useClipPosters(uri: string | null | undefined, clips: (Clip | null | undefined)[]): (VideoThumbnail | null)[] {
  // A TikTok's address goes with TikTok's visitor cookie (lib/stream-video).
  const source = Platform.OS === 'web' ? null : playerSource(uri);
  const [frames, setFrames] = useState<(VideoThumbnail | null)[]>([]);
  const player = useVideoPlayer(source, (p) => {
    p.muted = true;
  });

  useEventListener(player, 'statusChange', ({ status }) => {
    if (status !== 'readyToPlay' || frames.length) return;
    const wanted = clips.map((c, i) => (c ? { i, t: Math.min(c.start + 0.4, (c.start + c.end) / 2) } : null)).filter((x): x is { i: number; t: number } => Boolean(x));
    if (!wanted.length) return;
    player
      .generateThumbnailsAsync(
        wanted.map((w) => w.t),
        { maxWidth: 480 },
      )
      .then((thumbs) => {
        const out: (VideoThumbnail | null)[] = clips.map(() => null);
        wanted.forEach((w, k) => (out[w.i] = thumbs[k] ?? null));
        setFrames(out);
      })
      .catch(() => {});
  });

  return clips.map((_, i) => frames[i] ?? null);
}

/**
 * The same for clips from several videos (a streamed carousel's): one player per video, each opened in
 * turn and let go once its frames are made. `uris` is each clip's own video.
 */
export function useItemPosters(uris: (string | null | undefined)[], clips: (Clip | null | undefined)[]): (VideoThumbnail | null)[] {
  const key = JSON.stringify([uris, clips.map((c) => (c ? [c.start, c.end] : null))]);
  const [frames, setFrames] = useState<{ key: string; list: (VideoThumbnail | null)[] }>({ key: '', list: [] });

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const groups = new Map<string, number[]>();
    uris.forEach((u, i) => {
      const src = mediaUrl(u);
      if (src && clips[i]) groups.set(src, [...(groups.get(src) ?? []), i]);
    });
    if (!groups.size) return;
    let live = true;
    let player: VideoPlayer | null = null;
    const out: (VideoThumbnail | null)[] = clips.map(() => null);
    void (async () => {
      for (const [src, idx] of groups) {
        if (!live) return;
        try {
          player = await openVideo(src);
          if (!live) return;
          const thumbs = await player.generateThumbnailsAsync(
            idx.map((i) => {
              const c = clips[i]!;
              return Math.min(c.start + 0.4, (c.start + c.end) / 2);
            }),
            { maxWidth: 480 },
          );
          idx.forEach((i, k) => (out[i] = thumbs[k] ?? null));
          if (live) setFrames({ key, list: [...out] });
        } catch {
          // That video's cards keep their plain tile.
        } finally {
          // The frames stand on their own: the next video opens in a player of its own.
          player?.release();
          player = null;
        }
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return clips.map((_, i) => (frames.key === key ? (frames.list[i] ?? null) : null));
}
