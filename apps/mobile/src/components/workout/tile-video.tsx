import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { playerRefused, playerSource } from '@/lib/stream-video';

/**
 * Muted, looping background video for a workout tile. Pass a uri only while the tile is on screen
 * (each player is a decoder and a download); it never plays when the system asks for reduced motion.
 * One player can show in several `TileVideoView`s at once (the picture and the card's glass behind it), decoded once.
 */
export function useTilePlayer(uri: string | null): VideoPlayer | null {
  const reduceMotion = useReducedMotion();
  // A TikTok's address goes with TikTok's visitor cookie (lib/stream-video).
  const player = useVideoPlayer(uri ? playerSource(uri) : null, (p) => {
    p.muted = true;
    p.loop = true;
  });

  useEffect(() => {
    if (!uri) return;
    if (!reduceMotion) player.play();
    else player.pause();
  }, [player, reduceMotion, uri]);

  // A freshly made player may not be ready when play() is first called, and iOS can pause it
  // (audio session change, coming back from the background): start it again once it can play.
  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (!uri) return;
    if (status === 'error') playerRefused(uri, error?.message);
    if (status === 'readyToPlay' && !reduceMotion && !player.playing) player.play();
  });
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (uri && !isPlaying && !reduceMotion && player.status === 'readyToPlay') player.play();
  });

  return uri ? player : null;
}

export function TileVideoView({ player }: { player: VideoPlayer }) {
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} />;
}
