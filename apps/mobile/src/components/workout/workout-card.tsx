import { cn } from 'heroui-native';
import { AlertTriangle, Play, RotateCcw, Trash2, X } from '@/components/ui/icons';
import { memo, useEffect } from 'react';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { CoachTile } from '@/components/ui/avatar';
import { FitnessWord } from '@/components/ui/fitness-word';
import { Icon } from '@/components/ui/icon';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { mediaUrl } from '@/lib/api';
import { CATEGORY_LABEL, DIFFICULTY_LABEL, creatorLine, plural, timingLabel } from '@/lib/format';
import { EASE_IN_OUT } from '@/lib/motion';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { CATEGORY_BG, CATEGORY_GLOW, CATEGORY_INK, CATEGORY_TINT_INK } from '@/lib/theme';
import { useTileStream } from '@/lib/stream-video';
import { useDarkTheme } from '@/lib/use-dark-theme';
import type { Workout } from '@/lib/types';
import { Pill } from './category-pill';
import { StatusTag } from './status-tag';
import { EquipmentIcons } from './equipment-tag';
import { FavoriteButton } from './favorite-button';
import { workoutThumbnail, workoutVideo } from './thumb';
import { TileVideoView, useTilePlayer } from './tile-video';

const FILL = { flex: 1 } as const;
/** The picture's height: tall enough to show the top of the video above the title. */
const HERO = { height: 264 } as const;
const GLASS_BLUR = 60;
/**
 * iOS draws the big number's digits about 10 pt higher in their line than the web preview does (measured on
 * Nick's iPhone, Dec 19), so there the time comes down a little and the buttons go up a little to meet it
 * in the middle of the chin. Elsewhere the line box already centres them.
 */
const TIME_NUDGE = Platform.OS === 'ios' ? { transform: [{ translateY: 6 }] } : undefined;
const BUTTONS_AT = { bottom: Platform.OS === 'ios' ? 23 : 18 } as const;
/** Lifts the timing tag so its bottom meets the bottom of the digits (higher in their line on iOS, see above). */
const TIMING_AT = { marginBottom: Platform.OS === 'ios' ? 22 : 12 } as const;
const GLASS_INTENSITY = 100;
/** A little of the surface colour over the blur: keeps light mode light while the video's colours still come through. */
const GLASS_WASH = { opacity: 0.75 } as const;

/**
 * Handlers take the workout's id, so the library can pass the same functions to every card
 * and a card only re-renders when its own workout (or `active`) changes.
 */
export interface WorkoutCardProps {
  workout: Workout;
  onPress: (id: string) => void;
  onPlay: (id: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  /** On screen: lets the background video play. */
  active?: boolean;
  /** Stretch to the row's height, so tiles side by side in the tablet grid line up. Off on a phone. */
  fill?: boolean;
}

export const WorkoutCard = memo(function WorkoutCard({ workout, onPress, onPlay, onRetry, onRemove, active = false, fill = false }: WorkoutCardProps) {
  // A streamed workout's video, found on this phone while the tile is on screen (before the early returns: it's a hook).
  const streamed = useTileStream(workout, active && workout.status === 'ready');
  const ready = workout.status === 'ready';
  // Only on-screen tiles get a video player at all; the same player shows in the picture and in the glass behind it.
  const tileUri = active && ready ? (workoutVideo(workout) ?? streamed) : null;
  const player = useTilePlayer(tileUri);
  const dark = useDarkTheme();
  if (workout.status === 'processing') return <ProcessingCard workout={workout} onRemove={onRemove} />;
  if (workout.status === 'failed') return <FailedCard workout={workout} onRetry={onRetry} onRemove={onRemove} />;

  const minutes = workoutMinutes(workout);
  const media = mediaUrl(workoutThumbnail(workout));

  return (
    <View style={fill ? FILL : undefined}>
    <Tappable style={fill ? FILL : undefined} onPress={() => onPress(workout.id)} accessibilityLabel={`${workout.title} by ${creatorLine(workout.creators)}`}>
      {/* A card on a card: the picture is its own rounded card, inset in a plain surface card whose chin holds the numbers. */}
      <View className="overflow-hidden rounded-[32px] bg-surface shadow-surface" style={fill ? FILL : undefined}>
        {/* Glass: the card behind the picture is the picture itself, heavily blurred under a see-through wash of the surface colour,
            so the chin takes on the colours of the picture (and, below, of the playing video). */}
        {media ? (
          <>
            <Image source={{ uri: media }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={GLASS_BLUR} />
            {/* Live: while the video plays, the glass is the video itself, so the card's colour moves with it.
                (iOS only: there one player shows in both views from a single decode; elsewhere the glass stays the blurred still.) */}
            {player && Platform.OS === 'ios' ? <TileVideoView player={player} /> : null}
            <BlurView intensity={GLASS_INTENSITY} tint={dark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'} style={StyleSheet.absoluteFill} />
            <View className="absolute inset-0 bg-surface" style={GLASS_WASH} />
          </>
        ) : null}
        {/* Picture: taller, with the shade rising from the bottom so the title reads and the top shows more of the video. */}
        <View className={cn('m-1.5 overflow-hidden rounded-[26px]', media ? 'bg-black' : CATEGORY_BG[workout.category])} style={HERO}>
          {media ? (
            <>
              <Image source={{ uri: media }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
              {player ? <TileVideoView player={player} /> : null}
              <LinearGradient
                colors={['rgba(0,0,0,0.3)', 'rgba(0,0,0,0.04)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.86)']}
                locations={[0, 0.22, 0.42, 0.7, 1]}
                style={StyleSheet.absoluteFill}
              />
            </>
          ) : null}
          <View className="flex-1 justify-between p-5">
            <View className="flex-row flex-wrap items-center gap-2">
              <Pill
                label={CATEGORY_LABEL[workout.category]}
                glass={Boolean(media)}
                className={media ? undefined : CATEGORY_TINT_INK[workout.category]}
                labelClassName={media ? CATEGORY_GLOW[workout.category] : CATEGORY_INK[workout.category]}
              />
              {workout.needsReview ? <StatusTag state="ready" inverted={Boolean(media)} /> : null}
              <View className="ml-auto">
                <EquipmentIcons items={workout.equipment} onMedia={Boolean(media)} />
              </View>
            </View>
            <View className="flex-row items-end gap-4">
              <View className="flex-1 gap-1">
                <AppText variant="display" numberOfLines={3} className={cn(media && 'text-white')}>
                  {workout.title}
                </AppText>
                <AppText variant="caption" className={media ? 'text-white/80' : 'text-foreground/70'}>
                  {plural(exerciseCount(workout), 'exercise')} · {DIFFICULTY_LABEL[workout.difficulty]}
                </AppText>
              </View>
              <CoachTile creators={workout.creators} onMedia={Boolean(media)} inkClass={CATEGORY_INK[workout.category]} size={72} />
            </View>
          </View>
        </View>

        {/* The chin: time at full size, with room for the favourite and start buttons. */}
        <View className="mt-auto flex-row items-center justify-between px-5 pb-3 pt-1.5">
          {/* Time with its timing type beside it, small like the category tag, sitting on the digits' baseline. */}
          <View className="flex-row items-end gap-2" style={TIME_NUDGE}>
            <AppText variant="number" className={cn('text-[68px] leading-[68px]', CATEGORY_INK[workout.category])} accessibilityLabel={`${minutes} minutes`}>
              {String(minutes).padStart(2, '0')}′
            </AppText>
            <View style={TIMING_AT}>
              <Pill label={timingLabel(workout.blocks)} className={CATEGORY_TINT_INK[workout.category]} labelClassName={CATEGORY_INK[workout.category]} />
            </View>
          </View>
          <View className="h-14 w-[124px]" />
        </View>
      </View>
    </Tappable>
    <View className="absolute right-5 flex-row items-center gap-3" style={BUTTONS_AT}>
      <FavoriteButton workoutId={workout.id} favorite={Boolean(workout.favorite)} size={56} tone="ink" />
      <Tappable onPress={() => onPlay(workout.id)} feedback="firm" accessibilityLabel={`Start ${workout.title}`}>
        <View className="size-14 items-center justify-center rounded-full bg-foreground shadow-surface">
          <Icon icon={Play} size={24} color="background" />
        </View>
      </Tappable>
    </View>
    </View>
  );
});

// Neither status card opens the workout page: there's nothing on it yet.
function ProcessingCard({ workout, onRemove }: { workout: Workout; onRemove: (id: string) => void }) {
  const pulse = useSharedValue(0.55);
  useEffect(() => {
    // Constant, calm "breathing" while we wait. In-out because it moves on screen.
    pulse.value = withRepeat(
      withSequence(withTiming(1, { duration: 900, easing: EASE_IN_OUT }), withTiming(0.55, { duration: 900, easing: EASE_IN_OUT })),
      -1,
      false,
      undefined,
      ReduceMotion.System,
    );
  }, [pulse]);
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <View className="overflow-hidden rounded-[32px] bg-surface p-5 shadow-surface" style={{ minHeight: 168 }} accessible accessibilityLabel="Workout being processed">
        <View className="flex-row items-start justify-between">
          <View className="flex-row gap-2">
            <StatusTag state="preparing" />
          </View>
          <RoundButton icon={X} label="Stop and remove" tone="ghost" size={36} onPress={() => onRemove(workout.id)} className="-mr-1 -mt-1" />
        </View>
        {/* Fun fitness words rolling by, the same as on the Preparing screen, never the step it's on. */}
        <FitnessWord variant="title" className="mt-3" />
        <AppText variant="caption" numberOfLines={1} className="mt-1">
          {workout.source?.url ?? 'Shared text'}
        </AppText>
        <View className="mt-5 gap-2">
          <Animated.View style={style} className="h-3 w-4/5 rounded-full bg-default" />
          <Animated.View style={style} className="h-3 w-3/5 rounded-full bg-default" />
          <Animated.View style={style} className="h-3 w-2/5 rounded-full bg-default" />
        </View>
    </View>
  );
}

function FailedCard({ workout, onRetry, onRemove }: { workout: Workout; onRetry: (id: string) => void; onRemove: (id: string) => void }) {
  return (
      <View className="rounded-[32px] bg-danger-soft p-5" style={{ minHeight: 152 }}>
        <View className="flex-row items-center gap-2">
          <Icon icon={AlertTriangle} size={20} color="danger" />
          <AppText variant="headline" className="text-danger-soft-foreground">
            Couldn’t read this one
          </AppText>
        </View>
        <AppText variant="caption" className="mt-2" numberOfLines={3}>
          {workout.error ?? 'Unknown error'}
        </AppText>
        <View className="mt-4 flex-row gap-2">
          <Tappable onPress={() => onRetry(workout.id)} accessibilityLabel="Try again">
            <View className="flex-row items-center gap-2 rounded-full bg-surface px-4 py-3">
              <Icon icon={RotateCcw} size={16} />
              <AppText variant="label">Try again</AppText>
            </View>
          </Tappable>
          <Tappable onPress={() => onRemove(workout.id)} accessibilityLabel="Remove">
            <View className="flex-row items-center gap-2 rounded-full px-4 py-3">
              <Icon icon={Trash2} size={16} color="danger" />
              <AppText variant="label" className="text-danger">
                Remove
              </AppText>
            </View>
          </Tappable>
        </View>
      </View>
  );
}
