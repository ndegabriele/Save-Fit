import { cn } from 'heroui-native';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { Dumbbell } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { dayChip } from '@/lib/plan';

export type HomeView = 'workouts' | string;

/**
 * The top of the home page: a Workouts tab, then the coming days inline in one carousel.
 * It sits on an edge-to-edge surface panel that runs up under the status bar and rounds off at the
 * bottom, so it reads as the page's header. Days with something planned get a dot.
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
  const insets = useSafeAreaInsets();
  return (
    <View className="z-10 rounded-b-[32px] bg-surface shadow-surface" style={{ paddingTop: insets.top }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 8 }}>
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
