import { cn } from 'heroui-native';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ui/action-button';
import { BoldCheck } from '@/components/ui/bold-check';
import { BottomBar } from '@/components/ui/bottom-bar';
import { Confetti } from '@/components/ui/confetti';
import { IndexBadge } from '@/components/ui/index-badge';
import { Section } from '@/components/ui/section';
import { AppText } from '@/components/ui/text';
import { Figure } from '@/components/workout/history';
import { clock, creatorLine, distanceLabel, plural, shortDuration, stopwatch, timeOfDay } from '@/lib/format';
import { DURATION, EASE_OUT, enterItem, SPRING_PLAYFUL } from '@/lib/motion';
import type { Step } from '@/lib/sequence';
import { useStore } from '@/lib/store';
import type { Workout } from '@/lib/types';

/** Where the active time went: moving, or resting (rests and the get-ready countdowns between moves). */
export interface TimeSplit {
  work: number;
  rest: number;
}

/**
 * The screen at the end of a workout: an animated tick, the whole workout's time big, then the
 * numbers (time split, moves, reps, rounds, when it started and ended, how it compares with past
 * runs) and what was done, exercise by exercise. "Done" sits in the BottomBar, so it stays at the
 * bottom whether the content fits or scrolls underneath it.
 */
export function FinishSummary({
  workout,
  steps,
  elapsed,
  movesDone,
  split,
  startedAt,
  onClose,
}: {
  workout: Workout;
  steps: Step[];
  /** Active seconds (no pauses, no start countdown): the same number History shows. */
  elapsed: number;
  movesDone: number;
  split: TimeSplit;
  startedAt: number | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [endedAt] = useState(() => Date.now());
  // Earlier runs of this workout, read once: the session just finished is logged a moment later.
  const [earlier] = useState(() => useStore.getState().sessions.filter((s) => s.workoutId === workout.id && s.startedAt !== startedAt));

  const work = steps.filter((s): s is Extract<Step, { kind: 'work' }> => s.kind === 'work');
  const totals = useMemo(() => {
    let reps = 0;
    let metres = 0;
    for (const s of work) {
      if (s.mode === 'reps') reps += s.reps;
      if (s.mode === 'distance') metres += s.distanceM;
    }
    const rounds = workout.blocks.reduce((n, b) => n + Math.max(1, b.rounds), 0);
    return { reps, metres, rounds, multiRound: workout.blocks.some((b) => b.rounds > 1) };
  }, [work, workout.blocks]);

  // Each exercise once, in order, with everything done of it across sets, sides and rounds.
  const exercises = useMemo(() => {
    const byId = new Map<string, { name: string; moves: number; reps: number; sec: number; metres: number; mode: string; perSide: boolean }>();
    for (const s of work) {
      const key = s.exercise.id;
      const e = byId.get(key) ?? { name: s.exercise.name, moves: 0, reps: 0, sec: 0, metres: 0, mode: s.mode, perSide: s.exercise.perSide };
      e.moves += 1;
      if (s.mode === 'reps') e.reps += s.reps;
      else if (s.mode === 'time') e.sec += s.durationSec;
      else e.metres += s.distanceM;
      byId.set(key, e);
    }
    return [...byId.values()].map((e) => {
      const sets = e.perSide ? e.moves / 2 : e.moves;
      const amount = e.mode === 'reps' ? plural(e.reps, 'rep') : e.mode === 'time' ? shortDuration(e.sec) : distanceLabel(e.metres);
      return { name: e.name, sets: plural(sets, 'set'), amount: e.perSide ? `${amount} a side` : amount };
    });
  }, [work]);

  const finished = earlier.filter((s) => s.completed);
  const best = finished.length ? Math.min(...finished.map((s) => s.activeSec)) : null;
  const active = Math.round(elapsed);
  const newBest = best !== null && active < best;
  const paused = startedAt !== null ? Math.max(0, Math.round((endedAt - startedAt) / 1000) - active) : 0;
  const timesDone = finished.length + 1;

  const figures: { value: string; label: string }[] = [
    { value: `${movesDone}/${work.length}`, label: 'Moves done' },
    { value: String(exercises.length), label: exercises.length === 1 ? 'Exercise' : 'Exercises' },
  ];
  if (totals.reps) figures.push({ value: String(totals.reps), label: 'Total reps' });
  if (totals.metres) figures.push({ value: distanceLabel(totals.metres), label: 'Distance' });
  if (totals.multiRound) figures.push({ value: String(totals.rounds), label: totals.rounds === 1 ? 'Round' : 'Rounds' });
  // Sides count once: left and right of a set is one set.
  if (figures.length % 2) figures.push({ value: String(work.filter((s) => s.side !== 'right').length), label: 'Sets' });
  const rows = pairs(figures);

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 32, paddingBottom: insets.bottom + 132, paddingHorizontal: 20 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="items-center">
          <DoneTick />
          <Animated.View entering={FadeIn.delay(220).duration(DURATION.base).easing(EASE_OUT)} className="mt-6 items-center gap-1">
            <AppText variant="overline">Workout complete</AppText>
            <AppText variant="title" className="text-center" numberOfLines={2}>
              {workout.title}
            </AppText>
            {workout.creators.length ? (
              <AppText variant="caption" className="text-center" numberOfLines={1}>
                with {creatorLine(workout.creators)}
              </AppText>
            ) : null}
          </Animated.View>

          <Animated.View entering={rise(300)} className="mt-8 items-center">
            <AppText
              variant="number"
              className="text-[88px] leading-[92px]"
              style={{ fontVariant: ['tabular-nums'] }}
              numberOfLines={1}
              accessibilityLabel={`Total time ${spoken(active)}`}
            >
              {stopwatch(active)}
            </AppText>
            <AppText variant="label" className="text-muted">
              Total time
            </AppText>
            {newBest ? (
              <View className="mt-3 h-7 flex-row items-center gap-1.5 rounded-full bg-accent px-3">
                <BoldCheck size={12} color="accent-foreground" />
                <AppText variant="label" className="text-[12px] leading-[16px] text-accent-foreground">
                  New best, {clock(best - active)} faster
                </AppText>
              </View>
            ) : best !== null ? (
              <AppText variant="caption" className="mt-3">
                Your best is {clock(best)}
              </AppText>
            ) : null}
          </Animated.View>
        </View>

        <Animated.View entering={rise(380)} className="mt-8 gap-3">
          <TimeSplitCard split={split} paused={paused} />
          {rows.map((row, i) => (
            <View key={i} className="flex-row gap-3">
              {row.map((f) => (
                <Figure key={f.label} value={f.value} label={f.label} />
              ))}
            </View>
          ))}
          <View className="flex-row gap-3">
            <Figure value={startedAt !== null ? timeOfDay(startedAt) : '–'} label="Started" />
            <Figure value={timeOfDay(endedAt)} label="Finished" />
          </View>
          <View className="flex-row gap-3">
            <Figure value={String(timesDone)} label={timesDone === 1 ? 'Time done' : 'Times done'} />
            <Figure value={clock(newBest || best === null ? active : best)} label="Best time" />
          </View>
        </Animated.View>

        {exercises.length ? (
          <Section title="What you did" className="mt-8">
            <View className="rounded-[22px] bg-surface px-4 shadow-surface">
              {exercises.map((e, i) => (
                <Animated.View
                  key={`${e.name}-${i}`}
                  entering={enterItem(i).delay(440 + Math.min(i, 8) * 40)}
                  className={cn('flex-row items-center gap-3 py-3.5', i > 0 && 'border-t border-border')}
                >
                  <IndexBadge n={i + 1} />
                  <AppText variant="headline" className="flex-1" numberOfLines={2}>
                    {e.name}
                  </AppText>
                  <View className="items-end">
                    <AppText variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                      {e.amount}
                    </AppText>
                    <AppText variant="caption">{e.sets}</AppText>
                  </View>
                </Animated.View>
              ))}
            </View>
          </Section>
        ) : null}
      </ScrollView>

      <BottomBar>
        <ActionButton label="Done" onPress={onClose} />
      </BottomBar>
      <Confetti />
    </View>
  );
}

/**
 * The lime disc springs in, then the app's bold tick (the player's Done tick) is drawn on left to
 * right, and one soft ring breathes out behind it. Reduced motion: everything simply fades in.
 */
function DoneTick() {
  const SIZE = 112;
  const TICK = 52;
  const reduce = useReducedMotion();
  const reveal = useSharedValue(reduce ? 1 : 0);
  const ring = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    reveal.value = withDelay(200, withTiming(1, { duration: 280, easing: EASE_OUT }));
    ring.value = withDelay(260, withTiming(1, { duration: 900, easing: EASE_OUT }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);
  const wipe = useAnimatedStyle(() => ({ width: TICK * reveal.value }));
  const settle = useAnimatedStyle(() => ({ transform: [{ scale: 0.9 + 0.1 * reveal.value }] }));
  const halo = useAnimatedStyle(() => ({ opacity: 0.45 * (1 - ring.value), transform: [{ scale: 1 + 0.45 * ring.value }] }));

  return (
    <View style={{ width: SIZE, height: SIZE }} className="items-center justify-center" accessible accessibilityLabel="Workout complete">
      <Animated.View style={[{ position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2 }, halo]} className="bg-accent" />
      <Animated.View
        entering={ZoomIn.springify()
          .duration(SPRING_PLAYFUL.duration)
          .dampingRatio(0.6)
          .withInitialValues({ transform: [{ scale: 0.8 }] })
          .reduceMotion(ReduceMotion.System)}
        style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2 }}
        className="items-center justify-center bg-accent"
      >
        <Animated.View style={[{ width: TICK, height: TICK }, settle]}>
          <Animated.View style={[{ height: TICK, overflow: 'hidden' }, wipe]}>
            <BoldCheck size={TICK} color="accent-foreground" />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** Work against rest (and pauses, when there were any) as one bar, with the times under it. */
function TimeSplitCard({ split, paused }: { split: TimeSplit; paused: number }) {
  const parts = [
    { label: 'Work', sec: Math.round(split.work), dot: 'bg-accent' },
    { label: 'Rest', sec: Math.round(split.rest), dot: 'bg-muted' },
    ...(paused >= 5 ? [{ label: 'Paused', sec: paused, dot: 'bg-default' }] : []),
  ];
  const total = parts.reduce((n, p) => n + p.sec, 0) || 1;
  const grow = useSharedValue(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    grow.value = reduce ? 1 : withDelay(480, withSpring(1, { duration: 600, dampingRatio: 1 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: 0.02 + 0.98 * grow.value }] }));

  return (
    <View className="gap-4 rounded-[22px] bg-surface p-4 shadow-surface">
      <Animated.View style={[{ transformOrigin: 'left' }, bar]} className="h-3 flex-row gap-1 overflow-hidden rounded-full">
        {parts.map((p) =>
          p.sec > 0 ? <View key={p.label} className={cn('h-full rounded-full', p.dot)} style={{ flexGrow: p.sec, flexBasis: 0 }} /> : null,
        )}
      </Animated.View>
      <View className="flex-row gap-6">
        {parts.map((p) => (
          <View key={p.label} className="gap-0.5">
            <View className="flex-row items-center gap-1.5">
              <View className={cn('size-2 rounded-full', p.dot)} />
              <AppText variant="caption">{p.label}</AppText>
            </View>
            <AppText variant="title" style={{ fontVariant: ['tabular-nums'] }}>
              {clock(p.sec)}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

const rise = (delay: number) =>
  FadeInDown.delay(delay)
    .duration(DURATION.base)
    .easing(EASE_OUT)
    .withInitialValues({ transform: [{ translateY: 8 }] })
    .reduceMotion(ReduceMotion.System);

function pairs<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += 2) out.push(list.slice(i, i + 2));
  return out;
}

function spoken(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${plural(m, 'minute')} ${plural(s, 'second')}` : plural(s, 'second');
}
