import { useRouter } from 'expo-router';
import { cn } from 'heroui-native';
import { useMemo } from 'react';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Check, ChevronRight, History } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { CATEGORY_LABEL, clock, dayLabel, spentTime, timeOfDay } from '@/lib/format';
import { useStore } from '@/lib/store';
import type { Session } from '@/lib/types';

/**
 * One logged session: when it started on the left, how long it took on the right.
 * With `showTitle` (the History screen) the workout's name leads the row.
 */
export function SessionRow({ session, showTitle, onPress, onLongPress }: { session: Session; showTitle?: boolean; onPress?: () => void; onLongPress?: () => void }) {
  const when = `${showTitle ? '' : `${dayLabel(session.startedAt)} · `}${timeOfDay(session.startedAt)}`;
  const status = session.completed ? 'Finished' : `Ended early · ${session.movesDone} of ${session.movesTotal} moves`;
  const body = (
    <View className="min-h-16 flex-row items-center gap-3 py-3">
      <View className="flex-1">
        <AppText variant="headline" numberOfLines={1}>
          {showTitle ? session.title : when}
        </AppText>
        <AppText variant="caption" numberOfLines={1}>
          {showTitle ? `${when} · ${status}` : status}
        </AppText>
      </View>
      <AppText variant="headline" style={{ fontVariant: ['tabular-nums'] }} accessibilityLabel={spentTime(session.activeSec)}>
        {clock(session.activeSec)}
      </AppText>
      {onPress ? <Icon icon={ChevronRight} size={16} color="muted" /> : null}
    </View>
  );
  if (!onPress && !onLongPress) return body;
  return (
    <Tappable onPress={onPress} onLongPress={onLongPress} feedback="select" scale={0.99} accessibilityLabel={`${session.title}, ${dayLabel(session.startedAt)} at ${timeOfDay(session.startedAt)}, ${spentTime(session.activeSec)}, ${status}`}>
      {body}
    </Tappable>
  );
}

/**
 * A session on the History screen: the duration leads, start time and finished/ended-early on the
 * right, then the workout underneath. Every card has the same three parts in the same places.
 */
export function SessionCard({ session, onPress, onLongPress }: { session: Session; onPress?: () => void; onLongPress?: () => void }) {
  return (
    <Tappable
      onPress={onPress}
      onLongPress={onLongPress}
      feedback="select"
      scale={0.98}
      accessibilityLabel={`${session.title}, ${dayLabel(session.startedAt)} at ${timeOfDay(session.startedAt)}, ${spentTime(session.activeSec)}, ${session.completed ? 'finished' : 'ended early'}`}
    >
      <View className="gap-4 rounded-[22px] bg-surface p-4 shadow-surface">
        <View className="flex-row items-start justify-between gap-3">
          <View>
            <AppText variant="number" className="text-[40px] leading-[44px]" style={{ fontVariant: ['tabular-nums'] }}>
              {clock(session.activeSec)}
            </AppText>
            <AppText variant="caption">Duration</AppText>
          </View>
          <View className="items-end gap-2">
            <AppText variant="headline" style={{ fontVariant: ['tabular-nums'] }}>
              {timeOfDay(session.startedAt)}
            </AppText>
            <StatusChip completed={session.completed} />
          </View>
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
    </Tappable>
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
          <View className="rounded-[22px] bg-surface px-4 shadow-surface">
            {sessions.slice(0, 3).map((s, i) => (
              <View key={s.id} className={cn(i > 0 && 'border-t border-border')}>
                <SessionRow session={s} />
              </View>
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
