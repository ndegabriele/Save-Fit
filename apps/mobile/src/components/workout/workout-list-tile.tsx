import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { FitnessWord } from '@/components/ui/fitness-word';
import { Icon } from '@/components/ui/icon';
import { Heart } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { CATEGORY_LABEL, creatorLine } from '@/lib/format';
import { workoutMinutes } from '@/lib/sequence';
import { CATEGORY_INK, CATEGORY_TINT_INK } from '@/lib/theme';
import type { Workout } from '@/lib/types';
import { Pill } from './category-pill';
import { StatusTag, workoutState } from './status-tag';
import { Thumb, workoutThumbnail } from './thumb';

/** Where a workout being prepared came from: the site's name, else "Your video" or "Shared text". */
function sourceLine(w: Workout): string {
  const url = w.source?.url;
  if (url) {
    try {
      return new URL(url).hostname.replace(/^(www|m)\./, '');
    } catch {
      return url;
    }
  }
  return w.uploadJobId ? 'Your video' : 'Shared text';
}

export interface WorkoutListTileProps {
  workout: Workout;
  /** Left out while it's being prepared: there's nothing to open yet. */
  onPress?: () => void;
  /** The control on the right (play on Home, the pick circle in Merge): 44 px, outside the tap area. */
  trailing?: ReactNode;
  /** Tile background and border. Default: the plain surface. Merge passes the category colour. */
  className?: string;
  /** The fallback picture sits on the category colour (true on a plain tile). */
  tintedThumb?: boolean;
  /** Heart before the meta line for favourites. */
  showFavorite?: boolean;
  feedback?: 'tap' | 'select';
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean };
}

/**
 * One workout in a list: 64 px picture, title on up to two lines, then the category tag and minutes · coach,
 * and a 44 px control on the right. Home's list view and Merge use this same tile.
 */
export function WorkoutListTile({
  workout,
  onPress,
  trailing,
  className = 'bg-surface',
  tintedThumb = true,
  showFavorite,
  feedback = 'tap',
  accessibilityLabel,
  accessibilityState,
}: WorkoutListTileProps) {
  const state = workoutState(workout);
  const preparing = state === 'preparing';
  const coach = workout.creators.length ? creatorLine(workout.creators) : null;
  // While it's being prepared the title is a fun fitness word rolling by (as on the Preparing screen),
  // and the meta line is where it came from.
  const title = preparing ? 'Preparing your workout' : workout.title;
  const meta = preparing ? sourceLine(workout) : [`${workoutMinutes(workout)} min`, coach].filter(Boolean).join(' · ');

  const body = (
    <View className="flex-row items-center gap-3 py-3 pl-3">
      <Thumb uri={workoutThumbnail(workout)} category={workout.category} size={64} tinted={tintedThumb} />
      <View className="min-w-0 flex-1 gap-1">
        {preparing ? (
          <FitnessWord variant="headline" numberOfLines={1} />
        ) : (
          <AppText variant="headline" numberOfLines={2}>
            {title}
          </AppText>
        )}
        <View className="flex-row items-center gap-1">
          {showFavorite && workout.favorite ? <Icon icon={Heart} size={16} color="danger" /> : null}
          {/* The category as a coloured tag, like the big tiles (no Stream tag here either). Not known yet while preparing. */}
          {preparing ? null : (
            <Pill
              label={CATEGORY_LABEL[workout.category]}
              className={cn('py-0', CATEGORY_TINT_INK[workout.category])}
              labelClassName={CATEGORY_INK[workout.category]}
            />
          )}
          {/* Not saved yet: the Preparing / Ready circle, without its word (the row has little room). */}
          {state ? <StatusTag state={state} iconOnly /> : null}
          <AppText variant="caption" className="shrink text-foreground/75" numberOfLines={1}>
            {meta}
          </AppText>
        </View>
      </View>
    </View>
  );

  return (
    // The control sits beside the tappable area, not inside it (a button can't hold another button).
    <View className={cn('flex-row items-center gap-3 rounded-[24px] pr-3', className)}>
      {onPress ? (
        <Tappable
          onPress={onPress}
          feedback={feedback}
          scale={0.98}
          className="flex-1"
          accessibilityLabel={accessibilityLabel ?? `${workout.title}${coach ? ` by ${coach}` : ''}`}
          accessibilityState={accessibilityState}
        >
          {body}
        </Tappable>
      ) : (
        <View className="flex-1" accessible accessibilityLabel={accessibilityLabel ?? title}>
          {body}
        </View>
      )}
      {trailing}
    </View>
  );
}
