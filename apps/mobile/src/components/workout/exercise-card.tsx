import { Tabs } from 'heroui-native';
import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { ChevronRight } from '@/components/ui/icons';
import { Stepper } from '@/components/ui/stepper';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { SideToggle } from '@/components/workout/side-toggle';
import { VideoClip } from '@/components/workout/video-clip';
import { WorkStepper } from '@/components/workout/work-stepper';
import { shortDuration, workLabel } from '@/lib/format';
import { DURATION, EASE_OUT, enterItem } from '@/lib/motion';
import type { Block, Exercise, Workout } from '@/lib/types';

const CLIP_W = 120;
const CLIP_H = 212; // 9:16, the shape of a reel
const expand = FadeIn.duration(DURATION.base).easing(EASE_OUT).reduceMotion(ReduceMotion.System);

/**
 * One exercise as an expandable card: name and numbers, the Each side switch always in view,
 * and when open its type, clip and steppers. Used by the review screen and Edit workout.
 */
export function ExerciseCard({
  index,
  ex,
  block,
  workout,
  open,
  onToggle,
  onChange,
  onMore,
  animateIn = true,
  actions,
}: {
  index: number;
  animateIn?: boolean;
  /** Extra buttons beside "Name, weight and how-to", e.g. reorder on the edit screen. */
  actions?: ReactNode;
  ex: Exercise;
  block: Block;
  workout: Workout;
  open: boolean;
  onToggle: () => void;
  onChange: (p: Partial<Exercise>) => void;
  onMore: () => void;
}) {
  const video = (block.source ?? workout.source)?.videoUrl ?? null;
  const meta = [ex.sets > 1 ? `${ex.sets} × ${workLabel(ex)}` : workLabel(ex), ex.restSec ? `${shortDuration(ex.restSec)} rest` : null].filter(Boolean).join(' · ');

  return (
    // Reanimated's web entering animation lifts the card out of the layout, so the web preview skips it.
    <Animated.View entering={Platform.OS === 'web' || !animateIn ? undefined : enterItem(index)}>
      <View className="overflow-hidden rounded-[24px] bg-surface shadow-surface">
      <Tappable onPress={onToggle} accessibilityLabel={`${ex.name}, ${open ? 'collapse' : 'expand'}`} accessibilityState={{ expanded: open }} scale={0.99}>
        <View className="flex-row items-center gap-3 px-4 pb-3 pt-4">
          <View className="size-8 items-center justify-center rounded-full bg-default">
            <AppText variant="label">{index + 1}</AppText>
          </View>
          <View className="min-w-0 flex-1">
            <AppText variant="headline" numberOfLines={2}>
              {ex.name}
            </AppText>
            <AppText variant="caption" className="text-[14px] leading-[20px]">
              {meta}
            </AppText>
          </View>
          <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
            <Icon icon={ChevronRight} size={20} color="muted" />
          </View>
        </View>
      </Tappable>

      {/* Always visible: the AI most often gets this one wrong. */}
      <SideToggle value={ex.perSide} onChange={(perSide) => onChange({ perSide })} className="mx-4 mb-4" />

      {open ? (
        <Animated.View entering={expand} className="gap-3 px-4 pb-4">
          <Tabs value={ex.mode} onValueChange={(v) => onChange({ mode: v as Exercise['mode'] })}>
            <Tabs.List className="w-full">
              <Tabs.Indicator />
              <Tabs.Trigger value="time" className="flex-1">
                <Tabs.Label>Timed</Tabs.Label>
              </Tabs.Trigger>
              <Tabs.Trigger value="reps" className="flex-1">
                <Tabs.Label>Reps</Tabs.Label>
              </Tabs.Trigger>
              <Tabs.Trigger value="distance" className="flex-1">
                <Tabs.Label>Distance</Tabs.Label>
              </Tabs.Trigger>
            </Tabs.List>
          </Tabs>
          <View className="flex-row gap-3">
            {video && ex.clip ? <VideoClip uri={video} clip={ex.clip} paused={false} width={CLIP_W} height={CLIP_H} className="rounded-[20px]" /> : null}
            <View className="min-w-0 flex-1 justify-between gap-2">
              <WorkStepper ex={ex} onChange={onChange} />
              <Stepper label="sets" value={ex.sets} min={1} max={20} onChange={(sets) => onChange({ sets })} />
              <Stepper label="rest" value={ex.restSec} step={5} min={0} max={600} format={shortDuration} onChange={(restSec) => onChange({ restSec })} />
            </View>
          </View>
          {!ex.clip ? (
            <AppText variant="caption">No clip for this one: the video didn’t show it on its own.</AppText>
          ) : null}
          <View className="flex-row items-center gap-2">
            <Tappable onPress={onMore} accessibilityLabel="More settings: name, weight, steps" className="flex-1">
              <View className="h-12 flex-row items-center justify-between rounded-2xl bg-surface-secondary px-4">
                <AppText variant="label" numberOfLines={1}>{actions ? "Name, weight, steps" : "Name, weight and how-to"}</AppText>
                <Icon icon={ChevronRight} size={20} color="muted" />
              </View>
            </Tappable>
            {actions}
          </View>
        </Animated.View>
      ) : null}
      </View>
    </Animated.View>
  );
}

