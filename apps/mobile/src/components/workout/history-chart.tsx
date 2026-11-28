import { Tabs, cn } from 'heroui-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { dateLabel, dayLabel, spentTime, timeOfDay } from '@/lib/format';
import type { Session } from '@/lib/types';

type Mode = 'week' | 'month';

const PLOT = 160; // plot height
// Dataviz spacer: a 2px surface gap between stacked sessions and between a month's bars.
const SPACER = 2;
const RADIUS = 4; // rounded data-end
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180];

interface Day {
  start: number;
  sessions: Session[];
  minutes: number;
}

/**
 * Time spent per day for a week or a month: one bar per day, each workout a stacked segment
 * (oldest at the bottom). Tap a day to see what was done; arrows step back through earlier periods.
 * The session list under the chart is its table view.
 */
export function HistoryChart({ sessions }: { sessions: Session[] }) {
  const [mode, setMode] = useState<Mode>('week');
  const [offset, setOffset] = useState(0); // 0 = this week / month, -1 = the one before ...
  const [selected, setSelected] = useState<number | null>(null);

  const days = useMemo(() => periodDays(mode, offset, sessions), [mode, offset, sessions]);
  const total = days.reduce((n, d) => n + d.minutes, 0);
  const count = days.reduce((n, d) => n + d.sessions.length, 0);
  const { top, ticks } = scale(Math.max(...days.map((d) => d.minutes)));
  const today = startOfDay(Date.now());
  const pick = days.find((d) => d.start === selected) ?? null;

  const go = (o: number) => {
    setOffset(o);
    setSelected(null);
  };

  return (
    <View className="gap-4 rounded-[22px] bg-surface p-4 shadow-surface">
      <Tabs
        value={mode}
        onValueChange={(v) => {
          setMode(v as Mode);
          go(0);
        }}
      >
        <Tabs.List className="w-full">
          <Tabs.Indicator />
          <Tabs.Trigger value="week" className="flex-1">
            <Tabs.Label>Week</Tabs.Label>
          </Tabs.Trigger>
          <Tabs.Trigger value="month" className="flex-1">
            <Tabs.Label>Month</Tabs.Label>
          </Tabs.Trigger>
        </Tabs.List>
      </Tabs>

      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <AppText variant="caption">{periodLabel(mode, offset, days)}</AppText>
          <AppText variant="number" className="text-[32px] leading-[36px]" style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1}>
            {total ? spentTime(total * 60) : '0 min'}
          </AppText>
          <AppText variant="caption">
            {count} {count === 1 ? 'workout' : 'workouts'}
          </AppText>
        </View>
        <RoundButton icon={ChevronLeft} size={36} tone="ghost" label={`Previous ${mode}`} onPress={() => go(offset - 1)} feedback="select" />
        <RoundButton icon={ChevronRight} size={36} tone="ghost" label={`Next ${mode}`} onPress={() => go(offset + 1)} disabled={offset >= 0} feedback="select" />
      </View>

      <View className="flex-row gap-2">
        <View className="flex-1">
          {/* Recessive grid, behind the bars. */}
          <View pointerEvents="none" className="absolute inset-x-0 top-0" style={{ height: PLOT }}>
            {ticks.map((t) => (
              <View key={t} className={cn('absolute inset-x-0 h-px', t === 0 ? 'bg-border' : 'bg-border/50')} style={{ bottom: (t / top) * PLOT }} />
            ))}
          </View>
          <View className="flex-row">
            {days.map((d, i) => {
              const on = selected === d.start;
              const dim = selected !== null && !on;
              const label = `${dateLabel(d.start)}, ${d.sessions.length ? `${d.sessions.length} ${d.sessions.length === 1 ? 'workout' : 'workouts'}, ${spentTime(d.minutes * 60)}` : 'no workouts'}`;
              const xLabel = mode === 'week' ? WEEKDAY[i] : '';
              return (
                <Tappable
                  key={d.start}
                  className="flex-1"
                  scale={1}
                  feedback="select"
                  disabled={!d.sessions.length}
                  onPress={() => setSelected(on ? null : d.start)}
                  accessibilityLabel={label}
                  accessibilityState={{ selected: on }}
                >
                  <View className="items-center">
                    <View className="w-full items-center justify-end" style={{ height: PLOT, paddingHorizontal: SPACER / 2 }}>
                      <View className={cn(mode === 'week' ? 'w-6' : 'w-full', dim && 'opacity-30')} style={{ gap: SPACER }}>
                        {[...d.sessions].reverse().map((s, j) => (
                          <View
                            key={s.id}
                            className="bg-chart-bar"
                            style={{
                              height: Math.max(SPACER, (s.activeSec / 60 / top) * PLOT - (j ? SPACER : 0)),
                              borderTopLeftRadius: j === 0 ? RADIUS : 0,
                              borderTopRightRadius: j === 0 ? RADIUS : 0,
                            }}
                          />
                        ))}
                      </View>
                    </View>
                    <View className="h-8 items-center justify-end">
                      <AppText
                        variant="caption"
                        numberOfLines={1}
                        className={cn('w-8 text-center', d.start === today && 'font-semibold text-foreground', on && 'text-foreground')}
                      >
                        {xLabel}
                      </AppText>
                    </View>
                  </View>
                </Tappable>
              );
            })}
          </View>
          {mode === 'month' ? (
            // Month dates every 7 days, centred under their bar; drawn over the columns so they never clip.
            <View pointerEvents="none" className="absolute inset-x-0 bottom-0 h-8">
              {days.map((d, i) =>
                i % 7 === 0 ? (
                  <AppText
                    key={d.start}
                    variant="caption"
                    className={cn('absolute bottom-0 w-8 -ml-4 text-center', d.start === today && 'font-semibold text-foreground')}
                    style={{ left: `${((i + 0.5) / days.length) * 100}%` }}
                  >
                    {i + 1}
                  </AppText>
                ) : null,
              )}
            </View>
          ) : null}
        </View>
        {/* Minute scale on the right, lined up with the grid. */}
        <View className="w-8" style={{ height: PLOT }}>
          {ticks.slice(1).map((t) => (
            <AppText key={t} variant="caption" className="absolute left-0" style={{ bottom: (t / top) * PLOT - 8 }}>
              {tickLabel(t)}
            </AppText>
          ))}
        </View>
      </View>

      {pick ? (
        <Animated.View key={pick.start} entering={FadeIn.duration(160)} className="gap-3 border-t border-border pt-4">
          <View className="flex-row items-baseline justify-between">
            <AppText variant="headline">{dayLabel(pick.start)}</AppText>
            <AppText variant="label" style={{ fontVariant: ['tabular-nums'] }}>
              {spentTime(pick.minutes * 60)}
            </AppText>
          </View>
          {pick.sessions.map((s) => (
            <View key={s.id} className="flex-row items-center gap-3">
              <View className="h-4 w-1 rounded-full bg-chart-bar" />
              <AppText variant="body" className="flex-1" numberOfLines={1}>
                {s.title}
              </AppText>
              <AppText variant="caption" style={{ fontVariant: ['tabular-nums'] }}>
                {timeOfDay(s.startedAt)} · {spentTime(s.activeSec)}
              </AppText>
            </View>
          ))}
        </Animated.View>
      ) : (
        <AppText variant="caption" className="text-center">
          {count ? 'Tap a day to see its workouts' : `Nothing logged this ${mode}`}
        </AppText>
      )}
    </View>
  );
}

function startOfDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** The days of the week (Monday first) or month `offset` periods from now, with their sessions oldest first. */
function periodDays(mode: Mode, offset: number, sessions: Session[]): Day[] {
  const now = new Date();
  const first =
    mode === 'week'
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + offset * 7)
      : new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const length = mode === 'week' ? 7 : new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const days: Day[] = [];
  for (let i = 0; i < length; i++) {
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i).getTime();
    const end = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i + 1).getTime();
    const list = sessions.filter((s) => s.startedAt >= start && s.startedAt < end).sort((a, b) => a.startedAt - b.startedAt);
    days.push({ start, sessions: list, minutes: list.reduce((n, s) => n + s.activeSec / 60, 0) });
  }
  return days;
}

/** A round top for the axis (at least 30 min) with at most three gridlines above zero. */
function scale(max: number): { top: number; ticks: number[] } {
  const target = Math.max(max, 30);
  const step = STEPS.find((s) => target / s <= 3) ?? Math.ceil(target / 3 / 60) * 60;
  const top = Math.ceil(target / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  return { top, ticks };
}

function tickLabel(min: number): string {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${m}` : `${h}h`;
}

function periodLabel(mode: Mode, offset: number, days: Day[]): string {
  if (offset === 0) return mode === 'week' ? 'This week' : 'This month';
  if (offset === -1) return mode === 'week' ? 'Last week' : 'Last month';
  const a = new Date(days[0]?.start ?? Date.now());
  if (mode === 'month') return `${MONTHS[a.getMonth()]}${a.getFullYear() === new Date().getFullYear() ? '' : ` ${a.getFullYear()}`}`;
  const b = new Date(days[days.length - 1]?.start ?? Date.now());
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()} – ${b.getDate()} ${SHORT_MONTHS[a.getMonth()]}`
    : `${a.getDate()} ${SHORT_MONTHS[a.getMonth()]} – ${b.getDate()} ${SHORT_MONTHS[b.getMonth()]}`;
}
