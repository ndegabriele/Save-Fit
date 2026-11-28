import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, cn, Dialog } from 'heroui-native';
import { useMemo, useState } from 'react';
import { SectionList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '@/components/ui/empty-state';
import { ChevronLeft, History } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { Figure, SessionRow } from '@/components/workout/history';
import { dayLabel, spentTime, timeOfDay } from '@/lib/format';
import { useStore } from '@/lib/store';
import type { Session } from '@/lib/types';

/**
 * Every logged session, newest first, grouped by day: what was done, when it started and how long it took.
 * With ?workoutId= it shows one workout's sessions (from "See all" on its page).
 * Long-press a session to delete it.
 */
export default function HistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { workoutId } = useLocalSearchParams<{ workoutId?: string }>();
  const all = useStore((s) => s.sessions);
  const workouts = useStore((s) => s.workouts);
  const [toDelete, setToDelete] = useState<Session | null>(null);

  const sessions = useMemo(() => (workoutId ? all.filter((s) => s.workoutId === workoutId) : all), [all, workoutId]);
  const sections = useMemo(() => {
    const out: { title: string; data: Session[] }[] = [];
    for (const s of sessions) {
      const title = dayLabel(s.startedAt);
      const last = out[out.length - 1];
      if (last?.title === title) last.data.push(s);
      else out.push({ title, data: [s] });
    }
    return out;
  }, [sessions]);

  // This week starts on Monday.
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime();
  const week = sessions.filter((s) => s.startedAt >= monday);
  const total = (list: Session[]) => list.reduce((n, s) => n + s.activeSec, 0);
  const heading = workoutId ? (workouts.find((w) => w.id === workoutId)?.title ?? sessions[0]?.title ?? 'History') : 'History';

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center px-5 pb-2 pt-3">
        <RoundButton icon={ChevronLeft} label="Back" onPress={() => router.back()} />
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(s) => s.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={
          <View className="gap-4 pb-2 pt-2">
            <AppText variant={workoutId ? 'display' : 'hero'} numberOfLines={3}>
              {heading}
            </AppText>
            {sessions.length ? (
              <View className="gap-3">
                <View className="flex-row gap-3">
                  <Figure value={String(week.length)} label={week.length === 1 ? 'Session this week' : 'Sessions this week'} />
                  <Figure value={spentTime(total(week))} label="Time this week" />
                </View>
                <View className="flex-row gap-3">
                  <Figure value={String(sessions.length)} label="All sessions" />
                  <Figure value={spentTime(total(sessions))} label="All time" />
                </View>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <EmptyState icon={History} title="Nothing logged yet" body="Every workout you play shows up here, with the day, the time you started and how long it took." />
        }
        renderSectionHeader={({ section }) => (
          <AppText variant="overline" className="pb-2 pt-6">
            {section.title}
          </AppText>
        )}
        renderItem={({ item, index, section }) => {
          const exists = workouts.some((w) => w.id === item.workoutId);
          return (
            <View
              className={cn(
                'bg-surface px-4',
                index === 0 && 'rounded-t-3xl',
                index === section.data.length - 1 && 'rounded-b-3xl',
                index > 0 && 'border-t border-border',
              )}
            >
              <SessionRow
                session={item}
                showTitle={!workoutId}
                onPress={exists ? () => router.push({ pathname: '/workout/[id]', params: { id: item.workoutId } }) : undefined}
                onLongPress={() => setToDelete(item)}
              />
            </View>
          );
        }}
      />

      <Dialog isOpen={Boolean(toDelete)} onOpenChange={(open) => !open && setToDelete(null)}>
        <Dialog.Portal>
          <Dialog.Overlay />
          <Dialog.Content>
            <Dialog.Title>Delete this session?</Dialog.Title>
            <Dialog.Description>
              {toDelete ? `${toDelete.title}, ${dayLabel(toDelete.startedAt)} at ${timeOfDay(toDelete.startedAt)}. It comes off your history and the workout’s times.` : ''}
            </Dialog.Description>
            <View className="mt-5 gap-3">
              <Button
                size="lg"
                variant="danger"
                onPress={() => {
                  if (toDelete) useStore.getState().removeSession(toDelete.id);
                  setToDelete(null);
                }}
              >
                Delete
              </Button>
              <Button size="lg" variant="secondary" onPress={() => setToDelete(null)}>
                Keep it
              </Button>
            </View>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog>
    </View>
  );
}
