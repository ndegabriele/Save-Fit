import { cn } from 'heroui-native';
import { AlertTriangle, Play, RotateCcw, Trash2, X } from '@/components/ui/icons';
import { memo, useEffect } from 'react';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { CoachTile } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { mediaUrl, STAGE_COPY, type ImportStage } from '@/lib/api';
import { CATEGORY_LABEL, DIFFICULTY_LABEL, creatorLine, plural } from '@/lib/format';
import { EASE_IN_OUT } from '@/lib/motion';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { CATEGORY_BG, CATEGORY_GLOW, CATEGORY_INK, CATEGORY_TINT, CATEGORY_TINT_INK } from '@/lib/theme';
import { isStreamed } from '@/lib/stream';
import { useTileStream } from '@/lib/stream-video';
import type { Workout } from '@/lib/types';
import { Pill } from './category-pill';
import { StatusTag } from './status-tag';
import { FavoriteButton } from './favorite-button';
import { workoutThumbnail, workoutVideo } from './thumb';
import { TileVideo } from './tile-video';

const FILL = { flex: 1 } as const;
const TILE = { minHeight: 256 } as const;
const TILE_FILL = { minHeight: 256, flex: 1 } as const;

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
  if (workout.status === 'processing') return <ProcessingCard workout={workout} onRemove={onRemove} />;
  if (workout.status === 'failed') return <FailedCard workout={workout} onRetry={onRetry} onRemove={onRemove} />;

  const minutes = workoutMinutes(workout);
  const video = workoutVideo(workout) ?? streamed;
  const media = mediaUrl(workoutThumbnail(workout));

  return (
    <View style={fill ? FILL : undefined}>
    <Tappable style={fill ? FILL : undefined} onPress={() => onPress(workout.id)} accessibilityLabel={`${workout.title} by ${creatorLine(workout.creators)}`}>
      <View className={cn('overflow-hidden rounded-[32px]', CATEGORY_BG[workout.category])} style={fill ? TILE_FILL : TILE}>
        {media ? (
          <>
            {/* The coach's video plays behind the tile (thumbnail until it starts), under a dark scrim so the text always reads. */}
            <Image source={{ uri: media }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
            {/* Only on-screen tiles get a video player at all (each one is a decoder and a download);
                the thumbnail underneath shows until it starts. */}
            {video && active ? <TileVideo uri={video} /> : null}
            <LinearGradient
              colors={['rgba(0,0,0,0.8)', 'rgba(0,0,0,0.62)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.9)']}
              locations={[0, 0.45, 0.62, 1]}
              style={StyleSheet.absoluteFill}
            />
          </>
        ) : null}
        <View className="flex-1 p-5">
          <View className="flex-row gap-4">
            <View className="flex-1 gap-2">
              <View className="flex-row flex-wrap gap-2">
                {/* Time and tag carry the category colour, so a long list of video tiles doesn't read as all the same. */}
                <Pill
                  label={CATEGORY_LABEL[workout.category]}
                  inverted={Boolean(media)}
                  className={media ? CATEGORY_TINT[workout.category] : CATEGORY_TINT_INK[workout.category]}
                  labelClassName={media ? CATEGORY_GLOW[workout.category] : CATEGORY_INK[workout.category]}
                />
                {workout.needsReview ? <StatusTag state="ready" inverted={Boolean(media)} /> : null}
              </View>
              <AppText variant="display" numberOfLines={3} className={cn(media && 'text-white')}>
                {workout.title}
              </AppText>
            </View>
            <CoachTile creators={workout.creators} onMedia={Boolean(media)} inkClass={CATEGORY_INK[workout.category]} />
          </View>

          <View className="mt-auto flex-row items-end justify-between pt-4">
            <View>
              <AppText
                variant="number"
                className={cn('text-[68px] leading-[68px]', media ? CATEGORY_GLOW[workout.category] : CATEGORY_INK[workout.category])}
                accessibilityLabel={`${minutes} minutes`}
               
              >
                {String(minutes).padStart(2, '0')}′
              </AppText>
              <AppText variant="caption" className={media ? 'text-white/80' : 'text-foreground/70'}>
                {plural(exerciseCount(workout), 'exercise')} · {DIFFICULTY_LABEL[workout.difficulty]}
              </AppText>
            </View>
            {/* Room for the favourite and play buttons, which sit on top as their own buttons. */}
            <View className="h-14 w-[124px]" />
          </View>
        </View>
      </View>
    </Tappable>
    {/* Sibling of the card (not nested) so it's its own button for screen readers. */}
    <View className="absolute bottom-5 right-5 flex-row items-center gap-3">
      <FavoriteButton workoutId={workout.id} favorite={Boolean(workout.favorite)} size={56} tone={media ? 'glass' : 'surface'} />
      <Tappable onPress={() => onPlay(workout.id)} feedback="firm" accessibilityLabel={`Start ${workout.title}`}>
        <View className="size-14 items-center justify-center rounded-full bg-white shadow-surface">
          <Icon icon={Play} size={24} color="#17171C" />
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
  const stage = (workout.jobStage ?? 'queued') as ImportStage;

  return (
    <View className="overflow-hidden rounded-[32px] bg-surface p-5 shadow-surface" style={{ minHeight: 168 }} accessible accessibilityLabel="Workout being processed">
        <View className="flex-row items-start justify-between">
          <View className="flex-row gap-2">
            <StatusTag state="preparing" />
            {isStreamed(workout) ? <Pill label="Stream" /> : null}
          </View>
          <RoundButton icon={X} label="Stop and remove" tone="ghost" size={36} onPress={() => onRemove(workout.id)} className="-mr-1 -mt-1" />
        </View>
        <AppText variant="title" className="mt-3">
          {STAGE_COPY[stage] ?? 'Working on it'}…
        </AppText>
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
