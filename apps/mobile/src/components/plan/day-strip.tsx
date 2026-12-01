import { cn } from 'heroui-native';
import { BlurView } from 'expo-blur';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { Dumbbell } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { dayChip } from '@/lib/plan';

export type HomeView = 'workouts' | string;

/**
 * The top of the home page: a Workouts tab, then the coming days inline in one carousel.
 * It floats over the page as a frosted-glass header that runs up under the status bar and rounds
 * off at the bottom, so the library scrolls underneath it. Reports its height so the page can
 * start its content below it. Days with something planned get a dot.
 * Chips use a fixed 24px radius: HeroUI's rounded-3xl is 36px, more than half a 56px chip, which iOS draws as a cropped circle.
 */
export function DayStrip({
  days,
  today,
  value,
  onChange,
  planned,
  onHeight,
}: {
  days: string[];
  today: Date;
  value: HomeView;
  onChange: (v: HomeView) => void;
  planned: Set<string>;
  onHeight?: (h: number) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View className="absolute inset-x-0 top-0 z-10 overflow-hidden rounded-b-[32px]" style={{ paddingTop: insets.top }} onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}>
      {/* Glass: blur what scrolls beneath, then a see-through wash of the surface colour so it follows the theme. */}
      <BlurView intensity={40} tint="default" style={StyleSheet.absoluteFill} />
      <View className="absolute inset-0 bg-surface opacity-70" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 8 }}>
        <Tappable onPress={() => onChange('workouts')} feedback="select" accessibilityLabel="Your workouts" accessibilityState={{ selected: value === 'workouts' }}>
          <View className={cn('h-16 flex-row items-center gap-2 rounded-[24px] px-5', value === 'workouts' ? 'bg-foreground' : 'bg-surface shadow-surface')}>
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
              <View className={cn('h-16 w-14 items-center justify-center rounded-[24px] pb-2', on ? 'bg-accent' : 'bg-surface shadow-surface', chip.isToday && !on && 'border-2 border-accent')}>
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
