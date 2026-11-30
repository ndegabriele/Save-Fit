import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { cn } from 'heroui-native';
import { View } from 'react-native';
import { mediaUrl } from '@/lib/api';

/**
 * Loops one segment of the coach's video (clip.start → clip.end), muted.
 * Lets people glance at the form while they move.
 */
export function VideoClip({ uri, clip, paused, height, width, className }: { uri: string; clip: { start: number; end: number } | null | undefined; paused: boolean; height?: number; width?: number; className?: string }) {
  const src = mediaUrl(uri);
  const player = useVideoPlayer(src ? { uri: src } : null, (p) => {
    p.muted = true;
    p.loop = !clip;
    // Checked often so the loop jumps back before the next move's first frames show.
    p.timeUpdateEventInterval = 0.05;
  });

  useEffect(() => {
    if (!clip) return;
    player.currentTime = clip.start;
    player.loop = false;
  }, [player, clip?.start, clip?.end, clip]);

  useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [player, paused]);

  // play() before the video has loaded can be lost on iOS: start it once it's ready.
  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'readyToPlay' && !paused && !player.playing) {
      if (clip) player.currentTime = clip.start;
      player.play();
    }
  });

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (clip && (currentTime >= clip.end - 0.03 || currentTime < clip.start - 0.5)) player.currentTime = clip.start;
  });

  useEventListener(player, 'playToEnd', () => {
    player.currentTime = clip?.start ?? 0;
    player.play();
  });

  return (
    <View className={cn('overflow-hidden rounded-[28px] bg-surface-secondary', className)} style={{ height, width }}>
      <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="cover" nativeControls={false} />
    </View>
  );
}
