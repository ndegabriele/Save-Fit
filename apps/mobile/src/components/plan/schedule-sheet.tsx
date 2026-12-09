import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DayChip } from '@/components/plan/day-strip';
import { DayTimeline } from '@/components/plan/day-timeline';
import { Sheet } from '@/components/ui/sheet';
import { AppText } from '@/components/ui/text';
import { dateKey, dayTitle, plansOn, upcomingDays } from '@/lib/plan';
import { useStore } from '@/lib/store';
import type { Workout } from '@/lib/types';

/**
 * "Add to calendar" from a workout page: the home page's day chips and day timeline in a card overlay.
 * Pick a day, tap a time, and this workout is planned there (Nick, 2026-12-09).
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
  const workouts = useStore((s) => s.workouts);
  const plans = useStore((s) => s.plans);
  // "Today" is fixed when the sheet opens, so it moves on if the page was left open past midnight.
  const [today, setToday] = useState(() => new Date());
  const [day, setDay] = useState(() => dateKey(new Date()));
  useEffect(() => {
    if (!isOpen) return;
    const now = new Date();
    setToday(now);
    setDay(dateKey(now));
  }, [isOpen]);
  const days = useMemo(() => upcomingDays(today, 14), [today]);
  const planned = useMemo(() => new Set(plans.map((p) => p.date)), [plans]);
  const { title, date } = dayTitle(day, today);
  const dayPlans = plansOn(plans, day);

  return (
    <Sheet isOpen={isOpen} onClose={onClose} title="Add to calendar" heightRatio={0.88} scroll={false}>
      <AppText variant="caption" className="px-5" numberOfLines={2}>
        Pick a day, then tap a time to plan {workout.title}.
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
            useStore.getState().addPlan({ workoutId: workout.id, date: day, minutes });
            onAdded(`${title}, ${date}`, minutes);
          }}
          // Planned workouts are shown so the day's free times are clear; they're edited from Home.
          onOpenPlan={() => {}}
          bottomInset={insets.bottom + 24}
        />
      </View>
    </Sheet>
  );
}
