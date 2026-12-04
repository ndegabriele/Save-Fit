import { cn } from 'heroui-native';
import { useMemo } from 'react';
import { View } from 'react-native';
import Animated, { LinearTransition, ReduceMotion, ZoomIn } from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { ArrowRight } from '@/components/ui/icons';
import { IndexBadge } from '@/components/ui/index-badge';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { WorkoutListTile } from '@/components/workout/workout-list-tile';
import { DURATION, EASE_IN_OUT, EASE_OUT, enterItem } from '@/lib/motion';
import { CATEGORY_BG, CATEGORY_BORDER } from '@/lib/theme';
import type { Workout } from '@/lib/types';

/**
 * Merge's list: the how-to line, the picked order, then every workout with its pick circle.
 * Shared by the Merge screen and the intro. `entering` off for a list that's already on screen.
 */
export function MergeList({
  workouts,
  order,
  onToggle,
  entering = true,
  onTileLayout,
}: {
  workouts: Workout[];
  order: string[];
  onToggle: (id: string) => void;
  entering?: boolean;
  /** Where each workout's tile sits in the list (the intro taps them). */
  onTileLayout?: (index: number, y: number) => void;
}) {
  const picked = useMemo(() => order.map((id) => workouts.find((w) => w.id === id)).filter((w) => w !== undefined), [order, workouts]);
  const toggle = onToggle;
  return (
    <>
        <AppText variant="body" className="text-muted">
          Tap workouts in the order you want to do them. A warm-up from one coach, the main set from another, a stretch to finish.
        </AppText>

        {picked.length ? (
          <Animated.View layout={LinearTransition.duration(DURATION.base).easing(EASE_IN_OUT)} className="gap-3 rounded-[28px] bg-surface p-4 shadow-surface">
            <View className="flex-row flex-wrap items-center gap-2">
              {picked.map((w, i) => (
                <View key={w.id} className="flex-row items-center gap-2">
                  {i > 0 ? <Icon icon={ArrowRight} size={16} color="muted" /> : null}
                  <View className="flex-row items-center gap-2 rounded-full bg-default py-2 pl-2 pr-3">
                    <IndexBadge n={i + 1} size={24} inverse />
                    <AppText variant="label" className="text-[12px] leading-[16px]" numberOfLines={1}>
                      {w.title.length > 22 ? `${w.title.slice(0, 21)}…` : w.title}
                    </AppText>
                  </View>
                </View>
              ))}
            </View>
          </Animated.View>
        ) : null}

        {workouts.map((w, i) => {
          const pos = order.indexOf(w.id);
          return (
            <Animated.View key={w.id} entering={entering ? enterItem(i) : undefined} onLayout={onTileLayout ? (e) => onTileLayout(i, e.nativeEvent.layout.y) : undefined}>
              <WorkoutListTile
                workout={w}
                onPress={() => toggle(w.id)}
                feedback="select"
                accessibilityLabel={`${pos >= 0 ? 'Remove' : 'Add'} ${w.title}`}
                accessibilityState={{ selected: pos >= 0 }}
                tintedThumb={false}
                className={cn(CATEGORY_BG[w.category], pos >= 0 && cn('border-2', CATEGORY_BORDER[w.category]))}
                trailing={
                  <Tappable onPress={() => toggle(w.id)} feedback="select" accessibilityLabel={`${pos >= 0 ? 'Remove' : 'Add'} ${w.title}`}>
                    <View
                      className={cn(
                        'size-11 items-center justify-center rounded-full',
                        pos >= 0 ? 'bg-foreground' : cn('border-2 opacity-40', CATEGORY_BORDER[w.category]),
                      )}
                    >
                      {pos >= 0 ? (
                        <Animated.View
                          entering={ZoomIn.duration(DURATION.fast)
                            .easing(EASE_OUT)
                            .withInitialValues({ transform: [{ scale: 0.9 }] })
                            .reduceMotion(ReduceMotion.System)}
                        >
                          <AppText variant="headline" className="text-background">
                            {pos + 1}
                          </AppText>
                        </Animated.View>
                      ) : null}
                    </View>
                  </Tappable>
                }
              />
            </Animated.View>
          );
        })}
    </>
  );
}
