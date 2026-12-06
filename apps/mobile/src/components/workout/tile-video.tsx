import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { playerRefused, playerSource } from '@/lib/stream-video';

/**
 * Muted, looping background video for a workout tile. The library mounts it only while the
 * tile is on screen; it never plays when the system asks for reduced motion.
 */
export function TileVideo({ uri }: { uri: string }) {
  const reduceMotion = useReducedMotion();
  // A TikTok's address goes with TikTok's visitor cookie (lib/stream-video).
  const player = useVideoPlayer(playerSource(uri), (p) => {
    p.muted = true;
    p.loop = true;
  });

  useEffect(() => {
    if (!reduceMotion) player.play();
    else player.pause();
  }, [player, reduceMotion]);

  // A freshly made player may not be ready when play() is first called, and iOS can pause it
  // (audio session change, coming back from the background): start it again once it can play.
  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (status === 'error') playerRefused(uri, error?.message);
    if (status === 'readyToPlay' && !reduceMotion && !player.playing) player.play();
  });
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (!isPlaying && !reduceMotion && player.status === 'readyToPlay') player.play();
  });

  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} />;
}
