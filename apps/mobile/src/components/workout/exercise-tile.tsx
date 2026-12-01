import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { AppText } from '@/components/ui/text';
import { EquipmentTags } from '@/components/workout/equipment-tag';
import { DURATION, EASE_OUT } from '@/lib/motion';

/** Inside height of the tile's text column: two title lines (56) + gap + meta line (16) + gap + one tag row (28). */
export const EXERCISE_TILE_BODY = 56 + 4 + 16 + 8 + 28;
/** Padding on every side of the tile (p-5). */
export const EXERCISE_TILE_PAD = 20;
/** Full height of the tile without a footer. */
export const EXERCISE_TILE_HEIGHT = EXERCISE_TILE_BODY + EXERCISE_TILE_PAD * 2;

export interface ExerciseTileProps {
  title: string;
  /** One short line under the title ("Set 2 of 4", "First up · 20 reps"). */
  meta?: ReactNode;
  equipment: string[];
  /** The square on the right: the clip, or the compact timer. */
  aside?: ReactNode;
  /** Controls under the title row (the video page's buttons). */
  footer?: ReactNode;
  /** Changes with each step, so the text fades in when the move changes. */
  stepKey?: string;
  className?: string;
}

/**
 * The player's exercise tile, the same on the start countdown, the video page and the timer page.
 * Equal padding all round, and the title row always has the same height: two title lines, one meta
 * line and one row of tags are reserved whatever the move has, so nothing jumps from step to step.
 */
export function ExerciseTile({ title, meta, equipment, aside, footer, stepKey, className }: ExerciseTileProps) {
  // Long names drop to a smaller size so they still fit in two lines.
  const long = title.length > 28;
  return (
    <View className={cn('w-full gap-4 overflow-hidden rounded-[32px] bg-surface p-5', className)}>
      <View className="flex-row items-center gap-4" style={{ height: EXERCISE_TILE_BODY }}>
        <Animated.View key={stepKey} entering={FadeIn.duration(DURATION.fast).easing(EASE_OUT)} className="flex-1 justify-center gap-1">
          <AppText variant="title" numberOfLines={2} className={long ? 'text-[19px] leading-[24px]' : undefined}>
            {title}
          </AppText>
          {meta ? (
            <AppText variant="caption" numberOfLines={1}>
              {meta}
            </AppText>
          ) : null}
          <EquipmentTags items={equipment} max={2} className="mt-1 h-7 flex-nowrap overflow-hidden" />
        </Animated.View>
        {aside}
      </View>
      {footer}
    </View>
  );
}
