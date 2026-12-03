import { useEventListener } from 'expo';
import { useVideoPlayer, type VideoThumbnail } from 'expo-video';
import { useState } from 'react';
import { Platform } from 'react-native';
import { mediaUrl } from '@/lib/api';

type Clip = { start: number; end: number };

/**
 * Still frames for a list of clips from one coach video: one player that never plays or shows
 * per video grabs a frame a moment into each clip. Lets a carousel show every move without
 * a live player per card. Returns null for a clip until its frame is ready (and always on web,
 * where expo-video can't make thumbnails).
 */
export function useClipPosters(uri: string | null | undefined, clips: (Clip | null | undefined)[]): (VideoThumbnail | null)[] {
  const src = Platform.OS === 'web' ? null : mediaUrl(uri);
  const [frames, setFrames] = useState<(VideoThumbnail | null)[]>([]);
  const player = useVideoPlayer(src ? { uri: src } : null, (p) => {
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
