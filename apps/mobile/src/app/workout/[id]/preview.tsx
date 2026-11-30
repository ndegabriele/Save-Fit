import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { VideoThumbnail } from 'expo-video';
import { Button, cn } from 'heroui-native';
import { useMemo, useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CreatorAvatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { Dumbbell, Layers, Pause, Play, Timer, X, Zap, type AppIcon } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { Pill } from '@/components/workout/category-pill';
import { useClipPosters } from '@/components/workout/clip-posters';
import { CAT_ICON } from '@/components/workout/thumb';
import { VideoClip } from '@/components/workout/video-clip';
import { CATEGORY_LABEL, DIFFICULTY_LABEL, plural, shortDuration, workLabel } from '@/lib/format';
import { grid } from '@/lib/grid';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { useWorkout } from '@/lib/store';
import { CATEGORY_BG, CATEGORY_INK, toHex, useColor } from '@/lib/theme';
import type { Block, Category, Creator, Exercise, Workout } from '@/lib/types';

const GAP = 12;
/** Extra room before a new coach's part, so a merged workout reads as separate pieces. */
const GROUP_GAP = 40;
const SIDE = 20;

/** One coach's run of blocks: a merged workout has one per source workout, a plain one has one. */
interface Group {
  key: string;
  creator: Creator | null;
  title: string | null;
  video: string | null;
  category: Category;
  items: { key: string; ex: Exercise; block: Block; n: number }[];
  rounds: number;
}

function groupsOf(workout: Workout): Group[] {
  const groups: Group[] = [];
  let n = 0;
  for (const block of workout.blocks) {
    if (!block.exercises.length) continue;
    const source = block.source ?? workout.source ?? null;
    const creator = source?.creator ?? (workout.mergedFrom ? null : (workout.creators[0] ?? null));
    const id = source?.workoutId ?? source?.url ?? creator?.name ?? 'one';
    let g = groups[groups.length - 1];
    if (!g || g.key !== id) {
      g = {
        key: id,
        creator,
        title: workout.mergedFrom ? (source?.workoutTitle ?? null) : null,
        video: source?.videoUrl ?? null,
        category: workout.category,
        items: [],
        rounds: 1,
      };
      groups.push(g);
    }
    g.rounds = Math.max(g.rounds, block.rounds);
    for (const ex of block.exercises) g.items.push({ key: `${block.id}:${ex.id}`, ex, block, n: ++n });
  }
  return groups;
}

/**
 * What's coming, before the clock starts: every move in a carousel the user can flick through
 * and play, grouped by coach. Start replaces this screen with the player.
 */
export default function WorkoutPreview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const workout = useWorkout(id);
  const bg = toHex(useColor('background'));
  const [playing, setPlaying] = useState<string | null>(null);
  const groups = useMemo(() => (workout ? groupsOf(workout) : []), [workout]);

  // Cards are 3:4 and show a bit of the next one, so it's clear the row scrolls.
  const cardW = grid(Math.min(width * 0.52, 260));
  const cardH = grid((cardW * 4) / 3);
  const coachW = grid(Math.max(148, cardW * 0.72));

  // Left edge of every card, so the row can snap to them and stop a clip that scrolls away.
  const layout = useMemo(() => {
    const offsets: number[] = [];
    const spans = new Map<string, [number, number]>();
    let x = 0;
    groups.forEach((g, gi) => {
      if (gi > 0) x += GROUP_GAP - GAP;
      offsets.push(x);
      x += coachW + GAP;
      for (const it of g.items) {
        offsets.push(x);
        spans.set(it.key, [x, x + cardW]);
        x += cardW + GAP;
      }
    });
    return { offsets, spans };
  }, [groups, cardW, coachW]);

  const viewW = width - SIDE;
  const scrollX = useRef(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollX.current = e.nativeEvent.contentOffset.x;
    if (!playing) return;
    const span = layout.spans.get(playing);
    // Stop once less than half the card is still on screen.
    if (span && (span[1] - cardW / 2 < scrollX.current || span[0] + cardW / 2 > scrollX.current + viewW)) setPlaying(null);
  };

  if (!workout) return <View className="flex-1 bg-background" />;

  const minutes = workoutMinutes(workout);
  const moves = exerciseCount(workout);
  const rounds = Math.max(...workout.blocks.map((b) => b.rounds), 1);

  return (
    <View className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
        <View className="px-5">
          <RoundButton icon={X} label="Close" onPress={() => router.back()} />
          <View className="mt-6 gap-3">
            <View className="flex-row gap-2">
              <Pill label={CATEGORY_LABEL[workout.category]} />
              <Pill label={DIFFICULTY_LABEL[workout.difficulty]} />
            </View>
            <AppText variant="hero">{workout.title}</AppText>
            {workout.summary ? (
              <AppText variant="body" className="text-foreground/80" numberOfLines={4}>
                {workout.summary}
              </AppText>
            ) : null}
          </View>
        </View>

        <ScrollView
          horizontal
          className="mt-7"
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToOffsets={layout.offsets}
          snapToAlignment="start"
          onScroll={onScroll}
          scrollEventThrottle={64}
          contentContainerStyle={{ paddingHorizontal: SIDE }}
        >
          {groups.map((g, gi) => (
            <GroupRow
              key={g.key + gi}
              group={g}
              index={gi}
              total={groups.length}
              cardW={cardW}
              cardH={cardH}
              coachW={coachW}
              playing={playing}
              onToggle={(key) => setPlaying((p) => (p === key ? null : key))}
            />
          ))}
        </ScrollView>

        <View className="mt-8 gap-4 px-5">
          <Fact icon={Timer} label={`About ${minutes} min`} />
          <Fact icon={Layers} label={`${plural(moves, 'exercise')}${rounds > 1 ? ` · ${plural(rounds, 'round')}` : ''}`} />
          <Fact icon={Dumbbell} label={workout.equipment.length ? workout.equipment.join(', ') : 'No equipment'} />
          <Fact icon={Zap} label={DIFFICULTY_LABEL[workout.difficulty]} />
        </View>
      </ScrollView>

      <View className="absolute inset-x-0 bottom-0 px-5 pt-8" style={{ paddingBottom: Math.max(insets.bottom, 12) + 4 }}>
        <LinearGradient
          pointerEvents="none"
          colors={[`${bg}00`, bg, bg]}
          locations={[0, 0.45, 1]}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        />
        <Button size="lg" className="h-16 rounded-full" onPress={() => router.replace({ pathname: '/workout/[id]/play', params: { id: workout.id } })}>
          <Icon icon={Play} size={24} color="accent-foreground" />
          <Button.Label className="text-[18px] leading-[24px]">Start</Button.Label>
        </Button>
      </View>
    </View>
  );
}

function GroupRow({
  group,
  index,
  total,
  cardW,
  cardH,
  coachW,
  playing,
  onToggle,
}: {
  group: Group;
  index: number;
  total: number;
  cardW: number;
  cardH: number;
  coachW: number;
  playing: string | null;
  onToggle: (key: string) => void;
}) {
  const posters = useClipPosters(
    group.video,
    group.items.map((it) => it.ex.clip),
  );
  return (
    <View className="flex-row" style={{ gap: GAP, marginLeft: index > 0 ? GROUP_GAP : 0 }}>
      {index > 0 ? (
        // The break between two coaches' parts.
        <View className="absolute w-[2px] rounded-full bg-separator" style={{ left: -GROUP_GAP / 2 - 1, top: 24, height: cardH - 48 }} />
      ) : null}
      <CoachCard group={group} part={total > 1 ? index + 1 : null} total={total} width={coachW} height={cardH} />
      {group.items.map((it, i) => (
        <MoveCard
          key={it.key}
          n={it.n}
          ex={it.ex}
          category={group.category}
          video={group.video && it.ex.clip ? group.video : null}
          poster={posters[i] ?? null}
          playing={playing === it.key}
          onToggle={() => onToggle(it.key)}
          width={cardW}
          height={cardH}
        />
      ))}
    </View>
  );
}

/** Opens each coach's part: who it's from, and for a merged workout which of their workouts. */
function CoachCard({ group, part, total, width, height }: { group: Group; part: number | null; total: number; width: number; height: number }) {
  const c = group.creator;
  const name = c?.name || c?.handle?.replace(/^@/, '') || 'Your workout';
  const handle = c?.handle && c.handle.replace(/^@/, '') !== c.name ? (c.handle.startsWith('@') ? c.handle : `@${c.handle}`) : null;
  return (
    <View className="justify-between rounded-[28px] bg-surface p-4 shadow-surface" style={{ width, height }} accessible accessibilityLabel={`${part ? `Part ${part} of ${total}, ` : ''}from ${name}`}>
      <View className="gap-3">
        {c ? <CreatorAvatar creator={c} size={48} className="border-0" /> : null}
        <View>
          <AppText variant="headline" numberOfLines={2}>
            {name}
          </AppText>
          {handle ? (
            <AppText variant="caption" numberOfLines={1}>
              {handle}
            </AppText>
          ) : null}
        </View>
      </View>
      <View className="gap-1">
        {part ? <AppText variant="overline">Part {part} of {total}</AppText> : <AppText variant="overline">Coach</AppText>}
        {group.title ? (
          <AppText variant="label" numberOfLines={3}>
            {group.title}
          </AppText>
        ) : null}
        <AppText variant="caption">
          {plural(group.items.length, 'move')}
          {group.rounds > 1 ? ` · ${plural(group.rounds, 'round')}` : ''}
        </AppText>
      </View>
    </View>
  );
}

function MoveCard({
  n,
  ex,
  category,
  video,
  poster,
  playing,
  onToggle,
  width,
  height,
}: {
  n: number;
  ex: Exercise;
  category: Category;
  video: string | null;
  poster: VideoThumbnail | null;
  playing: boolean;
  onToggle: () => void;
  width: number;
  height: number;
}) {
  const work = `${ex.sets > 1 ? `${ex.sets} × ` : ''}${workLabel(ex)}${ex.perSide ? ' each side' : ''}`;
  const media = video ? (
    <Tappable onPress={onToggle} scale={0.98} accessibilityLabel={`${playing ? 'Pause' : 'Play'} ${ex.name}`}>
      <View className="overflow-hidden rounded-[28px] bg-surface-secondary" style={{ width, height }}>
        {playing ? (
          <Animated.View entering={FadeIn.duration(DURATION.fast).easing(EASE_OUT).reduceMotion(ReduceMotion.System)} style={{ width, height }}>
            <VideoClip uri={video} clip={ex.clip} paused={false} width={width} height={height} className="rounded-[28px]" />
          </Animated.View>
        ) : poster ? (
          <Image source={poster} style={{ width, height }} contentFit="cover" transition={160} />
        ) : (
          <View className={cn('flex-1 items-center justify-center', CATEGORY_BG[category])}>
            <Icon icon={CAT_ICON[category]} size={grid(width * 0.28)} color={`cat-${category}-ink`} />
          </View>
        )}
        <NumberBadge n={n} onMedia />
        <View className="absolute bottom-4 left-4 size-14 items-center justify-center rounded-full bg-black/50">
          <Icon icon={playing ? Pause : Play} size={24} color="#FFFFFF" />
        </View>
      </View>
    </Tappable>
  ) : (
    // No clip: a calm tile in the workout's colour that still says what to do.
    <View className={cn('overflow-hidden rounded-[28px] p-4', CATEGORY_BG[category])} style={{ width, height }} accessible accessibilityLabel={`${ex.name}, no video`}>
      <NumberBadge n={n} />
      <View className="flex-1 items-center justify-center gap-3">
        <Icon icon={CAT_ICON[category]} size={grid(width * 0.2)} color={`cat-${category}-ink`} />
        <AppText variant="number" className={cn('text-center text-[32px] leading-[36px]', CATEGORY_INK[category])}>
          {ex.mode === 'reps' ? `${ex.reps}` : workLabel(ex)}
        </AppText>
        {ex.mode === 'reps' ? <AppText variant="label" className={cn('-mt-2', CATEGORY_INK[category])}>reps</AppText> : null}
      </View>
      {ex.cues[0] || ex.steps[0] ? (
        <AppText variant="label" numberOfLines={3} className={CATEGORY_INK[category]}>
          {ex.cues[0] ?? ex.steps[0]}
        </AppText>
      ) : (
        <AppText variant="caption" className={cn('opacity-80', CATEGORY_INK[category])}>
          No clip for this move
        </AppText>
      )}
    </View>
  );

  return (
    <View style={{ width }} className="gap-3">
      {media}
      <View className="gap-1 px-1">
        <AppText variant="headline" numberOfLines={2}>
          {ex.name}
        </AppText>
        <AppText variant="caption" className="text-[14px] leading-[20px]">
          {work}
          {ex.restSec ? ` · ${shortDuration(ex.restSec)} rest` : ''}
        </AppText>
      </View>
    </View>
  );
}

function NumberBadge({ n, onMedia }: { n: number; onMedia?: boolean }) {
  return (
    <View className={cn('absolute left-3 top-3 size-8 items-center justify-center rounded-full', onMedia ? 'bg-black/50' : 'bg-background/70')}>
      <AppText variant="label" className={onMedia ? 'text-white' : 'text-foreground'}>
        {n}
      </AppText>
    </View>
  );
}

function Fact({ icon, label }: { icon: AppIcon; label: string }) {
  return (
    <View className="flex-row items-center gap-4">
      <Icon icon={icon} size={24} color="muted" />
      <AppText variant="body" className="flex-1">
        {label}
      </AppText>
    </View>
  );
}
