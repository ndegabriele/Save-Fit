import { cn } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Bell, CalendarCheck, Sparkles } from '@/components/ui/icons';
import type { AppIcon } from '@/components/ui/icons';
import { AppText } from '@/components/ui/text';

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

/**
 * How the free trial runs, as three stops on a line: today (everything unlocked), the reminder,
 * and the day the plan starts. The stretch already under way (today) is lime; the rest is still to come.
 * Used on the paywall's trial step, so what the reminder promises and what it says stay together.
 */
export function TrialTimeline({
  endsAt,
  remindAt,
  trialWorkouts,
  monthlyWorkouts,
  price,
}: {
  endsAt: number;
  remindAt: number | null;
  /** Workouts the trial includes (5). */
  trialWorkouts: number;
  /** Workouts a month once the plan starts (30). */
  monthlyWorkouts: number;
  /** "€39.99 a year" */
  price: string;
}) {
  const stops: Stop[] = [
    { icon: Sparkles, when: 'Today', title: 'Your free trial starts', text: `Save up to ${trialWorkouts} workouts from any reel, and play them all.`, now: true },
    ...(remindAt
      ? [{ icon: Bell, when: day(remindAt), title: 'We remind you', text: 'A notification tells you the trial ends tomorrow, so there are no surprises.' }]
      : []),
    { icon: CalendarCheck, when: day(endsAt), title: 'Your plan starts', text: `You pay ${price} and get ${monthlyWorkouts} workouts a month. Cancel by the day before and you pay nothing.` },
  ];
  return (
    <View accessibilityRole="list">
      {stops.map((s, i) => (
        <StopRow key={s.title} stop={s} last={i === stops.length - 1} />
      ))}
    </View>
  );
}

interface Stop {
  icon: AppIcon;
  when: string;
  title: string;
  text: string;
  now?: boolean;
}

function StopRow({ stop, last }: { stop: Stop; last: boolean }) {
  return (
    <View className="flex-row gap-4" accessible accessibilityLabel={`${stop.when}. ${stop.title}. ${stop.text}`}>
      <View className="items-center">
        <View className={cn('size-11 items-center justify-center rounded-full', stop.now ? 'bg-accent' : 'bg-surface shadow-surface')}>
          <Icon icon={stop.icon} size={20} color={stop.now ? 'accent-foreground' : 'foreground'} />
        </View>
        {last ? null : <View className={cn('w-1 flex-1 rounded-full', stop.now ? 'bg-accent' : 'bg-foreground/15')} style={{ minHeight: 28 }} />}
      </View>
      <View className={cn('min-w-0 flex-1 gap-1 pt-1', last ? 'pb-0' : 'pb-7')}>
        <AppText variant="label" className="text-muted">
          {stop.when}
        </AppText>
        <AppText variant="headline">{stop.title}</AppText>
        <AppText variant="body" className="text-foreground/80">
          {stop.text}
        </AppText>
      </View>
    </View>
  );
}
