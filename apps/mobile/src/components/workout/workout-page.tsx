import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import type Animated from 'react-native-reanimated';
import type { AnimatedRef } from 'react-native-reanimated';
import { ActionButton } from '@/components/ui/action-button';
import { CreatorAvatar, CreatorRow, SiteMark } from '@/components/ui/avatar';
import { BottomBar } from '@/components/ui/bottom-bar';
import { Icon } from '@/components/ui/icon';
import { AlertTriangle, CalendarPlus, ChevronLeft, Dumbbell, Lightbulb, ListOrdered, MoreHorizontal, Pencil, Play, Repeat, Timer } from '@/components/ui/icons';
import { InfoButton } from '@/components/ui/info-button';
import { creatorProfile, openProfile, postLink } from '@/components/ui/platform';
import { RoundButton } from '@/components/ui/round-button';
import { Stat } from '@/components/ui/stat';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { Pill } from '@/components/workout/category-pill';
import { EquipmentTags } from '@/components/workout/equipment-tag';
import { ExerciseCarousel } from '@/components/workout/exercise-carousel';
import { FavoriteButton } from '@/components/workout/favorite-button';
import { WorkoutHistory } from '@/components/workout/history';
import { StreamNotice } from '@/components/workout/stream-resolver';
import { Thumb, workoutThumbnail } from '@/components/workout/thumb';
import { BLOCK_LABEL, CATEGORY_LABEL, DIFFICULTY_LABEL, plural, shortDuration } from '@/lib/format';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { CATEGORY_BG } from '@/lib/theme';
import type { Block, Workout } from '@/lib/types';
import { useLayout } from '@/lib/layout';

/**
 * The workout page's content (hero, numbers, equipment, each part with its moves, tips, history),
 * without its scroll view, so the page and the intro draw exactly the same thing.
 */
export function WorkoutPageContent({
  workout,
  top,
  playing,
  onPlaying,
  onInfo,
  onTrim,
  onBack,
  onMore,
  onOpenPost,
  onTray,
  viewportWidth,
  carouselRef,
  stills,
  gutter = 0,
}: {
  workout: Workout;
  /** Space above the hero's buttons (the status bar). */
  top: number;
  playing: string | null;
  onPlaying: (key: string | null) => void;
  onInfo: (key: string) => void;
  onTrim: (key: string) => void;
  onBack: () => void;
  onMore: () => void;
  /** Opens the original post (its app, or the browser). */
  onOpenPost?: (url: string) => void;
  onTray: (tray: 'tips' | 'check') => void;
  viewportWidth?: number;
  /** The first part's carousel, for the intro to swipe. */
  carouselRef?: AnimatedRef<Animated.ScrollView>;
  /** Ready-made stills per part (by block id), for the intro. */
  stills?: Record<string, (string | null)[]>;
  /** Tablet: side space either side of the centred column (useGutter). The carousels still run edge to edge. 0 on a phone. */
  gutter?: number;
}) {
  // Tablet upright (Nick, 2026-12-07): the coloured header runs the full width, its contents lined up with the column.
  // Sideways it stays a card over the column. Phones never get here (gutter is 0).
  const { landscape } = useLayout();
  const heroFull = gutter > 0 && !landscape;
  const moves = exerciseCount(workout);
  const thumb = workoutThumbnail(workout);
  const multiSource = new Set(workout.blocks.map((b) => b.source?.creator?.name).filter(Boolean)).size > 1;
  // The post it came from, one tap away: credit to the coach and the app it's on.
  const post = postLink(workout.source?.url);
  // Their name opens their profile, in the platform's app when the phone has it (one coach only).
  const profile = workout.creators.length === 1 ? creatorProfile(workout.creators[0], workout.source?.url) : null;
  return (
    <>
      {/* Hero */}
      <View className={cn('rounded-b-[36px] px-5 pb-6', CATEGORY_BG[workout.category])} style={gutter ? (heroFull ? { paddingTop: top + 8, paddingHorizontal: 20 + gutter } : { paddingTop: top + 8, marginHorizontal: gutter }) : { paddingTop: top + 8 }}>
        <View className="flex-row items-center justify-between">
          <RoundButton icon={ChevronLeft} label="Back" onPress={onBack} />
          <View className="flex-row gap-3">
            {post ? <RoundButton icon={post.icon} label={post.name ? `Open the post on ${post.name}` : 'Open the original post'} onPress={() => onOpenPost?.(post.url)} /> : null}
            <FavoriteButton workoutId={workout.id} favorite={Boolean(workout.favorite)} />
            <RoundButton icon={MoreHorizontal} label="More actions" onPress={onMore} />
          </View>
        </View>

        <View className="mt-5 flex-row items-end gap-4">
          <View className="flex-1 gap-2">
            <View className="flex-row gap-2">
              <Pill label={CATEGORY_LABEL[workout.category]} />
              <Pill label={DIFFICULTY_LABEL[workout.difficulty]} />
            </View>
            <AppText variant="hero">{workout.title}</AppText>
            <CreatorRow
              creators={workout.creators}
              size={36}
              className="mt-1"
              site={post}
              onPress={profile ? () => void openProfile(profile) : undefined}
            />
          </View>
          {/* Only a real thumbnail earns this spot; the category glyph said nothing the pills don't. */}
          {thumb ? <Thumb uri={thumb} category={workout.category} size={84} /> : null}
        </View>
      </View>

      <View className="gap-6 px-5 pt-5" style={gutter ? { paddingHorizontal: 20 + gutter } : undefined}>
        <View className="flex-row gap-3">
          <Stat icon={Timer} value={`${workoutMinutes(workout)} min`} label="Duration" />
          <Stat icon={Dumbbell} value={String(moves)} label={moves === 1 ? 'Exercise' : 'Exercises'} />
          <Stat icon={ListOrdered} value={String(workout.blocks.length)} label={workout.blocks.length === 1 ? 'Part' : 'Parts'} />
        </View>

        {/* Equipment and targets share one tile; the AI summary is gone, it went stale once a workout was edited (Nick, 2026-12-01). */}
        <View className="gap-5 rounded-[22px] bg-surface p-4 shadow-surface">
          <InfoRow label="Equipment">
            <EquipmentTags items={workout.equipment} size="md" />
          </InfoRow>
          {workout.targetMuscles.length ? (
            <InfoRow label="Targets">
              <View className="flex-row flex-wrap gap-2">
                {workout.targetMuscles.map((t) => (
                  <View key={t} className="h-10 justify-center rounded-full bg-surface-secondary px-4">
                    <AppText variant="label">{t}</AppText>
                  </View>
                ))}
              </View>
            </InfoRow>
          ) : null}
        </View>

        <StreamNotice workout={workout} />

        {workout.blocks.map((block, i) => (
          <View key={block.id} className="gap-3">
            <BlockHeader block={block} showSource={multiSource || Boolean(workout.mergedFrom)} />
            <ExerciseCarousel
              workout={workout}
              block={block}
              playing={playing}
              onPlaying={onPlaying}
              onInfo={onInfo}
              onTrim={onTrim}
              viewportWidth={viewportWidth}
              scrollRef={i === 0 ? carouselRef : undefined}
              stills={stills?.[block.id]}
              gutter={gutter}
            />
          </View>
        ))}

        {workout.tips.length || workout.assumptions.length ? (
          <View className="gap-3">
            {workout.tips.length ? <InfoButton icon={Lightbulb} tone="violet" label="Coach tips" count={workout.tips.length} onPress={() => onTray('tips')} /> : null}
            {workout.assumptions.length ? (
              <InfoButton icon={AlertTriangle} tone="warning" label="Worth a quick check" count={workout.assumptions.length} onPress={() => onTray('check')} />
            ) : null}
          </View>
        ) : null}

        {/* History sits last, under the coach's notes (Nick, 2026-12-01). */}
        <WorkoutHistory workoutId={workout.id} />
      </View>
    </>
  );
}

/**
 * The workout page's pinned actions, in the home nav bar's format: two round inverted buttons (Edit, Add to
 * calendar) either side of the lime "Start workout" pill, same sizes as Home / Save workout / Settings.
 */
export function WorkoutPageBar({ workout, onEdit, onStart, onSchedule, gutter = 0 }: { workout: Workout; onEdit: () => void; onStart: () => void; onSchedule?: () => void; gutter?: number }) {
  const canStart = workout.status === 'ready' && exerciseCount(workout) > 0;
  // Smallest phones (320 pt) leave ~64 pt for the label: "Start" fits where "Start workout" can't.
  const narrow = useWindowDimensions().width < 360;
  return (
    <BottomBar className="flex-row items-center justify-between gap-3" gutter={gutter}>
      <RoundButton icon={Pencil} label="Edit workout" tone="inverse" size={56} feedback="select" onPress={onEdit} />
      <Tappable onPress={onStart} disabled={!canStart} feedback="firm" accessibilityLabel="Start workout" className="shrink">
        <View className={cn('h-14 flex-row items-center gap-2 rounded-full bg-accent px-6 shadow-overlay', !canStart && 'opacity-40')}>
          <View className="shrink-0">
            <Icon icon={Play} size={24} color="accent-foreground" />
          </View>
          <AppText variant="headline" className="shrink text-accent-foreground" numberOfLines={1}>
            {narrow ? 'Start' : 'Start workout'}
          </AppText>
        </View>
      </Tappable>
      <RoundButton icon={CalendarPlus} label="Add to calendar" tone="inverse" size={56} feedback="select" disabled={workout.status !== 'ready'} onPress={onSchedule} />
    </BottomBar>
  );
}

/** Who a merged workout's part is from; it opens their profile like the coach row up top. */
function PartSource({ source }: { source: NonNullable<Block['source']> }) {
  const creator = source.creator!;
  const site = postLink(source.url);
  const profile = creatorProfile(creator, source.url);
  const row = (
    <View className="mt-1 flex-row items-center gap-2">
      <CreatorAvatar creator={creator} size={24} className="border-0" />
      <View className={cn(profile ? 'shrink' : 'flex-1', 'flex-row items-center gap-1')}>
        <AppText variant="caption" className="shrink" numberOfLines={1}>
          from {creator.name}
          {source.workoutTitle ? ` · ${source.workoutTitle}` : ''}
        </AppText>
        <SiteMark site={site} />
      </View>
    </View>
  );
  if (!profile) return row;
  return (
    <Tappable onPress={() => void openProfile(profile)} className="max-w-full self-start" accessibilityLabel={`From ${creator.name}. Opens their profile${site?.name ? ` on ${site.name}` : ''}`} hitSlop={6}>
      {row}
    </Tappable>
  );
}

function BlockHeader({ block, showSource }: { block: Block; showSource: boolean }) {
  return (
    <View className="flex-row items-end justify-between px-1">
      <View className="flex-1">
        {/* Skip the overline when the title already says it ("CIRCUIT / Circuit"). */}
        {block.title.trim().toLowerCase() !== BLOCK_LABEL[block.kind].toLowerCase() ? <AppText variant="overline">{BLOCK_LABEL[block.kind]}</AppText> : null}
        <AppText variant="title">{block.title}</AppText>
        {showSource && block.source?.creator ? <PartSource source={block.source} /> : null}
      </View>
      {block.rounds > 1 ? (
        <View className="flex-row items-center gap-2 rounded-full bg-foreground px-3 py-2">
          <Icon icon={Repeat} size={16} color="background" />
          <AppText variant="label" className="text-[12px] leading-[16px] text-background">
            {plural(block.rounds, 'round')}
            {block.restBetweenRoundsSec ? ` · ${shortDuration(block.restBetweenRoundsSec)} rest` : ''}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

/** One part of the Equipment / Targets tile: a title in the same style as the part titles ("Circuit"), then its tags. */
function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <AppText variant="title">{label}</AppText>
      {children}
    </View>
  );
}
