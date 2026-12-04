import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/ui/text';
import { EquipmentTags } from '@/components/workout/equipment-tag';
import { SlideSwap } from '@/components/ui/slide-swap';

/** Inside height of the tile's text column: two title lines (56) + gap + meta line (16) + gap + one tag row (28). */
export const EXERCISE_TILE_BODY = 56 + 4 + 16 + 8 + 28;
/** Padding on every side of the tile (p-5). */
export const EXERCISE_TILE_PAD = 20;
/** Full height of the tile without a footer. */
/** Size of the square on the right (clip or compact timer). */
const ASIDE = 88;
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
  /** @deprecated kept for callers; the slide follows `stepIndex`. */
  stepKey?: string;
  /** The player's step number: when it changes the tile slides like a carousel (forward = left). */
  stepIndex?: number;
  className?: string;
}

/**
 * The player's exercise tile, the same on the start countdown, the video page and the timer page.
 * Equal padding all round, and the title row always has the same height: two title lines, one meta
 * line and one row of tags are reserved whatever the move has, so nothing jumps from step to step.
 */
export function ExerciseTile({ title, meta, equipment, aside, footer, stepKey, stepIndex, className }: ExerciseTileProps) {
  const body = (side: ReactNode) => (
    <View className="flex-row items-center gap-4" style={{ height: EXERCISE_TILE_BODY }}>
      <View className="flex-1 justify-center gap-1">
        {/* One size for every name: two lines at most, then "…". */}
        <AppText variant="title" numberOfLines={2} ellipsizeMode="tail">
          {title}
        </AppText>
        {meta ? (
          <AppText variant="caption" numberOfLines={1}>
            {meta}
          </AppText>
        ) : null}
        <EquipmentTags items={equipment} max={2} className="mt-1 h-7 flex-nowrap overflow-hidden" />
      </View>
      {side}
    </View>
  );
  // The outgoing slide is a still copy: the clip or timer on the right becomes a plain square of the same size,
  // so a second video never starts for the 300 ms it's on screen.
  const ghostAside = aside ? <View className="rounded-3xl bg-default" style={{ width: ASIDE, height: ASIDE }} /> : null;
  const card = (side: ReactNode) => (
    <View className={cn('w-full gap-4 overflow-hidden rounded-[32px] bg-surface p-5', className)}>
      {footer ? <SlideSwap index={stepIndex ?? 0} ghost={body(ghostAside)}>{body(side)}</SlideSwap> : body(side)}
      {footer}
    </View>
  );
  if (stepIndex === undefined) return card(aside);
  // With controls in it (the video page), the card stays put and only its top row slides.
  if (footer) return card(aside);
  // Otherwise the whole card slides like a carousel: out one side, the next one in from the other.
  return (
    <SlideSwap index={stepIndex} ghost={card(ghostAside)}>
      {card(aside)}
    </SlideSwap>
  );
}
