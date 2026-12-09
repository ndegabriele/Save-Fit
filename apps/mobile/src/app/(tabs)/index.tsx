import { useIsFocused, useRouter } from 'expo-router';
import { cn } from 'heroui-native';
import { Check, History, Layers, Link2, Plus, Search, X } from '@/components/ui/icons';
import { ActionButton } from '@/components/ui/action-button';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeOutDown, SlideInDown } from 'react-native-reanimated';
import { haptic } from '@/lib/feedback';
import { ActionRow } from '@/components/ui/action-row';
import { Sheet } from '@/components/ui/sheet';
import { DayStrip, type HomeView } from '@/components/plan/day-strip';
import { DayTimeline } from '@/components/plan/day-timeline';
import { PlanSheet, type PlanDraft } from '@/components/plan/plan-sheet';
import { dateKey, dayChip, dayTitle, formatTime, plansOn, upcomingDays, type Plan } from '@/lib/plan';
import { workoutMinutes } from '@/lib/sequence';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, View } from 'react-native';
import { EmptyState } from '@/components/ui/empty-state';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { AppText } from '@/components/ui/text';
import { WorkoutCard } from '@/components/workout/workout-card';
import { WorkoutRow } from '@/components/workout/workout-row';
import { LibraryHeader, type LibraryFilter } from '@/components/home/library-header';
import { homeTab } from '@/lib/home-tab';
import { matchesQuery } from '@/lib/search';
import { CATEGORY_LABEL } from '@/lib/format';
import { retryImport } from '@/lib/import-runner';
import { enterItem } from '@/lib/motion';
import { useStore } from '@/lib/store';
import { useHomeColumns, useLayout } from '@/lib/layout';
import { Column } from '@/components/ui/column';
import type { Category, Workout } from '@/lib/types';

type Filter = LibraryFilter;

/** Matches the gap on the list's content container (gap-4 cards, gap-3 rows). */
const CARD_GAP = 16;
const ROW_GAP = 12;

export default function Library() {
  const router = useRouter();
  const workouts = useStore((s) => s.workouts);
  const [filter, setFilter] = useState<Filter>('all');
  // Home shows the workouts list or one day's plan.
  const [view, setView] = useState<HomeView>('workouts');
  // Tapping Home while a calendar day is open goes back to the workouts.
  useEffect(() => homeTab.onTap(() => setView('workouts')), []);
  // First launch: the intro slides, once (Settings → Play intro shows them again).
  useEffect(() => {
    if (useStore.getState().introSeen) return;
    const t = setTimeout(() => router.push('/intro'), 250);
    return () => clearTimeout(t);
  }, [router]);
  const [query, setQuery] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const layout = useStore((s) => s.settings.homeLayout);
  const setSettings = useStore((s) => s.setSettings);
  const listGap = layout === 'list' ? ROW_GAP : CARD_GAP;
  const gapRef = useRef(listGap);
  gapRef.current = listGap;
  // Workouts side by side: 1 on a phone; on a tablet 2 upright and 3 sideways (list rows: 2).
  const cols = useHomeColumns(layout);
  const colsRef = useRef(cols);
  colsRef.current = cols;
  const { width: screenW } = useLayout();
  // A grid item's width: the list's width less its 20 pt sides and the gaps between columns.
  const itemW = cols > 1 ? Math.floor((screenW - 40 - listGap * (cols - 1)) / cols) : 0;
  // Phones keep the app suspended for days: move "today" on when the app comes back after midnight.
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setToday((t) => (dateKey(t) === dateKey(new Date()) ? t : new Date()));
    });
    return () => sub.remove();
  }, []);
  const days = useMemo(() => upcomingDays(today, 14), [today]);
  const plans = useStore((s) => s.plans);
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  // A workout placed on the timeline but not saved yet: a new plan, or a planned one being moved (planId).
  // It can be dragged, or moved by picking another day and tapping a time; Save stores it (Nick, 2026-12-09).
  const [spot, setSpot] = useState<Spot | null>(null);
  useEffect(() => {
    if (view === 'workouts') setSpot(null);
  }, [view]);
  const plannedDays = useMemo(() => new Set([...plans.map((p) => p.date), ...(spot ? [spot.date] : [])]), [plans, spot]);
  const insets = useSafeAreaInsets();
  // Sentence case inside the sheet's copy: "Plan for tomorrow", "Add to Monday at 07:00".
  const sheetTitle = draft ? dayTitle(draft.mode === 'new' ? draft.date : draft.plan.date, today).title : '';
  const sheetDay = sheetTitle === 'Today' || sheetTitle === 'Tomorrow' ? sheetTitle.toLowerCase() : sheetTitle;
  const focused = useIsFocused();
  // Background videos only play on tiles that are at least half on screen.
  // Measured by hand (scroll offset + item heights): FlatList viewability is unreliable on web,
  // and an item's own onLayout y is relative to its cell, so positions are summed in list order.
  const heights = useRef(new Map<string, number>());
  // Rows stagger in once, on first open. Rows that mount later while scrolling (or after a filter) just appear:
  // an entrance on every virtualized row would replay on scroll.
  const [introDone, setIntroDone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setIntroDone(true), 600);
    return () => clearTimeout(t);
  }, []);
  const headerH = useRef(0);
  // Height of the floating glass header; content starts below it and scrolls under it.
  const [stripH, setStripH] = useState(0);
  const stripRef = useRef(0);
  stripRef.current = stripH;
  const order = useRef<string[]>([]);
  const viewport = useRef({ y: 0, h: 0 });
  const [onScreen, setOnScreen] = useState<Set<string>>(new Set());
  const recompute = useCallback(() => {
    const { y, h } = viewport.current;
    const next = new Set<string>();
    const gap = gapRef.current;
    let top = stripRef.current + headerH.current + gap;
    const perRow = colsRef.current;
    if (perRow > 1) {
      // Tablet grid: a row is as tall as its tallest tile, and every tile in it is on screen together.
      for (let i = 0; i < order.current.length; i += perRow) {
        const row = order.current.slice(i, i + perRow);
        const ih = Math.max(0, ...row.map((id) => heights.current.get(id) ?? 0));
        const overlap = Math.min(y + h, top + ih) - Math.max(y, top);
        if (ih > 0 && overlap >= ih * 0.5) row.forEach((id) => next.add(id));
        top += ih + gap;
      }
    } else {
    for (const id of order.current) {
      const ih = heights.current.get(id) ?? 0;
      const overlap = Math.min(y + h, top + ih) - Math.max(y, top);
      if (ih > 0 && overlap >= ih * 0.5) next.add(id);
      top += ih + gap;
    }
    }
    setOnScreen((prev) => (prev.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next));
  }, []);

  const categories = useMemo(() => {
    const seen = new Set<Category>();
    workouts.forEach((w) => w.status === 'ready' && seen.add(w.category));
    return [...seen];
  }, [workouts]);

  // A filter whose last workout was deleted (or whose pills are hidden) falls back to All,
  // otherwise the list would sit empty with no way to clear it.
  const favoriteCount = workouts.filter((w) => w.status === 'ready' && w.favorite).length;
  const activeFilter: Filter =
    filter === 'favorites' ? (favoriteCount ? 'favorites' : 'all') : filter !== 'all' && categories.length > 1 && categories.includes(filter) ? filter : 'all';
  const visible = useMemo(
    () =>
      workouts.filter(
        (w) =>
          (activeFilter === 'all' ? true : activeFilter === 'favorites' ? w.status === 'ready' && w.favorite : w.category === activeFilter || w.status !== 'ready') &&
          // Imports still running stay in view while searching only if they match too.
          matchesQuery(w, query, CATEGORY_LABEL),
      ),
    [workouts, activeFilter, query],
  );
  // Favourites comes right after All, once something has been hearted.
  const filters: Filter[] = ['all', ...(favoriteCount ? (['favorites'] as const) : []), ...(categories.length > 1 ? categories : [])];
  order.current = visible.map((w) => w.id);
  useEffect(recompute, [visible, recompute, cols]);
  const readyCount = workouts.filter((w) => w.status === 'ready').length;

  // The same handlers for every card, so a card only re-renders when its own workout changes.
  const openWorkout = useCallback(
    (id: string) => {
      const w = useStore.getState().workouts.find((x) => x.id === id);
      router.push({ pathname: w?.needsReview ? '/workout/[id]/review' : '/workout/[id]', params: { id } });
    },
    [router],
  );
  const playWorkout = useCallback((id: string) => router.push({ pathname: '/workout/[id]/play', params: { id } }), [router]);
  const retry = useCallback((id: string) => void retryImport(id), []);
  const removeWorkout = useCallback((id: string) => useStore.getState().remove(id), []);

  return (
    // The header panel covers the status bar itself, so the screen adds no top inset.
    <Screen top={false} wide>
      {/* Header: the Workouts tab, then the coming days inline, on an edge-to-edge panel. */}
      <DayStrip days={days} today={today} value={view} onChange={setView} planned={plannedDays} onHeight={setStripH} />

      {view !== 'workouts' ? (
        <View className="flex-1" style={{ paddingTop: stripH }}>
        <Column>
        <DayView
          key={view}
          dayKey={view}
          today={today}
          plans={plansOn(plans, view)}
          workouts={workouts}
          spot={spot}
          onAddAt={(minutes) => {
            // While a workout is placed, tapping a time moves it there (any day).
            if (spot) {
              haptic.select();
              setSpot({ ...spot, date: view, minutes });
            } else setDraft({ mode: 'new', date: view, minutes });
          }}
          onOpenPlan={(plan) => setDraft({ mode: 'edit', plan })}
          onSpotMove={(minutes) => spot && setSpot({ ...spot, minutes })}
          onPlanMove={(plan, minutes) => setSpot({ workoutId: plan.workoutId, date: plan.date, minutes, planId: plan.id })}
        />
        </Column>
        </View>
      ) : (
      <FlatList
        // A FlatList can't change its column count in place: a new count is a new list.
        key={cols > 1 ? `grid-${cols}` : undefined}
        // Phone: neither prop is passed at all (a single-column FlatList rejects columnWrapperStyle, even undefined).
        {...(cols > 1 ? { numColumns: cols, columnWrapperStyle: { gap: listGap } } : null)}
        data={visible}
        keyExtractor={(w) => w.id}
        onLayout={(e) => {
          viewport.current.h = e.nativeEvent.layout.height;
          recompute();
        }}
        onScroll={(e) => {
          viewport.current.y = e.nativeEvent.contentOffset.y;
          recompute();
        }}
        scrollEventThrottle={100}
        contentContainerClassName={cn(layout === 'list' ? 'gap-3' : 'gap-4', 'px-5 pb-36')}
        contentContainerStyle={{ paddingTop: stripH }}
        scrollIndicatorInsets={{ top: stripH }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={
          <LibraryHeader
            readyCount={readyCount}
            query={query}
            onQuery={setQuery}
            layout={layout}
            onToggleLayout={() => setSettings({ homeLayout: layout === 'list' ? 'cards' : 'list' })}
            onMore={() => setMoreOpen(true)}
            filters={filters}
            activeFilter={activeFilter}
            onFilter={setFilter}
            onLayout={(e) => {
              headerH.current = e.nativeEvent.layout.height;
              recompute();
            }}
          />
        }
        renderItem={({ item, index }) => {
          const Item = layout === 'list' ? WorkoutRow : WorkoutCard;
          return (
          <Animated.View
            style={cols > 1 ? { width: itemW } : undefined}
            entering={introDone || index > 5 ? undefined : enterItem(index)}
            onLayout={(e) => {
              heights.current.set(item.id, e.nativeEvent.layout.height);
              recompute();
            }}
          >
            <Item workout={item} active={focused && onScreen.has(item.id)} fill={cols > 1 ? true : undefined} onPress={openWorkout} onPlay={playWorkout} onRetry={retry} onRemove={removeWorkout} />
          </Animated.View>
          );
        }}
        ListEmptyComponent={
          query.trim() ? (
            <EmptyState icon={Search} title="No workouts match" body={`Nothing has “${query.trim()}” in its title, coach, type or exercises.`} />
          ) : (
          <EmptyState
            icon={Link2}
            title="Save your first workout"
            body="Share a reel or TikTok to Save Fit, or paste its link. We’ll turn it into a step-by-step workout with timers."
          />
          )
        }
      />
      )}

      <Sheet isOpen={moreOpen} onClose={() => setMoreOpen(false)} title="Library" heightRatio={0.32}>
        <View className="gap-2">
          <ActionRow
            icon={History}
            label="History"
            onPress={() => {
              setMoreOpen(false);
              router.push('/history');
            }}
          />
          <ActionRow
            icon={Layers}
            label={readyCount < 2 ? 'Merge workouts (save two first)' : 'Merge workouts'}
            disabled={readyCount < 2}
            onPress={() => {
              setMoreOpen(false);
              router.push('/merge');
            }}
          />
        </View>
      </Sheet>

      {spot && view !== 'workouts' ? (
        <SpotBar
          spot={spot}
          today={today}
          // Just above the floating nav bar (56 pt buttons on the same bottom padding).
          bottom={Math.max(insets.bottom, 12) + 4 + 56 + 12}
          onCancel={() => setSpot(null)}
          onSave={() => {
            haptic.success();
            if (spot.planId) useStore.getState().updatePlan(spot.planId, { date: spot.date, minutes: spot.minutes });
            else useStore.getState().addPlan({ workoutId: spot.workoutId, date: spot.date, minutes: spot.minutes });
            setSpot(null);
          }}
        />
      ) : null}

      <PlanSheet
        draft={draft}
        dayLabel={sheetDay}
        workouts={workouts}
        onClose={() => setDraft(null)}
        onSave={({ workoutId, minutes }) => {
          if (!draft) return;
          // A new plan is placed on the timeline first, to drag or move before saving.
          if (draft.mode === 'new') setSpot({ workoutId, minutes, date: draft.date });
          else useStore.getState().updatePlan(draft.plan.id, { workoutId, minutes });
          setDraft(null);
        }}
        onRemove={(id) => {
          useStore.getState().removePlan(id);
          setDraft(null);
        }}
        onStart={(workoutId) => {
          setDraft(null);
          router.push({ pathname: '/workout/[id]/play', params: { id: workoutId } });
        }}
      />
    </Screen>
  );
}

/** One day: its name, then the timeline. */
function DayView({
  dayKey,
  today,
  plans,
  workouts,
  spot,
  onAddAt,
  onOpenPlan,
  onSpotMove,
  onPlanMove,
}: {
  dayKey: string;
  today: Date;
  plans: Plan[];
  workouts: Workout[];
  spot: Spot | null;
  onAddAt: (minutes: number) => void;
  onOpenPlan: (plan: Plan) => void;
  onSpotMove: (minutes: number) => void;
  onPlanMove: (plan: Plan, minutes: number) => void;
}) {
  const { title, date } = dayTitle(dayKey, today);
  const spotWorkout = spot ? workouts.find((w) => w.id === spot.workoutId) : undefined;
  const isToday = dayKey === dateKey(today);
  const total = plans.reduce((sum, p) => {
    const w = workouts.find((x) => x.id === p.workoutId);
    return sum + (w ? workoutMinutes(w) : 0);
  }, 0);
  // The + button plans at the next whole hour today, or 7 am on other days.
  const now = new Date();
  const next = isToday ? Math.min(22 * 60, (now.getHours() + 1) * 60) : 7 * 60;
  return (
    <View className="flex-1">
      <View className="flex-row items-end justify-between px-5 pb-4 pt-3">
        <View>
          <AppText variant="hero">{title}</AppText>
          <AppText variant="caption" className="mt-1">
            {date} · {plans.length ? `${plans.length === 1 ? '1 workout' : `${plans.length} workouts`}, ${total} min` : 'Tap a time to plan a workout'}
          </AppText>
        </View>
        {/* Ink, not lime: lime on the light category colours had too little contrast (Nick, 2026-12-09). */}
        <RoundButton icon={Plus} label="Plan a workout" tone="inverse" size={52} onPress={() => onAddAt(next)} />
      </View>
      <DayTimeline
        // A plan being moved is drawn as the placed card instead.
        plans={plans.filter((p) => p.id !== spot?.planId)}
        workouts={workouts}
        isToday={isToday}
        onAddAt={onAddAt}
        onOpenPlan={onOpenPlan}
        draft={spotWorkout && spot?.date === dayKey ? { workout: spotWorkout, minutes: spot.minutes } : null}
        onDraftMove={onSpotMove}
        onPlanMove={onPlanMove}
        bottomInset={spot ? 224 : 144}
      />
    </View>
  );
}

type Spot = { workoutId: string; date: string; minutes: number; planId?: string };

/** Slides up while a workout is placed: cancel, or save it at the day and time it shows ("Save on Thu 10 · 10:00"). */
function SpotBar({ spot, today, bottom, onCancel, onSave }: { spot: Spot; today: Date; bottom: number; onCancel: () => void; onSave: () => void }) {
  const chip = dayChip(spot.date, today);
  return (
    <Animated.View entering={SlideInDown.duration(280)} exiting={FadeOutDown.duration(160)} className="absolute inset-x-0 flex-row items-center gap-3 px-5" style={{ bottom }}>
      <RoundButton icon={X} label={spot.planId ? 'Cancel the move' : 'Cancel'} tone="inverse" size={56} feedback="select" onPress={onCancel} />
      <ActionButton icon={Check} label={`${spot.planId ? 'Move to' : 'Save on'} ${chip.top} ${chip.day} · ${formatTime(spot.minutes)}`} className="flex-1" onPress={onSave} />
    </Animated.View>
  );
}
