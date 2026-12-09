import { cn } from 'heroui-native';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { Gesture, GestureDetector, ScrollView as GestureScrollView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Plus } from '@/components/ui/icons';
import { Icon } from '@/components/ui/icon';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { CATEGORY_LABEL } from '@/lib/format';
import { haptic } from '@/lib/feedback';
import { DAY_END_HOUR, DAY_START_HOUR, HOUR_H, TIME_STEP, formatTime, timeToY, type Plan } from '@/lib/plan';
import { workoutMinutes } from '@/lib/sequence';
import { CATEGORY_BG } from '@/lib/theme';
import type { Workout } from '@/lib/types';

const HOURS = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR + 1 }, (_, i) => DAY_START_HOUR + i);
/** Width of the hour labels column. */
const GUTTER = 56;
/** A planned workout's card never gets shorter than this, however short the workout. */
const MIN_CARD_H = 64;

/**
 * One day as a vertical timeline. Every hour is a row you can tap to plan a workout at that time;
 * planned workouts sit on top at their time, as tall as they last.
 */
export function DayTimeline({
  plans,
  workouts,
  isToday,
  onAddAt,
  onOpenPlan,
  bottomInset,
  draft,
  onDraftMove,
  onPlanMove,
}: {
  plans: Plan[];
  workouts: Workout[];
  isToday: boolean;
  onAddAt: (minutes: number) => void;
  onOpenPlan: (plan: Plan) => void;
  bottomInset: number;
  /** A workout placed but not saved yet ("Add to calendar"): drawn outlined in lime, and draggable when onDraftMove is set. */
  draft?: { workout: Workout; minutes: number } | null;
  onDraftMove?: (minutes: number) => void;
  /** Home: a planned workout long-pressed and dragged to a new time (the page reopens its card to confirm). */
  onPlanMove?: (plan: Plan, minutes: number) => void;
}) {
  const scroller = useRef<ScrollViewInstance>(null);
  const [now, setNow] = useState(() => new Date());
  const nowMin = now.getHours() * 60 + now.getMinutes();

  // Keep the "now" line honest while the page is open.
  useEffect(() => {
    if (!isToday) return;
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, [isToday]);

  // Open on the part of the day that matters: an hour before now today, else the first plan, else 7 am.
  useEffect(() => {
    const first = plans[0]?.minutes;
    const target = isToday ? nowMin - 60 : (first ?? 7 * 60) - 30;
    const y = Math.max(0, timeToY(target));
    const t = setTimeout(() => scroller.current?.scrollTo({ y, animated: false }), 0);
    return () => clearTimeout(t);
    // Only when the day changes, not on every plan edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isToday, plans.length === 0]);

  const height = HOURS.length * HOUR_H;
  // With a draggable draft the gesture handler's ScrollView is used, so a drag on the card wins over scrolling.
  const Scroller = onDraftMove || onPlanMove ? GestureScrollView : ScrollView;

  return (
    <Scroller ref={scroller as never} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 8, paddingBottom: bottomInset }}>
      <View style={{ height }} className="mx-5">
        {/* Hour rows: tap anywhere on a row to plan at that hour. */}
        {HOURS.map((h) => {
          const past = isToday && (h + 1) * 60 <= nowMin;
          return (
            <Tappable key={h} onPress={() => onAddAt(h * 60)} feedback="select" scale={0.99} accessibilityLabel={`Plan a workout at ${formatTime(h * 60)}`}>
              <View className="flex-row" style={{ height: HOUR_H }}>
                <View style={{ width: GUTTER }} />
                <View className={cn('flex-1 border-t border-border', past && 'opacity-60')}>
                  {/* A quiet + on empty rows, so it's clear they're tappable. */}
                  <View className="flex-1 flex-row items-center justify-end pr-2 opacity-40">
                    <Icon icon={Plus} size={16} color="muted" />
                  </View>
                </View>
              </View>
            </Tappable>
          );
        })}

        {/* Hour labels sit centred on their line. A separate layer, because pressables clip what overflows them. */}
        {HOURS.map((h, i) => (
          <View key={h} pointerEvents="none" className="absolute left-0" style={{ top: i * HOUR_H - 8, width: GUTTER }}>
            <AppText
              variant="caption"
              className={cn('text-[12px] leading-[16px]', isToday && (h + 1) * 60 <= nowMin && 'opacity-40')}
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {formatTime(h * 60)}
            </AppText>
          </View>
        ))}

        {/* Now line */}
        {isToday && nowMin >= DAY_START_HOUR * 60 && nowMin <= (DAY_END_HOUR + 1) * 60 ? (
          <View pointerEvents="none" className="absolute right-0 flex-row items-center" style={{ top: timeToY(nowMin) - 4, left: GUTTER - 4 }}>
            <View className="size-2 rounded-full bg-danger" />
            <View className="h-px flex-1 bg-danger" />
          </View>
        ) : null}

        {/* Planned workouts */}
        {plans.map((plan) => {
          const w = workouts.find((x) => x.id === plan.workoutId);
          if (!w) return null;
          return <PlanCard key={plan.id} plan={plan} workout={w} onPress={() => onOpenPlan(plan)} onMove={onPlanMove ? (m) => onPlanMove(plan, m) : undefined} />;
        })}

        {draft ? <DraftCard workout={draft.workout} minutes={draft.minutes} onMove={onDraftMove} /> : null}
      </View>
    </Scroller>
  );
}

const MIN_START = DAY_START_HOUR * 60;
const MAX_START = DAY_END_HOUR * 60 + 60 - TIME_STEP;

/**
 * Drag a card up or down the timeline in 15-minute steps (a light tick each step). The card follows the finger
 * step by step, its time label updates live, and onMove gets the new start when the finger lifts.
 */
function useDragTime(minutes: number, onMove?: (minutes: number) => void, opts: { longPress?: boolean; snapBack?: boolean } = {}) {
  const { longPress = false, snapBack = false } = opts;
  const [live, setLive] = useState(minutes);
  const shift = useSharedValue(0);
  const step = useSharedValue(0);
  // A long-pressed card lifts a little (grows 3%) while it's held, so it's clear it can be dragged.
  const lifted = useSharedValue(0);
  // The parent moved the card to its new time: drop the drag offset in the same frame.
  useLayoutEffect(() => {
    shift.set(0);
    step.set(0);
    setLive(minutes);
  }, [minutes, shift, step]);
  const onStep = (n: number) => {
    setLive(minutes + n * TIME_STEP);
    haptic.select();
  };
  const lift = () => haptic.firm();
  const base = Gesture.Pan().enabled(!!onMove);
  // Long press first (Home's saved plans, which a tap opens), or straight away (the placed card).
  const gesture = (longPress ? base.activateAfterLongPress(300) : base.minDistance(2))
    .onStart(() => {
      'worklet';
      if (longPress) {
        lifted.set(withTiming(1, { duration: 120 }));
        scheduleOnRN(lift);
      }
    })
    .onFinalize(() => {
      'worklet';
      lifted.set(withTiming(0, { duration: 160 }));
    })
    .onUpdate((e) => {
      'worklet';
      const raw = Math.round((e.translationY / HOUR_H) * (60 / TIME_STEP));
      const n = Math.min((MAX_START - minutes) / TIME_STEP, Math.max((MIN_START - minutes) / TIME_STEP, raw));
      shift.set((n * TIME_STEP * HOUR_H) / 60);
      if (n !== step.get()) {
        step.set(n);
        scheduleOnRN(onStep, n);
      }
    })
    .onEnd(() => {
      'worklet';
      if (onMove && step.get() !== 0) {
        scheduleOnRN(onMove, minutes + step.get() * TIME_STEP);
        // Nothing is saved yet: the card goes back to its time while the confirm sheet opens.
        if (snapBack) {
          shift.set(0);
          step.set(0);
          scheduleOnRN(setLive, minutes);
        }
      } else {
        shift.set(0);
        step.set(0);
        scheduleOnRN(setLive, minutes);
      }
    });
  const style = useAnimatedStyle(() => ({ zIndex: lifted.get() > 0 ? 10 : 0, transform: [{ translateY: shift.get() }, { scale: 1 + lifted.get() * 0.03 }] }));
  return { gesture, style, live };
}

function cardHeight(workout: Workout): number {
  const mins = workoutMinutes(workout);
  return Math.max(MIN_CARD_H, Math.round(((mins / 60) * HOUR_H) / 4) * 4);
}

/** A saved plan: tap to edit it; on Home, long press and drag to move it. */
function PlanCard({ plan, workout, onPress, onMove }: { plan: Plan; workout: Workout; onPress: () => void; onMove?: (minutes: number) => void }) {
  const { gesture, style, live } = useDragTime(plan.minutes, onMove, { longPress: true, snapBack: true });
  const mins = workoutMinutes(workout);
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View className="absolute right-0" style={[{ top: timeToY(plan.minutes) + 2, left: GUTTER + 4, height: cardHeight(workout) - 4 }, style]}>
        {/* onLongPress is claimed so releasing after a drag doesn't also count as a tap. */}
        <Tappable onPress={onPress} onLongPress={onMove ? () => {} : undefined} accessibilityLabel={`${workout.title} at ${formatTime(plan.minutes)}`} className="flex-1">
          <View className={cn('flex-1 justify-center rounded-2xl px-4 py-2', CATEGORY_BG[workout.category])}>
            <AppText variant="headline" numberOfLines={1}>
              {workout.title}
            </AppText>
            <AppText variant="caption" numberOfLines={1} className="text-foreground/80" style={{ fontVariant: ['tabular-nums'] }}>
              {formatTime(live)} · {mins} min · {CATEGORY_LABEL[workout.category]}
            </AppText>
          </View>
        </Tappable>
      </Animated.View>
    </GestureDetector>
  );
}

/** The placed, unsaved workout: lime outline, its time live while dragging, moving in 15-minute steps. */
function DraftCard({ workout, minutes, onMove }: { workout: Workout; minutes: number; onMove?: (minutes: number) => void }) {
  const { gesture, style, live } = useDragTime(minutes, onMove);
  const mins = workoutMinutes(workout);
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessibilityLabel={`${workout.title} at ${formatTime(live)}, not saved yet. Drag to move.`}
        className="absolute right-0"
        style={[{ top: timeToY(minutes) + 2, left: GUTTER + 4, height: cardHeight(workout) - 4 }, style]}
      >
        <View className={cn('flex-1 justify-center rounded-2xl border-2 border-accent px-4 py-2 shadow-overlay', CATEGORY_BG[workout.category])}>
          <AppText variant="headline" numberOfLines={1}>
            {workout.title}
          </AppText>
          <AppText variant="caption" numberOfLines={1} className="text-foreground/80" style={{ fontVariant: ['tabular-nums'] }}>
            {formatTime(live)} · {mins} min · Drag to move
          </AppText>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}
