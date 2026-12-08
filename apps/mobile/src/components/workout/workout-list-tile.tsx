import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Heart } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { CATEGORY_LABEL, creatorLine } from '@/lib/format';
import { workoutMinutes } from '@/lib/sequence';
import { CATEGORY_INK, CATEGORY_TINT_INK } from '@/lib/theme';
import type { Workout } from '@/lib/types';
import { Pill } from './category-pill';
import { Thumb, workoutThumbnail } from './thumb';

export interface WorkoutListTileProps {
  workout: Workout;
  onPress: () => void;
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
  const coach = workout.creators.length ? creatorLine(workout.creators) : null;
  const meta = [`${workoutMinutes(workout)} min`, coach].filter(Boolean).join(' · ');

  return (
    // The control sits beside the tappable area, not inside it (a button can't hold another button).
    <View className={cn('flex-row items-center gap-3 rounded-[24px] pr-3', className)}>
      <Tappable
        onPress={onPress}
        feedback={feedback}
        scale={0.98}
        className="flex-1"
        accessibilityLabel={accessibilityLabel ?? `${workout.title}${coach ? ` by ${coach}` : ''}`}
        accessibilityState={accessibilityState}
      >
        <View className="flex-row items-center gap-3 py-3 pl-3">
          <Thumb uri={workoutThumbnail(workout)} category={workout.category} size={64} tinted={tintedThumb} />
          <View className="min-w-0 flex-1 gap-1">
            <AppText variant="headline" numberOfLines={2}>
              {workout.title}
            </AppText>
            <View className="flex-row items-center gap-1">
              {showFavorite && workout.favorite ? <Icon icon={Heart} size={16} color="danger" /> : null}
              {/* The category as a coloured tag, like the big tiles (no Stream tag here either). */}
              <Pill
                label={CATEGORY_LABEL[workout.category]}
                className={cn('py-0', CATEGORY_TINT_INK[workout.category])}
                labelClassName={CATEGORY_INK[workout.category]}
              />
              <AppText variant="caption" className="shrink text-foreground/75" numberOfLines={1}>
                {meta}
              </AppText>
            </View>
          </View>
        </View>
      </Tappable>
      {trailing}
    </View>
  );
}
