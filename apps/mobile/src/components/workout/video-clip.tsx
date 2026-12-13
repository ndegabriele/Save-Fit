import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Image } from 'expo-image';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from 'heroui-native';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Play } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { StreamPlayer, type StreamPlayerHandle } from '@/components/workout/stream-player';
import { mediaUrl } from '@/lib/api';
import { officialOf, officialSource, type OfficialVideo, type StreamMessage } from '@/lib/stream';
import { mayTakeSlot, playerRefused, playerSource, useTikTokSlot, useTikTokVideos } from '@/lib/stream-video';

type Clip = { start: number; end: number };

/** Longest a clip's picture stands in for TikTok's or YouTube's player, if it never says it's playing the clip. */
const LIVE_WAIT_MS = 8000;
/** Our player's clip shows a spinner over its picture once it has taken this long to show its first frame. */
const SPINNER_AFTER_MS = 400;

type OfficialOptions = {
  /** On the screen in front of all others (the workout player): it takes TikTok's one player from clips on the screens under it. */
  front?: boolean;
  /**
   * A picture of the clip (the move's kept still, or the video's cover), shown in place of TikTok's or
   * YouTube's player until it plays the clip (it shows its own loading first), while it's paused (it shows
   * its own panels then), and while another clip has the player.
   */
  poster?: string | null;
  /** TikTok and YouTube: only the picture, never a second player (each is a whole web page that loads again every time). */
  still?: boolean;
};

/**
 * Loops one segment of the coach's video (clip.start → clip.end), muted.
 * Lets people glance at the form while they move.
 */
export function VideoClip({
  uri,
  clip,
  paused,
  height,
  width,
  className,
  front,
  poster,
  still,
}: { uri: string; clip: Clip | null | undefined; paused: boolean; height?: number; width?: number; className?: string } & OfficialOptions) {
  const official = officialOf(uri);
  if (official && still) return <OfficialPoster poster={poster} height={height} width={width} className={className} />;
  if (official) return <OfficialSlotClip video={official} clip={clip} paused={paused} height={height} width={width} className={className} front={front} poster={poster} />;
  // A new video starts with its picture again.
  return <NativeClip key={uri} uri={uri} clip={clip} paused={paused} height={height} width={width} className={className} poster={poster} />;
}

/** One move's clip for ClipDeck: the video it plays from, its times, and its picture. */
export type DeckClip = { uri: string; clip: Clip | null | undefined; poster?: string | null };

/**
 * The workout player's clip, with the moves either side of it loading out of sight. A carousel's moves
 * each play from their own video, and a new player for every move had to load its video first, so each
 * clip came in late (Nick, Dec 12). Here the next (and previous) move's video is already open, keyed by its
 * address, and slides in front the moment its move starts. Moves from the same video share one player, as
 * before. TikTok and YouTube play in their own one player, so they get no neighbours.
 */
export function ClipDeck({
  current,
  around,
  paused,
  height,
  width,
  className,
  front,
  still,
  warming,
}: {
  current: DeckClip;
  around: (DeckClip | null)[];
  paused: boolean;
  height?: number;
  width?: number;
  className?: string;
  /** The workout's start countdown is up in front: the first clip loads too, and starts when the countdown ends. */
  warming?: boolean;
} & Pick<OfficialOptions, 'front' | 'still'>) {
  if (officialOf(current.uri)) {
    return <VideoClip uri={current.uri} clip={current.clip} paused={paused} height={height} width={width} className={className} front={front} still={still} poster={current.poster} />;
  }
  const seen = new Set([current.uri]);
  const ahead = around.filter((c): c is DeckClip => {
    if (!c || seen.has(c.uri) || officialOf(c.uri)) return false;
    seen.add(c.uri);
    return true;
  });
  // The current clip sits on top and covers the others (it's opaque even while loading), which stay fully
  // drawn underneath so iOS shows their first frame. Sorted by address, so a clip keeps its place (and its player) as it moves from ahead to current.
  const all = [current, ...ahead].sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
  return (
    <View className={cn('overflow-hidden', className)} style={{ height, width }}>
      {all.map((c) => {
        const on = c.uri === current.uri;
        return (
          <View key={c.uri} style={[StyleSheet.absoluteFill, { zIndex: on ? 1 : 0 }]} pointerEvents={on ? 'auto' : 'none'}>
            <NativeClip uri={c.uri} clip={c.clip} paused={on ? paused : true} preload={!on || warming} stacked className={cn('flex-1', className)} poster={c.poster} />
          </View>
        );
      })}
    </View>
  );
}

/** TikTok's or YouTube's video as a picture only: its cover, or black. */
function OfficialPoster({ poster, height, width, className }: { poster?: string | null; height?: number; width?: number; className?: string }) {
  const src = mediaUrl(poster);
  return (
    <View className={cn('overflow-hidden rounded-[28px] bg-black', className)} style={{ height, width }}>
      {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
    </View>
  );
}

/**
 * Our own player. The clip's picture (`poster`), when there is one, shows until the first frame does, with
 * a spinner while it loads, so a slow connection never looks like a still that won't play. A TikTok video
 * our player can't play (TikTok refused its cookie) goes back to TikTok's own player.
 */
function NativeClip({
  uri,
  clip,
  paused,
  height,
  width,
  className,
  poster,
  preload,
  stacked,
}: {
  uri: string;
  clip: Clip | null | undefined;
  paused: boolean;
  height?: number;
  width?: number;
  className?: string;
  poster?: string | null;
  /**
   * Out of sight, loading ahead (ClipDeck): it plays, muted, only until its first frame shows, then waits at
   * the clip's start. A paused player that was never played doesn't load these videos on iOS (see
   * lib/item-videos), so it has to play for a moment.
   */
  preload?: boolean;
  /** One of ClipDeck's clips, drawn over each other: Android needs a texture view there (expo-video known issue). */
  stacked?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState(false);
  // The spinner only for a load you'd notice: a clip that opens at once never flashes one.
  const [slow, setSlow] = useState(false);
  const picture = shown ? null : mediaUrl(poster);
  // Whether it should play now: a clip loading ahead only until its first frame is in.
  // Warm: it has played a little (its first frame showed, or half a second went by), so it's loaded enough.
  const [warm, setWarm] = useState(false);
  const playing = preload ? !warm && !shown : !paused;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  useEffect(() => {
    if (shown || paused || preload) return;
    const timer = setTimeout(() => setSlow(true), SPINNER_AFTER_MS);
    return () => clearTimeout(timer);
  }, [shown, paused, preload]);
  const player = useVideoPlayer(playerSource(uri), (p) => {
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
    if (playing) player.play();
    else {
      player.pause();
      // Loaded ahead: it waits at the clip's start, so it begins there the moment it's on screen.
      if (preload && clip) player.currentTime = clip.start;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, playing]);

  // play() before the video has loaded can be lost on iOS: start it once it's ready.
  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (status === 'error') {
      setFailed(true);
      playerRefused(uri, error?.message);
    }
    if (status === 'readyToPlay' && playingRef.current && !player.playing) {
      if (clip) player.currentTime = clip.start;
      player.play();
    }
  });

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (preload && !warm && currentTime >= (clip?.start ?? 0) + 0.5) setWarm(true);
    if (clip && (currentTime >= clip.end - 0.03 || currentTime < clip.start - 0.5)) player.currentTime = clip.start;
  });

  useEventListener(player, 'playToEnd', () => {
    player.currentTime = clip?.start ?? 0;
    if (playingRef.current) player.play();
  });

  return (
    <View className={cn('overflow-hidden rounded-[28px] bg-surface-secondary', className)} style={{ height, width }}>
      <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="cover" nativeControls={false} surfaceType={stacked ? 'textureView' : undefined} onFirstFrameRender={() => setShown(true)} />
      {picture ? <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      {slow && !shown && !paused && !preload && !failed ? (
        <View style={StyleSheet.absoluteFill} className="items-center justify-center" pointerEvents="none">
          <View className="size-10 items-center justify-center rounded-full bg-black/35">
            <ActivityIndicator color="#FFFFFF" />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * A streamed TikTok's or YouTube video's clip, sharing the one official player (see useTikTokSlot): it
 * takes the player when it's asked to play and nobody else is playing; otherwise it shows a play button
 * that takes it.
 */
function OfficialSlotClip(props: { video: OfficialVideo; clip: Clip | null | undefined; paused: boolean; height?: number; width?: number; className?: string } & OfficialOptions) {
  const key = useId();
  const holder = useTikTokSlot((s) => s.holder);
  const idle = useTikTokSlot((s) => s.idle);
  const holderFront = useTikTokSlot((s) => s.front);
  // The phone is reading TikTok's page for our own player: TikTok's player doesn't load meanwhile.
  const reading = useTikTokVideos((s) => props.video.platform === 'tiktok' && s.videos[props.video.id]?.state === 'finding');
  const mine = holder === key;
  const front = !!props.front;

  useEffect(() => {
    const slot = useTikTokSlot.getState();
    if (mine) slot.rest(key, props.paused || reading);
    else if (!props.paused && !reading && mayTakeSlot(slot, front)) slot.take(key, front);
  }, [key, mine, holder, idle, holderFront, front, props.paused, reading]);
  useEffect(() => () => useTikTokSlot.getState().free(key), [key]);

  const poster = mediaUrl(props.poster);
  if (reading) {
    return (
      <View className={cn('items-center justify-center overflow-hidden rounded-[28px] bg-black', props.className)} style={{ height: props.height, width: props.width }}>
        {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        {props.paused ? null : <ActivityIndicator color="#FFFFFF" />}
      </View>
    );
  }
  if (mine) return <OfficialClip {...props} />;
  return (
    <View className={cn('overflow-hidden rounded-[28px] bg-black', props.className)} style={{ height: props.height, width: props.width }}>
      {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      <Tappable onPress={() => useTikTokSlot.getState().take(key, front)} accessibilityLabel="Play the clip" className="flex-1">
        <View className="flex-1 items-center justify-center">
          <View className="size-11 items-center justify-center rounded-full bg-white/20">
            <Icon icon={Play} size={20} color="#FFFFFF" />
          </View>
        </View>
      </Tappable>
    </View>
  );
}

/**
 * A streamed TikTok's or YouTube video's clip: only their own players play their videos, so this is that
 * player, muted and looping the clip through its official commands. Taps go to the card around it, as
 * with our own player.
 */
function OfficialClip({ video, clip, paused, height, width, className, poster }: { video: OfficialVideo; clip: Clip | null | undefined; paused: boolean; height?: number; width?: number; className?: string } & OfficialOptions) {
  const player = useRef<StreamPlayerHandle>(null);
  const ready = useRef(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const source = useMemo(() => officialSource(video), [video.platform, video.id]);
  const latest = useRef({ clip, paused });
  latest.current = { clip, paused };
  // The clip's picture stands in until the player plays the clip: before that it shows its own loading.
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (live) return;
    const id = setTimeout(() => setLive(true), LIVE_WAIT_MS);
    return () => clearTimeout(id);
  }, [live]);

  useEffect(() => {
    if (ready.current) player.current?.send(paused ? { type: 'pause' } : { type: 'play' });
  }, [paused]);

  useEffect(() => {
    if (ready.current && clip) player.current?.send({ type: 'clip', clip, loop: true });
  }, [clip?.start, clip?.end, clip]);

  const onMessage = (m: StreamMessage) => {
    if (m.type === 'time') {
      const c = latest.current.clip;
      if (!live && !m.paused && (!c || (m.t >= c.start - 0.25 && m.t < c.end))) setLive(true);
      return;
    }
    if (m.type !== 'ready' || ready.current) return;
    ready.current = true;
    const { clip: c, paused: p } = latest.current;
    player.current?.send({ type: 'mute', on: true });
    if (c) player.current?.send({ type: 'clip', clip: c, loop: true });
    player.current?.send(p ? { type: 'pause' } : { type: 'play' });
  };

  const cover = paused || !live ? mediaUrl(poster) : null;
  return (
    <View pointerEvents="none" className={cn('overflow-hidden rounded-[28px] bg-black', className)} style={{ height, width }}>
      {/* Our helper inside TikTok's player reports its time often, so a clip loops back on time (iOS). */}
      <StreamPlayer ref={player} source={source} onMessage={onMessage} tiktokFrame />
      {/* Paused, TikTok's player shows its "More videos" panel: the clip's picture stands in until it plays again. */}
      {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      {!live && !paused ? (
        <View style={StyleSheet.absoluteFill} className="items-center justify-center">
          <ActivityIndicator color="#FFFFFF" />
        </View>
      ) : null}
    </View>
  );
}
