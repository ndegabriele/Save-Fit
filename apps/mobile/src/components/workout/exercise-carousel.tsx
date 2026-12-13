import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import { cn } from 'heroui-native';
import { useMemo } from 'react';
import { useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { FadeIn, ReduceMotion, type AnimatedRef } from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { Pause, Play, Plus, Scissors } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { useClipPosters, useItemPosters } from '@/components/workout/clip-posters';
import { VideoClip } from '@/components/workout/video-clip';
import { mediaUrl } from '@/lib/api';
import { shortDuration, workLabel } from '@/lib/format';
import { grid } from '@/lib/grid';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { clipVideo, hasItemVideos, officialOf, tiktokVideoPost } from '@/lib/stream';
import { CATEGORY_BG, CATEGORY_INK } from '@/lib/theme';
import type { Block, Category, Exercise, Workout } from '@/lib/types';

const GAP = 12;
const SIDE = 20;
/** The round buttons on a card: play and trim are the same size. */
const BTN = 48;

/** The coach video a block's clips come from. */
export const blockVideo = (block: Block, workout: Workout): string | null => (block.source ?? workout.source)?.videoUrl ?? null;

/** Key for one exercise on the page; also what `playing` holds. */
export const exKey = (block: Block, ex: Exercise) => `${block.id}:${ex.id}`;

/**
 * One block's exercises as a horizontal row of 3:4 cards (a peek of the next shows it scrolls).
 * A card shows a still of its clip (TikTok's and YouTube's: the one kept when it was saved, or the
 * post's cover); tap plays it (one at a time across the page, stops when scrolled away). The + beside
 * the name opens the how-to card, the scissors open the trimmer. A move with no clip is a plain tile
 * with its name. Lives on the workout page under each block's title.
 */
export function ExerciseCarousel({
  workout,
  block,
  playing,
  onPlaying,
  onInfo,
  onTrim,
  viewportWidth,
  scrollRef,
  stills,
  gutter = 0,
}: {
  workout: Workout;
  block: Block;
  playing: string | null;
  onPlaying: (key: string | null) => void;
  onInfo: (key: string) => void;
  onTrim: (key: string) => void;
  /** The screen's width when it isn't the window's (the intro shows the page inside a phone). */
  viewportWidth?: number;
  /** Lets the intro swipe the row itself. */
  scrollRef?: AnimatedRef<Animated.ScrollView>;
  /** Ready-made stills, one per move, used before generated ones (the intro's bundled clips). */
  stills?: (string | null)[];
  /** Tablet: the page's extra side space (useGutter), so the row reaches the screen edges. */
  gutter?: number;
}) {
  const window = useWindowDimensions();
  const width = viewportWidth ?? window.width;
  // Tablet: the page's content is a centred column but the row runs to both screen edges, its first card
  // lined up with the column. 0 on a phone (the row bleeds over the page's 20 pt padding only).
  const side = SIDE + gutter;
  const cardW = grid(Math.min(width * 0.52, 260));
  const cardH = grid((cardW * 4) / 3);
  const source = block.source ?? workout.source;
  // A carousel's clips each come from one of its videos; anything else's from the one video.
  const carousel = hasItemVideos(source);
  const clips = block.exercises.map((e) => e.clip);
  const posters = useClipPosters(carousel ? null : blockVideo(block, workout), clips);
  const itemPosters = useItemPosters(carousel ? block.exercises.map((e) => clipVideo(e, source)) : [], carousel ? clips : []);
  const offsets = useMemo(() => block.exercises.map((_, i) => i * (cardW + GAP)), [block.exercises, cardW]);
  // TikTok's and YouTube's players make no stills here: a workout saved before moves kept theirs shows its
  // cover, as a TikTok does until our own player has made its stills.
  const cover = source?.thumbnailUrl ?? null;
  const tiktok = Boolean(tiktokVideoPost(source));

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!playing) return;
    const i = block.exercises.findIndex((ex) => exKey(block, ex) === playing);
    if (i < 0) return;
    const x = e.nativeEvent.contentOffset.x;
    const left = i * (cardW + GAP);
    // Stop once less than half the card is still on screen.
    if (left + cardW / 2 < x || left + cardW / 2 > x + width - side) onPlaying(null);
  };

  return (
    <Animated.ScrollView
      ref={scrollRef}
      horizontal
      className="-mx-5"
      style={gutter ? { marginHorizontal: -side } : undefined}
      showsHorizontalScrollIndicator={false}
      decelerationRate="fast"
      snapToOffsets={offsets}
      onScroll={onScroll}
      scrollEventThrottle={64}
      contentContainerStyle={{ paddingHorizontal: side, gap: GAP }}
    >
      {block.exercises.map((ex, i) => {
        const key = exKey(block, ex);
        const video = clipVideo(ex, source);
        const kept = ex.still ?? (officialOf(video) || tiktok ? cover : null);
        return (
          <MoveCard
            key={key}
            n={i + 1}
            ex={ex}
            category={workout.category}
            video={video}
            poster={stills?.[i] ?? (carousel ? itemPosters[i] : posters[i]) ?? mediaUrl(kept)}
            still={kept}
            playing={playing === key}
            onToggle={() => onPlaying(playing === key ? null : key)}
            onInfo={() => onInfo(key)}
            onTrim={() => onTrim(key)}
            width={cardW}
            height={cardH}
          />
        );
      })}
    </Animated.ScrollView>
  );
}

function MoveCard({
  n,
  ex,
  category,
  video,
  poster,
  still,
  playing,
  onToggle,
  onInfo,
  onTrim,
  width,
  height,
}: {
  n: number;
  ex: Exercise;
  category: Category;
  /** The block's coach video; the card only plays when the move also has a clip. */
  video: string | null;
  poster: VideoThumbnail | string | null;
  /** The move's kept still (or the post's cover): TikTok's or YouTube's player shows it until the clip plays. */
  still: string | null;
  playing: boolean;
  onToggle: () => void;
  onInfo: () => void;
  onTrim: () => void;
  width: number;
  height: number;
}) {
  const work = `${ex.sets > 1 ? `${ex.sets} × ` : ''}${workLabel(ex)}${ex.perSide ? ' each side' : ''}`;
  const playable = Boolean(video && ex.clip);
  // Trim is there whenever there's a coach video, so a move with no clip yet can be given one.
  const trim = video ? <RoundButton icon={Scissors} label={`Trim the clip for ${ex.name}`} tone="glass" size={BTN} onPress={onTrim} className="absolute bottom-3 right-3" /> : null;

  const media = playable ? (
    <View style={{ width, height }}>
      <Tappable onPress={onToggle} scale={0.98} accessibilityLabel={`${playing ? 'Pause' : 'Play'} ${ex.name}`}>
        <View className="overflow-hidden rounded-[28px] bg-surface-secondary" style={{ width, height }}>
          {playing ? (
            <Animated.View entering={FadeIn.duration(DURATION.fast).easing(EASE_OUT).reduceMotion(ReduceMotion.System)} style={{ width, height }}>
              <VideoClip uri={video as string} clip={ex.clip} paused={false} width={width} height={height} className="rounded-[28px]" poster={still} />
            </Animated.View>
          ) : poster ? (
            <Image source={poster} style={{ width, height }} contentFit="cover" transition={160} />
          ) : (
            <View className={cn('flex-1', CATEGORY_BG[category])} />
          )}
          {/* The move's number sits centred over the play button below it, so the two read as one column. */}
          <View className="absolute left-5 top-5 size-8 items-center justify-center rounded-full bg-black/50">
            <AppText variant="label" className="text-white">
              {n}
            </AppText>
          </View>
          <View className="absolute bottom-3 left-3 items-center justify-center rounded-full bg-black/35" style={{ width: BTN, height: BTN }}>
            <Icon icon={playing ? Pause : Play} size={20} color="#FFFFFF" />
          </View>
        </View>
      </Tappable>
      {trim}
    </View>
  ) : (
    // No clip: just the move's name on a tile in the workout's colour.
    <View className={cn('items-center justify-center overflow-hidden rounded-[28px] p-5', CATEGORY_BG[category])} style={{ width, height }}>
      <AppText variant="title" numberOfLines={4} className={cn('text-center', CATEGORY_INK[category])}>
        {ex.name}
      </AppText>
      {trim}
    </View>
  );

  return (
    <View style={{ width }} className="gap-3">
      {media}
      <View className="flex-row items-start gap-2 pl-1">
        <View className="flex-1 gap-1">
          <AppText variant="headline" numberOfLines={2}>
            {ex.name}
          </AppText>
          <AppText variant="caption" className="text-[14px] leading-[20px]">
            {work}
            {ex.restSec ? ` · ${shortDuration(ex.restSec)} rest` : ''}
          </AppText>
        </View>
        {/* Opens the how-to card for this move: solid and full size so it reads as a button (Nick, 2026-12-01). */}
        <RoundButton icon={Plus} label={`How to do ${ex.name}`} tone="inverse" size={40} onPress={onInfo} />
      </View>
    </View>
  );
}
