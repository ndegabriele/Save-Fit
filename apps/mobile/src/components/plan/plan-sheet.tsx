import { cn } from 'heroui-native';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Check, Minus, Play, Plus, Search, Trash2 } from '@/components/ui/icons';
import { ActionButton } from '@/components/ui/action-button';
import { ChoicePill } from '@/components/ui/choice';
import { Icon } from '@/components/ui/icon';
import { RoundButton } from '@/components/ui/round-button';
import { SearchField } from '@/components/ui/search-field';
import { Sheet } from '@/components/ui/sheet';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { Thumb, workoutThumbnail } from '@/components/workout/thumb';
import { CATEGORY_LABEL } from '@/lib/format';
import { formatTime, snapTime, TIME_STEP, type Plan } from '@/lib/plan';
import { matchesQuery } from '@/lib/search';
import { workoutMinutes } from '@/lib/sequence';
import type { Category, Workout } from '@/lib/types';

/** Workouts this long or shorter count as quick in the picker's filter. */
const QUICK_MIN = 20;

type PickFilter = 'all' | 'favorites' | 'quick' | Category;

function filterLabel(f: PickFilter): string {
  return f === 'all' ? 'All' : f === 'favorites' ? 'Favourites' : f === 'quick' ? `${QUICK_MIN} min or less` : CATEGORY_LABEL[f];
}

export type PlanDraft = { mode: 'new'; date: string; minutes: number } | { mode: 'edit'; plan: Plan };

/**
 * Bottom sheet for planning: an editable time and a pick list of saved workouts.
 * New: pick a workout and add it. Edit: change time or workout, start it now, or take it off the day.
 * The pick list has the Library's search and filter pills (Favourites, short ones, types), since a long
 * library is hard to scroll through here (Nick, 2026-12-07).
 */
export function PlanSheet({
  draft,
  dayLabel,
  workouts,
  onClose,
  onSave,
  onRemove,
  onStart,
}: {
  draft: PlanDraft | null;
  dayLabel: string;
  workouts: Workout[];
  onClose: () => void;
  onSave: (input: { workoutId: string; minutes: number }) => void;
  onRemove: (planId: string) => void;
  onStart: (workoutId: string) => void;
}) {
  const [minutes, setMinutes] = useState(0);
  const [workoutId, setWorkoutId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PickFilter>('all');

  // Reset the fields each time the sheet opens on a new row or plan.
  useEffect(() => {
    if (!draft) return;
    setMinutes(draft.mode === 'new' ? draft.minutes : draft.plan.minutes);
    setWorkoutId(draft.mode === 'edit' ? draft.plan.workoutId : null);
    setQuery('');
    setFilter('all');
  }, [draft]);

  const ready = useMemo(() => workouts.filter((w) => w.status === 'ready'), [workouts]);
  // Pills only for choices that narrow the list: a filter matching every workout (or none) is left out.
  const filters = useMemo(() => {
    const narrows = (n: number) => n > 0 && n < ready.length;
    const categories = [...new Set(ready.map((w) => w.category))];
    return [
      'all',
      ...(narrows(ready.filter((w) => w.favorite).length) ? (['favorites'] as const) : []),
      ...(narrows(ready.filter((w) => workoutMinutes(w) <= QUICK_MIN).length) ? (['quick'] as const) : []),
      ...(categories.length > 1 ? categories : []),
    ] as PickFilter[];
  }, [ready]);
  const activeFilter: PickFilter = filters.includes(filter) ? filter : 'all';
  const shown = useMemo(
    () =>
      ready.filter(
        (w) =>
          (activeFilter === 'all'
            ? true
            : activeFilter === 'favorites'
              ? w.favorite
              : activeFilter === 'quick'
                ? workoutMinutes(w) <= QUICK_MIN
                : w.category === activeFilter) && matchesQuery(w, query, CATEGORY_LABEL),
      ),
    [ready, activeFilter, query],
  );
  const editing = draft?.mode === 'edit';
  const nudge = (d: number) => setMinutes((m) => snapTime(m + d));

  const footer = editing ? (
    <View className="gap-3">
      <View className="flex-row gap-3">
        <ActionButton variant="secondary" size="lg" label="Save changes" className="flex-1" onPress={() => workoutId && onSave({ workoutId, minutes })} />
        <ActionButton size="lg" icon={Play} label="Start now" className="flex-1" onPress={() => workoutId && onStart(workoutId)} />
      </View>
      <Tappable onPress={() => draft?.mode === 'edit' && onRemove(draft.plan.id)} accessibilityLabel="Remove from this day">
        <View className="h-12 flex-row items-center justify-center gap-2">
          <Icon icon={Trash2} size={20} color="danger" />
          <AppText variant="label" className="text-danger">
            Remove from {dayLabel}
          </AppText>
        </View>
      </Tappable>
    </View>
  ) : (
    <ActionButton size="lg" label={workoutId ? `Place on ${dayLabel} at ${formatTime(minutes)}` : 'Pick a workout'} isDisabled={!workoutId} onPress={() => workoutId && onSave({ workoutId, minutes })} />
  );

  return (
    <Sheet isOpen={Boolean(draft)} onClose={onClose} title={editing ? 'Planned workout' : `Plan for ${dayLabel}`} footer={footer}>
      <View className="gap-6">
        {/* Time: big and editable in 15-minute steps. */}
        <View className="flex-row items-center justify-between rounded-3xl bg-surface-secondary p-3">
          <RoundButton icon={Minus} label={`${TIME_STEP} minutes earlier`} tone="surface" size={48} feedback="select" onPress={() => nudge(-TIME_STEP)} />
          <View className="items-center">
            <AppText variant="number" className="text-[40px] leading-[48px]" style={{ fontVariant: ['tabular-nums'] }}>
              {formatTime(minutes)}
            </AppText>
            <AppText variant="caption">Start time</AppText>
          </View>
          <RoundButton icon={Plus} label={`${TIME_STEP} minutes later`} tone="surface" size={48} feedback="select" onPress={() => nudge(TIME_STEP)} />
        </View>

        {/* Workouts to choose from */}
        <View className="gap-2">
          <AppText variant="overline">{editing ? 'Workout' : 'Pick a workout'}</AppText>
          {ready.length > 4 || query ? <SearchField value={query} onChange={setQuery} tone="inset" /> : null}
          {filters.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-2" className="-mx-5 py-1" contentContainerStyle={{ paddingHorizontal: 20 }}>
              {filters.map((f) => (
                <ChoicePill key={f} label={filterLabel(f)} accessibilityLabel={`Show ${filterLabel(f).toLowerCase()}`} selected={activeFilter === f} onPress={() => setFilter(f)} />
              ))}
            </ScrollView>
          ) : null}
          {shown.length ? (
            shown.map((w) => {
              const on = w.id === workoutId;
              return (
                <Tappable key={w.id} onPress={() => setWorkoutId(w.id)} feedback="select" accessibilityLabel={w.title} accessibilityState={{ selected: on }}>
                  <View className={cn('flex-row items-center gap-3 rounded-3xl border-2 p-2 pr-4', on ? 'border-accent bg-accent/10' : 'border-transparent bg-surface-secondary')}>
                    <Thumb uri={workoutThumbnail(w)} category={w.category} size={48} tinted />
                    <View className="flex-1">
                      <AppText variant="headline" numberOfLines={1}>
                        {w.title}
                      </AppText>
                      <AppText variant="caption" numberOfLines={1}>
                        {workoutMinutes(w)} min · {CATEGORY_LABEL[w.category]}
                      </AppText>
                    </View>
                    <View className={cn('size-6 items-center justify-center rounded-full', on ? 'bg-accent' : 'border-2 border-border')}>
                      {on ? <Icon icon={Check} size={16} color="accent-foreground" /> : null}
                    </View>
                  </View>
                </Tappable>
              );
            })
          ) : ready.length ? (
            <View className="items-center gap-3 py-6">
              <Icon icon={Search} size={28} color="muted" />
              <AppText variant="body" className="text-center text-muted">
                {query.trim() ? `No workouts match “${query.trim()}”.` : 'No workouts here.'}
              </AppText>
              <ActionButton
                variant="secondary"
                label="Show all workouts"
                onPress={() => {
                  setQuery('');
                  setFilter('all');
                }}
              />
            </View>
          ) : (
            <AppText variant="body" className="text-muted">
              Save a workout first, then you can plan it here.
            </AppText>
          )}
        </View>
      </View>
    </Sheet>
  );
}
