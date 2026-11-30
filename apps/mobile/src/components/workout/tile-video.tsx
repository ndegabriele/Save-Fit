import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { mediaUrl } from '@/lib/api';

/**
 * Muted, looping background video for a workout tile. The library mounts it only while the
 * tile is on screen; it never plays when the system asks for reduced motion.
 */
export function TileVideo({ uri }: { uri: string }) {
  const reduceMotion = useReducedMotion();
  const src = mediaUrl(uri);
  const player = useVideoPlayer(src ? { uri: src } : null, (p) => {
    p.muted = true;
    p.loop = true;
  });

  useEffect(() => {
    if (!reduceMotion) player.play();
    else player.pause();
  }, [player, reduceMotion]);

  // A freshly made player may not be ready when play() is first called, and iOS can pause it
  // (audio session change, coming back from the background): start it again once it can play.
  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'readyToPlay' && !reduceMotion && !player.playing) player.play();
  });
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (!isPlaying && !reduceMotion && player.status === 'readyToPlay') player.play();
  });

  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} />;
}
