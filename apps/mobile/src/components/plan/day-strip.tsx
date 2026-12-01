import { cn } from 'heroui-native';
import { ScrollView, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Dumbbell } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { dayChip } from '@/lib/plan';

export type HomeView = 'workouts' | string;

/**
 * The top of the home page: a Workouts tab, then the coming days inline in one carousel,
 * sitting on a rounded surface panel so the header reads as one block. The panel's radius is the
 * chips' radius plus its padding, so the corners stay concentric. Days with something planned get a dot.
 */
export function DayStrip({
  days,
  today,
  value,
  onChange,
  planned,
}: {
  days: string[];
  today: Date;
  value: HomeView;
  onChange: (v: HomeView) => void;
  planned: Set<string>;
}) {
  return (
    // Shadow on the outer view, clipping on the inner one: iOS drops a shadow on a view that clips.
    <View className="mx-3 rounded-[32px] bg-surface shadow-surface">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="rounded-[32px]" style={{ overflow: 'hidden' }} contentContainerStyle={{ padding: 8, gap: 8 }}>
        <Tappable onPress={() => onChange('workouts')} feedback="select" accessibilityLabel="Your workouts" accessibilityState={{ selected: value === 'workouts' }}>
          <View className={cn('h-16 flex-row items-center gap-2 rounded-3xl px-5', value === 'workouts' ? 'bg-foreground' : 'bg-default')}>
            <Icon icon={Dumbbell} size={20} color={value === 'workouts' ? 'background' : 'foreground'} />
            <AppText variant="headline" className={value === 'workouts' ? 'text-background' : undefined}>
              Workouts
            </AppText>
          </View>
        </Tappable>
        {/* Hairline between the tab and the days. */}
        <View className="my-4 w-px bg-border" />
        {days.map((key) => {
          const chip = dayChip(key, today);
          const on = value === key;
          return (
            <Tappable key={key} onPress={() => onChange(key)} feedback="select" accessibilityLabel={`${chip.isToday ? 'Today, ' : ''}${chip.top} ${chip.day}`} accessibilityState={{ selected: on }}>
              {/* Today gets an accent outline instead of a "Today" label. */}
              <View className={cn('h-16 w-14 items-center justify-center rounded-3xl pb-2', on ? 'bg-accent' : 'bg-default', chip.isToday && !on && 'border-2 border-accent')}>
                <AppText variant="caption" className={cn('text-[12px] leading-[16px]', on ? 'text-accent-foreground' : 'text-muted')}>
                  {chip.top}
                </AppText>
                {/* Tight leading pulls the date up under the day name, so the pair reads as one centred group. */}
                <AppText variant="headline" className={cn('leading-[20px]', on ? 'text-accent-foreground' : undefined)}>
                  {chip.day}
                </AppText>
                {/* The dot sits on its own at the bottom so the day and date stay centred as one group. */}
                <View className={cn('absolute bottom-1 size-2 rounded-full', planned.has(key) ? (on ? 'bg-accent-foreground' : 'bg-accent') : 'bg-transparent')} />
              </View>
            </Tappable>
          );
        })}
      </ScrollView>
    </View>
  );
}
