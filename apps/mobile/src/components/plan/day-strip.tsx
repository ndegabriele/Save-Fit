import { cn } from 'heroui-native';
import { BlurView } from 'expo-blur';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { Dumbbell } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { useLayout } from '@/lib/layout';
import { dayChip } from '@/lib/plan';

/** A day chip's width on a phone, and the narrowest it gets on a tablet. */
const CHIP = 56;
const GAP = 8;

/**
 * Tablet only: the day chips widen so whole chips fill the row from the Workouts tab to the right edge,
 * instead of stopping short (landscape) or ending on a cut-off chip (portrait). The rest scroll as on a phone.
 */
function useChipWidth(count: number, rowW: number, tabW: number): number | undefined {
  const { tablet } = useLayout();
  if (!tablet || !rowW || !tabW) return undefined;
  // Row less its 20 pt sides, the tab, and the hairline (1 pt) with a gap either side.
  const room = rowW - 40 - tabW - GAP - 1 - GAP;
  const fit = Math.max(1, Math.min(count, Math.floor((room + GAP) / (CHIP + GAP))));
  return Math.max(CHIP, (room - (fit - 1) * GAP) / fit);
}

export type HomeView = 'workouts' | string;

/**
 * The top of the home page: a Workouts tab, then the coming days inline in one carousel.
 * It floats over the page as a frosted-glass header that runs up under the status bar and rounds
 * off at the bottom, so the library scrolls underneath it. Reports its height so the page can
 * start its content below it. Days with something planned get a dot.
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
  const { tablet } = useLayout();
  const [rowW, setRowW] = useState(0);
  const [tabW, setTabW] = useState(0);
  const chipW = useChipWidth(days.length, rowW, tabW);
  return (
    <View className="absolute inset-x-0 top-0 z-10 overflow-hidden rounded-b-[32px]" style={{ paddingTop: insets.top }} onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}>
      {/* Glass: blur what scrolls beneath, then a see-through wash of the surface colour so it follows the theme. */}
      <BlurView intensity={40} tint="default" style={StyleSheet.absoluteFill} />
      <View className="absolute inset-0 bg-surface opacity-70" />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        onLayout={tablet ? (e) => setRowW(e.nativeEvent.layout.width) : undefined}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 8 }}>
        <Tappable onPress={() => onChange('workouts')} feedback="select" accessibilityLabel="Your workouts" accessibilityState={{ selected: value === 'workouts' }}>
          <View onLayout={tablet ? (e) => setTabW(e.nativeEvent.layout.width) : undefined} className={cn('h-16 flex-row items-center gap-2 rounded-3xl px-5', value === 'workouts' ? 'bg-foreground' : 'bg-surface shadow-surface')}>
            <Icon icon={Dumbbell} size={20} color={value === 'workouts' ? 'background' : 'foreground'} />
            <AppText variant="headline" className={value === 'workouts' ? 'text-background' : undefined}>
              Workouts
            </AppText>
          </View>
        </Tappable>
        {/* Hairline between the tab and the days. */}
        <View className="my-4 w-px bg-border" />
        {days.map((key) => (
          <DayChip key={key} dayKey={key} today={today} selected={value === key} planned={planned.has(key)} width={chipW} onPress={() => onChange(key)} />
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * One day in a calendar row: weekday over date, lime when selected, a lime outline for today and a dot when
 * something is planned. Shared by the home header and the "Add to calendar" sheet so both read the same.
 */
export function DayChip({
  dayKey,
  today,
  selected,
  planned,
  width,
  onSurface,
  onPress,
}: {
  dayKey: string;
  today: Date;
  selected: boolean;
  planned: boolean;
  width?: number;
  /** Inside a sheet (already the surface colour): unselected chips take the grey fill so they still show in dark mode. */
  onSurface?: boolean;
  onPress: () => void;
}) {
  const chip = dayChip(dayKey, today);
  const on = selected;
  return (
    <Tappable onPress={onPress} feedback="select" accessibilityLabel={`${chip.isToday ? 'Today, ' : ''}${chip.top} ${chip.day}`} accessibilityState={{ selected: on }}>
      {/* Today is in ink (dark on light, light on dark) instead of a "Today" label; selected days are lime. */}
      <View style={width ? { width } : undefined} className={cn('h-16 w-14 items-center justify-center rounded-3xl pb-2', on ? 'bg-accent' : chip.isToday ? 'bg-foreground' : onSurface ? 'bg-default' : 'bg-surface shadow-surface')}>
        <AppText variant="caption" className={cn('text-[12px] leading-[16px]', on ? 'text-accent-foreground' : chip.isToday ? 'text-background/70' : 'text-muted')}>
          {chip.top}
        </AppText>
        {/* Tight leading pulls the date up under the day name, so the pair reads as one centred group. */}
        <AppText variant="headline" className={cn('leading-[20px]', on ? 'text-accent-foreground' : chip.isToday ? 'text-background' : undefined)}>
          {chip.day}
        </AppText>
        {/* The dot sits on its own at the bottom so the day and date stay centred as one group. */}
        <View className={cn('absolute bottom-1 size-2 rounded-full', planned ? (on ? 'bg-accent-foreground' : 'bg-accent') : 'bg-transparent')} />
      </View>
    </Tappable>
  );
}
