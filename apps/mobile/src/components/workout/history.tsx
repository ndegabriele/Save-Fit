import { useRouter } from 'expo-router';
import { cn } from 'heroui-native';
import { useMemo } from 'react';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Check, ChevronRight, History } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { CATEGORY_LABEL, clock, dateLabel, spentTime, timeOfDay } from '@/lib/format';
import { useStore } from '@/lib/store';
import type { Session } from '@/lib/types';

/**
 * A logged session, the same card everywhere a past workout shows (History, the workout's page):
 * duration leads with the Finished / Ended early chip beside it, then the date and start time in
 * the same type, then the workout, its category and moves underneath.
 */
export function SessionCard({ session, onPress, onLongPress }: { session: Session; onPress?: () => void; onLongPress?: () => void }) {
  const label = `${session.title}, ${dateLabel(session.startedAt)} at ${timeOfDay(session.startedAt)}, ${spentTime(session.activeSec)}, ${session.completed ? 'finished' : 'ended early'}`;
  const card = (
    <View className="gap-4 rounded-[22px] bg-surface p-4 shadow-surface">
      <View className="flex-row items-start justify-between gap-3">
        <Readout value={clock(session.activeSec)} label="Duration" size="lg" />
        <StatusChip completed={session.completed} />
      </View>
      <View className="flex-row gap-6">
        <Readout value={dateLabel(session.startedAt)} label="Date" />
        <Readout value={timeOfDay(session.startedAt)} label="Started" />
      </View>
      <View className="h-px bg-border" />
      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <AppText variant="headline" numberOfLines={1}>
            {session.title}
          </AppText>
          <AppText variant="caption" numberOfLines={1}>
            {CATEGORY_LABEL[session.category]} · {session.movesDone} of {session.movesTotal} moves
          </AppText>
        </View>
        {onPress ? <Icon icon={ChevronRight} size={16} color="muted" /> : null}
      </View>
    </View>
  );
  if (!onPress && !onLongPress) return <View accessible accessibilityLabel={label}>{card}</View>;
  return (
    <Tappable onPress={onPress} onLongPress={onLongPress} feedback="select" scale={0.98} accessibilityLabel={label}>
      {card}
    </Tappable>
  );
}

/** A value in the display face with its caption underneath (no card). */
function Readout({ value, label, size = 'md' }: { value: string; label: string; size?: 'md' | 'lg' }) {
  return (
    <View>
      <AppText
        variant="number"
        className={size === 'lg' ? 'text-[40px] leading-[44px]' : 'text-[24px] leading-[28px]'}
        style={{ fontVariant: ['tabular-nums'] }}
        numberOfLines={1}
      >
        {value}
      </AppText>
      <AppText variant="caption">{label}</AppText>
    </View>
  );
}

function StatusChip({ completed }: { completed: boolean }) {
  return (
    <View className={cn('h-7 flex-row items-center gap-1 rounded-full px-3', completed ? 'bg-accent' : 'bg-warning-soft')}>
      {completed ? <Icon icon={Check} size={12} color="accent-foreground" weight="bold" /> : null}
      <AppText variant="label" className={cn('text-[12px] leading-[16px]', completed ? 'text-accent-foreground' : 'text-warning-soft-foreground')}>
        {completed ? 'Finished' : 'Ended early'}
      </AppText>
    </View>
  );
}

/** Times done, best time and last done, then the latest sessions. On each workout's page. */
export function WorkoutHistory({ workoutId }: { workoutId: string }) {
  const router = useRouter();
  const all = useStore((s) => s.sessions);
  const sessions = useMemo(() => all.filter((s) => s.workoutId === workoutId), [all, workoutId]);
  const finished = sessions.filter((s) => s.completed);
  const best = finished.length ? Math.min(...finished.map((s) => s.activeSec)) : null;
  const avg = finished.length ? finished.reduce((n, s) => n + s.activeSec, 0) / finished.length : null;

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <AppText variant="overline">History</AppText>
        {sessions.length > 3 ? (
          <Tappable onPress={() => router.push({ pathname: '/history', params: { workoutId } })} feedback="select" accessibilityLabel="See all sessions" hitSlop={8}>
            <AppText variant="label" className="text-muted">
              See all {sessions.length}
            </AppText>
          </Tappable>
        ) : null}
      </View>

      {sessions.length ? (
        <>
          <View className="flex-row gap-3">
            <Figure value={String(finished.length)} label={finished.length === 1 ? 'Time done' : 'Times done'} />
            <Figure value={best !== null ? clock(best) : '–'} label="Best time" />
            <Figure value={avg !== null ? clock(avg) : '–'} label="Average" />
          </View>
          <View className="gap-3">
            {sessions.slice(0, 3).map((s) => (
              <SessionCard key={s.id} session={s} />
            ))}
          </View>
        </>
      ) : (
        <View className="flex-row items-center gap-3 rounded-[22px] bg-surface p-4 shadow-surface">
          <View className="size-10 items-center justify-center rounded-full bg-default">
            <Icon icon={History} size={20} color="muted" />
          </View>
          <AppText variant="body" className="flex-1 text-muted">
            Finish this workout and your times show up here.
          </AppText>
        </View>
      )}
    </View>
  );
}

/** A number and its label in a small card. */
export function Figure({ value, label, className }: { value: string; label: string; className?: string }) {
  return (
    <View className={cn('flex-1 gap-1 rounded-[22px] bg-surface p-4 shadow-surface', className)}>
      <AppText variant="title" style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </AppText>
      <AppText variant="caption" numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}
