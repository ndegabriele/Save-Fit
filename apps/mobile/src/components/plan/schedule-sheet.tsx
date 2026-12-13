import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DayChip } from '@/components/plan/day-strip';
import { DayTimeline } from '@/components/plan/day-timeline';
import Animated, { FadeOutDown, SlideInDown } from 'react-native-reanimated';
import { ActionButton } from '@/components/ui/action-button';
import { Check } from '@/components/ui/icons';
import { Sheet } from '@/components/ui/sheet';
import { AppText } from '@/components/ui/text';
import { haptic } from '@/lib/feedback';
import { dateKey, dayChip, dayTitle, formatTime, plansOn, upcomingDays } from '@/lib/plan';
import { useStore } from '@/lib/store';
import { askForWorkoutReminders } from '@/lib/workout-reminders';
import { toHex, useColor } from '@/lib/theme';
import type { Workout } from '@/lib/types';

/**
 * "Add to calendar" from a workout page: the home page's day chips and day timeline in a card overlay.
 * Tapping a time only places the workout (lime outline). It can then be dragged to another time, or another
 * day picked and tapped, and nothing is saved until the Save button that slides up ("Save on Tue 10 · 10:00")
 * is pressed (Nick, 2026-12-09: saving on the first tap felt too abrupt).
 */
export function ScheduleSheet({
  workout,
  isOpen,
  onClose,
  onAdded,
}: {
  workout: Workout;
  isOpen: boolean;
  onClose: () => void;
  /** Called after the plan is saved, with the day and time as the user reads them ("Tomorrow, 10 Dec", 420). */
  onAdded: (day: string, minutes: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const surface = toHex(useColor('surface'));
  const workouts = useStore((s) => s.workouts);
  const plans = useStore((s) => s.plans);
  // "Today" is fixed when the sheet opens, so it moves on if the page was left open past midnight.
  const [today, setToday] = useState(() => new Date());
  const [day, setDay] = useState(() => dateKey(new Date()));
  // Where the workout is placed, before it's saved.
  const [spot, setSpot] = useState<{ date: string; minutes: number } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    const now = new Date();
    setToday(now);
    setDay(dateKey(now));
    setSpot(null);
  }, [isOpen]);
  const days = useMemo(() => upcomingDays(today, 14), [today]);
  // Days with a plan, and the day the workout is placed on, get a dot.
  const planned = useMemo(() => new Set([...plans.map((p) => p.date), ...(spot ? [spot.date] : [])]), [plans, spot]);
  const spotChip = spot ? dayChip(spot.date, today) : null;
  const { title, date } = dayTitle(day, today);
  const dayPlans = plansOn(plans, day);

  return (
    <Sheet isOpen={isOpen} onClose={onClose} title="Add to calendar" heightRatio={0.88} scroll={false}>
      <AppText variant="caption" className="px-5" numberOfLines={2}>
        {spot ? 'Drag it to change the time, or pick another day and tap there.' : `Pick a day, then tap a time to place ${workout.title}.`}
      </AppText>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, gap: 8 }}>
          {days.map((key) => (
            <DayChip key={key} dayKey={key} today={today} selected={day === key} planned={planned.has(key)} onSurface onPress={() => setDay(key)} />
          ))}
        </ScrollView>
      </View>
      <View className="flex-row items-baseline gap-2 border-b border-border px-5 pb-3 pt-1">
        <AppText variant="headline">{title}</AppText>
        <AppText variant="caption">
          {date}
          {dayPlans.length ? ` · ${dayPlans.length === 1 ? '1 workout' : `${dayPlans.length} workouts`} planned` : ''}
        </AppText>
      </View>
      <View className="flex-1">
        <DayTimeline
          key={day}
          plans={dayPlans}
          workouts={workouts}
          isToday={day === dateKey(today)}
          onAddAt={(minutes) => {
            haptic.select();
            setSpot({ date: day, minutes });
          }}
          // Planned workouts are shown so the day's free times are clear; they're edited from Home.
          onOpenPlan={() => {}}
          draft={spot?.date === day ? { workout, minutes: spot.minutes } : null}
          onDraftMove={(minutes) => setSpot({ date: day, minutes })}
          bottomInset={insets.bottom + (spot ? 112 : 24)}
        />
        {spot && spotChip ? (
          <Animated.View entering={SlideInDown.duration(280)} exiting={FadeOutDown.duration(160)} className="absolute inset-x-0 bottom-0 px-5 pt-8" style={{ paddingBottom: Math.max(insets.bottom, 12) + 4 }}>
            {/* The timeline fades out under the button, as on the workout page's bottom bar. */}
            <LinearGradient pointerEvents="none" colors={[`${surface}00`, surface, surface]} locations={[0, 0.45, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
            <ActionButton
              icon={Check}
              label={`Save on ${spotChip.top} ${spotChip.day} · ${formatTime(spot.minutes)}`}
              onPress={() => {
                haptic.success();
                useStore.getState().addPlan({ workoutId: workout.id, date: spot.date, minutes: spot.minutes });
                askForWorkoutReminders();
                const t = dayTitle(spot.date, today);
                onAdded(`${t.title}, ${t.date}`, spot.minutes);
              }}
            />
          </Animated.View>
        ) : null}
      </View>
    </Sheet>
  );
}
