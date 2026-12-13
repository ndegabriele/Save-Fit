import { View, useWindowDimensions } from 'react-native';
import Animated, { Keyframe, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronsRight, Pause, Play, X } from '@/components/ui/icons';
import { Icon } from '@/components/ui/icon';
import { ProgressRing } from '@/components/ui/progress-ring';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { ExerciseTile } from '@/components/workout/exercise-tile';
import type { PlayerControls } from '@/components/workout/player-view';
import { clock, workLabel } from '@/lib/format';
import { grid } from '@/lib/grid';
import { DURATION, EASE_OUT } from '@/lib/motion';
import type { Workout } from '@/lib/types';

// Each number lands with a short fade and settle (never from scale 0).
const countIn = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.9 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT },
})
  .duration(DURATION.base)
  .reduceMotion(ReduceMotion.System);

/**
 * The big "get ready" countdown that opens every workout. Tap the number or "Start now" to skip it.
 * Shared by the player screen and the intro (which passes the phone's width and its own clock).
 */
export function StartCountdown({
  workout,
  p,
  onExit,
  width: widthProp,
}: {
  workout: Workout;
  p: Pick<PlayerControls, 'steps' | 'remaining' | 'phaseTotal' | 'timerEndsAt' | 'timerRev' | 'paused' | 'goNow' | 'togglePause'>;
  onExit: () => void;
  width?: number;
}) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const width = widthProp ?? window.width;
  const size = grid(Math.min(width - 96, 280));
  const first = p.steps.find((s) => s.kind === 'work');
  const n = Math.max(1, Math.ceil(p.remaining));
  const firstMeta = first?.kind === 'work' ? (first.mode === 'time' ? clock(first.durationSec) : workLabel(first)) : '';

  return (
    <View className="flex-1 bg-background px-5" style={{ paddingTop: insets.top + 6, paddingBottom: Math.max(insets.bottom, 16) }}>
      <View className="flex-row items-center justify-between">
        <RoundButton icon={X} label="Close" tone="ghost" size={48} onPress={onExit} />
        <AppText variant="overline">Get ready</AppText>
        <View className="size-12" />
      </View>

      <View className="flex-1 items-center justify-evenly">
        <AppText variant="display" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} className="text-center text-[32px] leading-[36px]">
          {workout.title}
        </AppText>

        <Tappable onPress={p.goNow} feedback="firm" accessibilityLabel={`Starting in ${n}. Tap to start now`} scale={0.98}>
          <ProgressRing
            size={size}
            stroke={24}
            progress={p.phaseTotal ? 1 - p.remaining / p.phaseTotal : 0}
            color="accent"
            stepMs={120}
            endsAt={p.timerEndsAt}
            timerKey={`timer-${p.timerRev}`}
          >
            <Animated.View key={n} entering={countIn}>
              <AppText
                variant="number"
                className="text-white"
                style={{ fontSize: grid(size * 0.4), lineHeight: grid(size * 0.44), fontVariant: ['tabular-nums'] }}
              >
                {n}
              </AppText>
            </Animated.View>
            {p.paused ? (
              <AppText variant="label" className="-mt-4 text-muted">
                Paused
              </AppText>
            ) : null}
          </ProgressRing>
        </Tappable>

        {first?.kind === 'work' ? (
          <ExerciseTile
            title={first.exercise.name}
            meta={
              <>
                <AppText variant="caption" className="text-accent">
                  First up
                </AppText>
                {firstMeta ? ` · ${firstMeta}` : ''}
              </>
            }
            equipment={first.exercise.equipment}
          />
        ) : null}
      </View>

      <View className="flex-row items-center justify-center gap-4 pt-2">
        <Tappable onPress={p.togglePause} feedback="firm" accessibilityLabel={p.paused ? 'Resume countdown' : 'Pause countdown'}>
          <View className="size-18 items-center justify-center rounded-full bg-default">
            <Icon icon={p.paused ? Play : Pause} size={32} strokeWidth={2.6} />
          </View>
        </Tappable>
        <Tappable onPress={p.goNow} feedback="firm" accessibilityLabel="Start now">
          <View className="h-18 flex-row items-center gap-2 rounded-full bg-accent px-8">
            <Icon icon={ChevronsRight} size={24} color="accent-foreground" />
            <AppText variant="headline" className="text-[18px] leading-[24px] text-accent-foreground">
              Start now
            </AppText>
          </View>
        </Tappable>
      </View>
    </View>
  );
}
