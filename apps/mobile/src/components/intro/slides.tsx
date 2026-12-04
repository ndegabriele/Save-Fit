import { LinearGradient } from 'expo-linear-gradient';
import { cn } from 'heroui-native';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { interpolate, scrollTo, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { FloatingTabBar } from '@/components/home/floating-tab-bar';
import { LibraryHeader, type LibraryFilter } from '@/components/home/library-header';
import { SaveWorkoutForm, STAGES, StepTile, WorkingNote } from '@/components/import/save-form';
import { DayStrip } from '@/components/plan/day-strip';
import { ActionButton } from '@/components/ui/action-button';
import { CreatorAvatar } from '@/components/ui/avatar';
import { BottomBar } from '@/components/ui/bottom-bar';
import { ClockPill } from '@/components/ui/clock-pill';
import { Icon } from '@/components/ui/icon';
import { Check, Facebook, Heart, Instagram, Link2, Maximize2, Pause, SkipBack, SkipForward, TikTok, UserPlus, X, YouTube, type AppIcon } from '@/components/ui/icons';
import { ModalHeader } from '@/components/ui/modal-header';
import { ProgressRing } from '@/components/ui/progress-ring';
import { ProgressSquare } from '@/components/ui/progress-square';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { DiscLabel } from '@/components/workout/disc-label';
import { ExerciseTile } from '@/components/workout/exercise-tile';
import { MergeList } from '@/components/workout/merge-list';
import { RoundsBar } from '@/components/workout/rounds-bar';
import { VideoClip } from '@/components/workout/video-clip';
import { WorkoutCard } from '@/components/workout/workout-card';
import { WorkoutPageBar, WorkoutPageContent } from '@/components/workout/workout-page';
import { STAGE_COPY } from '@/lib/api';
import { clock } from '@/lib/format';
import { grid } from '@/lib/grid';
import { EASE_DRAWER } from '@/lib/motion';
import { upcomingDays } from '@/lib/plan';
import { buildSequence, workoutMinutes } from '@/lib/sequence';
import type { Workout } from '@/lib/types';
import { arrive, land, MS, press, sound, travel, useBeats, type Beat } from './beats';
import type { Demo } from './demo';
import { Phone, PageSheet, Push, SCREEN_H, SCREEN_W } from './phone';
import { Reel, reelHeight, TapRipple, type Post } from './parts';

export interface SlideProps {
  active: boolean;
  /** The stage's size (the coloured tile the scene plays on). */
  w: number;
  h: number;
  demo: Demo;
}

const g4 = (n: number) => Math.round(n / 4) * 4;
const noop = () => {};

function useValues(n: number) {
  // A fixed number of hooks per slide (n never changes for a slide).
  const vs: SharedValue<number>[] = [];
  // eslint-disable-next-line react-hooks/rules-of-hooks
  for (let i = 0; i < n; i++) vs.push(useSharedValue(0));
  return vs;
}

/** Stage wrapper: Reduce Motion fades the finished picture in. */
function Stage({ opacity, children }: { opacity: SharedValue<number>; children: React.ReactNode }) {
  const a = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View pointerEvents="none" style={[{ flex: 1 }, a]}>
      {children}
    </Animated.View>
  );
}

const fadeRise = (p: SharedValue<number>, dy = 16) => {
  'worklet';
  return { opacity: p.value, transform: [{ translateY: (1 - p.value) * dy }] };
};

/** A press on something in the phone: a slight give, then back. */
function usePressStyle(p: SharedValue<number>, depth = 0.03) {
  return useAnimatedStyle(() => ({ transform: [{ scale: 1 - p.value * depth }] }));
}

/* ───────────── The app's Home, drawn by its own parts ───────────── */

/**
 * Home as the app shows it: the glass day strip, the library header, the workout cards and the
 * floating tab bar. `pressFirst` presses the first card; `onFirst` reports where it sits.
 */
function IntroHome({ workouts, active, pressFirst, onFirst }: { workouts: Workout[]; active: boolean; pressFirst?: SharedValue<number>; onFirst?: (y: number, h: number) => void }) {
  const [stripH, setStripH] = useState(0);
  const [headerH, setHeaderH] = useState(0);
  const today = useMemo(() => new Date(), []);
  const days = useMemo(() => upcomingDays(today, 14), [today]);
  const planned = useMemo(() => new Set<string>(), []);
  const categories = [...new Set(workouts.map((w) => w.category))];
  const filters: LibraryFilter[] = ['all', ...(categories.length > 1 ? categories : [])];
  const zero = useSharedValue(0);
  const firstA = usePressStyle(pressFirst ?? zero, 0.02);
  useEffect(() => {
    if (stripH && headerH) onFirst?.(stripH + headerH + 16, 0);
  }, [stripH, headerH, onFirst]);
  return (
    <View className="flex-1 bg-background">
      <View className="gap-4 px-5" style={{ paddingTop: stripH }}>
        <LibraryHeader
          readyCount={workouts.length}
          query=""
          onQuery={noop}
          layout="cards"
          onToggleLayout={noop}
          onMore={noop}
          filters={filters}
          activeFilter="all"
          onFilter={noop}
          onLayout={(e: LayoutChangeEvent) => setHeaderH(e.nativeEvent.layout.height)}
          inbox={false}
        />
        {workouts.map((w, i) => (
          <Animated.View key={w.id} style={i === 0 ? firstA : undefined}>
            <WorkoutCard workout={w} active={active && i === 0} onPress={noop} onPlay={noop} onRetry={noop} onRemove={noop} />
          </Animated.View>
        ))}
      </View>
      <DayStrip days={days} today={today} value="workouts" onChange={noop} planned={planned} onHeight={setStripH} />
      <FloatingTabBar current="index" onTab={noop} onSave={noop} />
    </View>
  );
}

/** The workout page as the app shows it, scrolled by `scroll` (0→1 of the way down) and with its first carousel swiped by `swipe` (in cards). */
function IntroWorkoutPage({ workout, scroll, swipe, scrollTo: upTo = 1 }: { workout: Workout; scroll: SharedValue<number>; swipe?: SharedValue<number>; scrollTo?: number }) {
  const pageRef = useAnimatedRef<Animated.ScrollView>();
  const carouselRef = useAnimatedRef<Animated.ScrollView>();
  const maxY = useSharedValue(0);
  // The carousel's card width, as ExerciseCarousel works it out for this screen width, plus its gap.
  const step = grid(Math.min(SCREEN_W * 0.52, 260)) + 12;
  useAnimatedReaction(
    () => scroll.value * maxY.value * upTo,
    (y) => scrollTo(pageRef, 0, y, false),
  );
  const zero = useSharedValue(0);
  const s = swipe ?? zero;
  useAnimatedReaction(
    () => s.value * step,
    (x) => scrollTo(carouselRef, x, 0, false),
  );
  return (
    <View className="flex-1 bg-background">
      <Animated.ScrollView
        ref={pageRef}
        scrollEnabled={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 20 + 120 }}
        onContentSizeChange={(_, ch) => (maxY.value = Math.max(0, ch - SCREEN_H))}
      >
        <WorkoutPageContent
          workout={workout}
          top={48}
          playing={null}
          onPlaying={noop}
          onInfo={noop}
          onTrim={noop}
          onBack={noop}
          onMore={noop}
          onTray={noop}
          viewportWidth={SCREEN_W}
          carouselRef={carouselRef}
        />
      </Animated.ScrollView>
      <WorkoutPageBar workout={workout} onEdit={noop} onStart={noop} />
    </View>
  );
}

/* ───────────── 1. Find: a coach's reel plays, the apps it can come from fan out behind it ───────────── */

/** The social apps' own icons, as they sit on a home screen. */
type App = 'instagram' | 'tiktok' | 'facebook' | 'youtube';
const APPS: App[] = ['instagram', 'tiktok', 'facebook', 'youtube'];

function AppIconTile({ app, size = 64 }: { app: App; size?: number }) {
  const r = size * 0.2246;
  const box = { width: size, height: size, borderRadius: r, borderCurve: 'continuous' as const };
  const glyph = (icon: AppIcon, color: string, k: number) => <Icon icon={icon} size={g4(size * k)} color={color} />;
  if (app === 'instagram') {
    return (
      <View className="items-center justify-center overflow-hidden" style={box}>
        <LinearGradient colors={['#FFD600', '#FF7A00', '#FF0069', '#D300C5', '#7638FA']} locations={[0, 0.25, 0.5, 0.75, 1]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        <View style={{ zIndex: 1 }}>{glyph(Instagram, '#FFFFFF', 0.64)}</View>
      </View>
    );
  }
  if (app === 'tiktok') {
    // The note in white over its cyan and red offsets.
    const k = 0.56;
    const at = (dx: number, dy: number, color: string) => (
      <View className="absolute" style={{ transform: [{ translateX: dx }, { translateY: dy }] }}>
        {glyph(TikTok, color, k)}
      </View>
    );
    return (
      <View className="items-center justify-center bg-black" style={box}>
        {at(-1.5, -1.5, '#25F4EE')}
        {at(1.5, 1.5, '#FE2C55')}
        {at(0, 0, '#FFFFFF')}
      </View>
    );
  }
  if (app === 'facebook') {
    return (
      <View className="items-center justify-center bg-white" style={box}>
        {glyph(Facebook, '#0866FF', 0.8)}
      </View>
    );
  }
  return (
    <View className="items-center justify-center bg-white" style={box}>
      {glyph(YouTube, '#FF0033', 0.72)}
    </View>
  );
}

/** Where each icon settles, relative to the reel's centre (as fractions of the stage), and its tilt. */
const FAN = [
  { x: -0.33, y: -0.3, rot: -10 },
  { x: 0.34, y: -0.14, rot: 8 },
  { x: -0.34, y: 0.12, rot: 6 },
  { x: 0.33, y: 0.28, rot: -8 },
];

function FanIcon({ app, p, w, h, i }: { app: App; p: SharedValue<number>; w: number; h: number; i: number }) {
  const f = FAN[i]!;
  const size = 64;
  const a = useAnimatedStyle(() => {
    const v = p.value;
    return {
      opacity: interpolate(v, [0, 0.25], [0, 1], 'clamp'),
      transform: [{ translateX: f.x * w * v }, { translateY: f.y * h * v }, { rotate: `${f.rot * v}deg` }, { scale: interpolate(v, [0, 1], [0.5, 1]) }],
    };
  });
  return (
    <Animated.View className="absolute shadow-overlay" style={[{ left: w / 2 - size / 2, top: h / 2 - size / 2, borderRadius: size * 0.2246 }, a]}>
      <AppIconTile app={app} size={size} />
    </Animated.View>
  );
}

export function FindSlide({ active, w, h, demo }: SlideProps) {
  const [reelIn, f1, f2, f3, f4, swipe, like] = useValues(7) as SharedValue<number>[];
  const fans = [f1!, f2!, f3!, f4!];
  const rw = g4(Math.min(w * 0.46, (h * 0.8 * 9) / 16));
  const rh = reelHeight(rw);
  const posts: Post[] = [
    { video: demo.dumbbellVideo, creator: demo.dumbbell.creators[0]! },
    { video: demo.stretchVideo, creator: demo.stretch.creators[0]! },
  ];

  // Lead: the reel. Then the apps it can come from fan out from behind it, from one point,
  // each a little sooner after the last; a soft settle, no bounce.
  const beats: Beat[] = [
    [0, () => (arrive(reelIn!, MS.focal), sound('boop'))],
    ...[360, 420, 468, 504].map((at, i): Beat => [at, () => (fans[i]!.value = withTiming(1, { duration: 820, easing: EASE_DRAWER }))]),
    [2100, () => (travel(swipe!, MS.move), sound('boop', 0.5))],
    [2900, () => (arrive(like!, 220), sound('beep'))],
  ];
  const stage = useBeats(active, [reelIn!, ...fans, swipe!, like!], beats);
  const reelA = useAnimatedStyle(() => ({ opacity: reelIn!.value, transform: [{ translateY: (1 - reelIn!.value) * 24 }, { scale: interpolate(reelIn!.value, [0, 1], [0.97, 1]) }] }));
  return (
    <Stage opacity={stage}>
      {APPS.map((app, i) => (
        <FanIcon key={app} app={app} p={fans[i]!} w={w} h={h} i={i} />
      ))}
      <Animated.View className="absolute shadow-overlay" style={[{ left: (w - rw) / 2, top: (h - rh) / 2, borderRadius: 24 }, reelA]}>
        <Reel width={rw} posts={posts} playing={active} swipe={swipe} liked={like} />
      </Animated.View>
    </Stage>
  );
}

/* ───────────── 2. Save: Save workout on Home, paste the link, save, and watch it being read ───────────── */

const LINK = 'https://www.instagram.com/reel/C9xT2dumbbell';

export function SaveSlide({ active, w, h, demo }: SlideProps) {
  const [phoneIn, tapTab, pressTab, sheet, tapPaste, tapSave, pressSave, working] = useValues(8) as SharedValue<number>[];
  const [url, setUrl] = useState('');
  const [reached, setReached] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  useEffect(() => {
    if (!active) {
      setUrl('');
      setReached(0);
      setDoneCount(0);
    }
  }, [active]);

  const beats: Beat[] = [
    [0, () => (arrive(phoneIn!, MS.focal), sound('boop', 0.7))],
    [760, () => (travel(tapTab!, 560), press(pressTab!), sound('beep'))],
    // The sheet rises on the system's drawer curve, Home steps back under it.
    [900, () => ((sheet!.value = withTiming(1, { duration: 560, easing: EASE_DRAWER })), sound('boop', 0.5))],
    [1900, () => (travel(tapPaste!, 560), sound('beep'))],
    [2020, () => (setUrl(LINK), sound('tick', 0.6))],
    [2800, () => (travel(tapSave!, 560), press(pressSave!), sound('beep'))],
    // The form gives way to the steps, which tick off one by one.
    [3000, () => (arrive(working!, MS.enter), setReached(1))],
    [3500, () => (setDoneCount(1), setReached(2), sound('tick', 0.7))],
    [4050, () => (setDoneCount(2), setReached(3), sound('tick', 0.7))],
    [4600, () => (setDoneCount(3), setReached(4), sound('tick', 0.7))],
  ];
  const ends = new Map([
    [tapTab!, 0],
    [pressTab!, 0],
    [tapPaste!, 0],
    [tapSave!, 0],
    [pressSave!, 0],
  ]);
  const stage = useBeats(active, [phoneIn!, tapTab!, pressTab!, sheet!, tapPaste!, tapSave!, pressSave!, working!], beats, ends);
  const formA = useAnimatedStyle(() => ({ opacity: 1 - working!.value, transform: [{ translateY: -working!.value * 8 }] }));
  const progA = useAnimatedStyle(() => fadeRise(working!, 12));
  const barA = useAnimatedStyle(() => ({ opacity: 1 - working!.value }));
  const saveA = usePressStyle(pressSave!);

  const home = (
    <View className="flex-1">
      <IntroHome workouts={[demo.warmup, demo.stretch]} active={false} />
      <TapRipple p={tapTab!} x={SCREEN_W / 2} y={SCREEN_H - 24 - 28} />
    </View>
  );

  return (
    <Stage opacity={stage}>
      <Phone w={w} h={h} p={phoneIn}>
        <PageSheet p={sheet!} under={home}>
          {/* The Save a workout screen, as the app draws it. */}
          <View className="flex-1 bg-background pt-8">
            <ModalHeader title="Save a workout" action={<RoundButton icon={X} label="Close" tone="ghost" size={40} />} />
            <View className="flex-1">
              <Animated.View className="absolute inset-0 gap-8 px-5 pt-3" style={formA}>
                <SaveWorkoutForm
                  url={url}
                  onUrl={noop}
                  onPaste={noop}
                  notes=""
                  onNotes={noop}
                  video={null}
                  onRecord={noop}
                  onUpload={noop}
                  onRemoveVideo={noop}
                  onTips={noop}
                />
              </Animated.View>
              <Animated.View className="absolute inset-0 gap-6 px-5 pt-3" style={progA}>
                <WorkingNote />
                <View className="gap-2">
                  {STAGES.slice(0, reached).map((s, i) => (
                    <StepTile key={s} index={i} label={STAGE_COPY[s]} state={doneCount > i ? 'done' : 'active'} quiet />
                  ))}
                </View>
              </Animated.View>
            </View>
            <Animated.View style={barA}>
              <BottomBar>
                <Animated.View style={saveA}>
                  <ActionButton icon={Link2} label="Save workout" onPress={noop} />
                </Animated.View>
              </BottomBar>
            </Animated.View>
            <TapRipple p={tapPaste!} x={SCREEN_W - 20 - 20 - 24} y={PASTE_Y} />
            <TapRipple p={tapSave!} x={SCREEN_W / 2} y={SCREEN_H - 58 - 20 - 16 - 28} />
          </View>
        </PageSheet>
      </Phone>
    </Stage>
  );
}
/** Centre of the Paste button inside the sheet (header, the tile's icon, title, line, then the field). */
const PASTE_Y = 32 + 44 + 12 + 20 + 44 + 16 + 72 + 8 + 66 + 16 + 24;

/* ───────────── 3. It becomes a workout: tap it on Home, the workout page opens, scroll to its moves ───────────── */

export function WorkoutSlide({ active, w, h, demo }: SlideProps) {
  const [phoneIn, tap, pressCard, push, scroll, swipe] = useValues(6) as SharedValue<number>[];
  const [cardY, setCardY] = useState(240);
  const beats: Beat[] = [
    [0, () => (arrive(phoneIn!, MS.focal), sound('boop', 0.7))],
    [1000, () => (travel(tap!, 560), press(pressCard!), sound('beep'))],
    // iOS pushes the page in on a critically damped spring: quick, then a long soft settle.
    [1160, () => ((push!.value = withTiming(1, { duration: 620, easing: EASE_DRAWER })), sound('boop', 0.5))],
    // A slow, even scroll down to the moves.
    [2300, () => travel(scroll!, 1300)],
    // Then a swipe through the clips, one card at a time.
    [3900, () => ((swipe!.value = withTiming(1, { duration: 620, easing: EASE_DRAWER })), sound('boop', 0.4))],
  ];
  const ends = new Map([
    [tap!, 0],
    [pressCard!, 0],
  ]);
  const stage = useBeats(active, [phoneIn!, tap!, pressCard!, push!, scroll!, swipe!], beats, ends);
  const home = (
    <View className="flex-1">
      <IntroHome workouts={[demo.dumbbell, demo.warmup, demo.stretch]} active={active} pressFirst={pressCard} onFirst={(y) => setCardY(y)} />
      <TapRipple p={tap!} x={SCREEN_W / 2} y={cardY + 140} light />
    </View>
  );
  return (
    <Stage opacity={stage}>
      <Phone w={w} h={h} p={phoneIn}>
        <Push p={push!} under={home}>
          <IntroWorkoutPage workout={demo.dumbbell} scroll={scroll!} swipe={swipe} scrollTo={0.72} />
        </Push>
      </Phone>
    </Stage>
  );
}

/* ───────────── 4. Press play: the player's video view, a swipe to the big timer, Samantha counts 5 to 1 ───────────── */

/** The timed move's length and where the scene joins it (seconds left), then its rest. */
const MOVE_SEC = 30;
const JOIN_LEFT = 8;
const REST_SEC = 20;

export function PlayerSlide({ active, w, h, demo }: SlideProps) {
  const [phoneIn, swipe] = useValues(2) as SharedValue<number>[];
  const workout = demo.dumbbell;
  const steps = useMemo(() => buildSequence(workout), [workout]);
  const exercise = workout.blocks[0]!.exercises[2]!;
  const moveIx = Math.max(
    0,
    steps.findIndex((s) => s.kind === 'work' && s.exercise.id === exercise.id),
  );
  // The clock: the timed move joined with 8 s left, then its rest.
  const [t0, setT0] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) {
      setT0(null);
      return;
    }
    const start = Date.now();
    setT0(start);
    setNow(start);
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [active]);
  const moveEnds = (t0 ?? 0) + JOIN_LEFT * 1000;
  const resting = t0 != null && now >= moveEnds;
  const remaining = t0 == null ? JOIN_LEFT : resting ? Math.max(0, REST_SEC - (now - moveEnds) / 1000) : Math.max(0, (moveEnds - now) / 1000);
  const total = resting ? REST_SEC : MOVE_SEC;
  const progress = 1 - remaining / total;
  const endsAt = t0 == null ? null : resting ? moveEnds + REST_SEC * 1000 : moveEnds;
  const timerKey = `${resting ? 'rest' : 'work'}-${t0 ?? 0}`;
  const color = resting ? 'violet' : 'accent';

  const beats: Beat[] = [
    [0, () => arrive(phoneIn!, MS.focal)],
    // Two views of one move: the coach's clip, then a swipe to the big timer.
    [1900, () => ((swipe!.value = withTiming(1, { duration: 620, easing: EASE_DRAWER })), sound('boop', 0.5))],
    // Samantha's count starts with 5 s on the clock, the bleeps under her, the start beep at zero.
    [(JOIN_LEFT - 5) * 1000, () => (sound('count'), sound('countTicks', 0.55))],
    [JOIN_LEFT * 1000, () => sound('go')],
  ];
  const stage = useBeats(active, [phoneIn!, swipe!], beats);
  const pagerA = useAnimatedStyle(() => ({ transform: [{ translateX: -swipe!.value * SCREEN_W }] }));
  const dotA = useAnimatedStyle(() => ({ width: 8 + 24 * (1 - swipe!.value) }));
  const dotB = useAnimatedStyle(() => ({ width: 8 + 24 * swipe!.value }));

  const title = resting ? 'Rest' : exercise.name;
  const meta = resting ? 'Next: Bicep Curl' : 'Round 1 of 3';
  const time = (size: number) => (
    <>
      <AppText variant="number" className="text-white" style={{ fontSize: g4(size * 0.3), lineHeight: g4(size * 0.36), fontVariant: ['tabular-nums'] }}>
        {clock(Math.ceil(remaining))}
      </AppText>
      {size > 120 ? <DiscLabel size={size} text={resting ? 'Rest' : 'Work'} tight={false} /> : null}
    </>
  );
  const main = (size: number, icon: number) => (
    <View className="items-center justify-center rounded-full bg-accent" style={{ width: size, height: size }}>
      <Icon icon={Pause} size={icon} color="accent-foreground" />
    </View>
  );
  const clip = (props: { width?: number; height?: number; className?: string }) => <VideoClip uri={demo.dumbbellVideo} clip={exercise.clip} paused={!active} {...props} />;

  return (
    <Stage opacity={stage}>
      {/* The player is always dark, as in the app. */}
      <Phone w={w} h={h} p={phoneIn} dark>
        <View className="flex-1 bg-background pb-4" style={{ paddingTop: 48 }}>
          <View className="flex-row items-center justify-between px-5">
            <RoundButton icon={X} label="End workout" tone="ghost" size={48} />
            <View className="items-center">
              <AppText variant="overline">Circuit</AppText>
              <AppText variant="label">3 / 9</AppText>
            </View>
            <ClockPill text="1:24" />
          </View>
          <RoundsBar steps={steps} index={moveIx} />
          <View className="flex-1 overflow-hidden">
            <Animated.View className="flex-1 flex-row" style={[{ width: SCREEN_W * 2 }, pagerA]}>
              {/* Video view: the clip fills the screen, compact controls under it. */}
              <View style={{ width: SCREEN_W }} className="flex-1 gap-3 px-4 pt-3">
                <View className="flex-1 overflow-hidden rounded-[32px] bg-surface">{clip({ className: 'flex-1 rounded-[32px]' })}</View>
                <ExerciseTile
                  title={title}
                  meta={meta}
                  equipment={exercise.equipment}
                  aside={
                    <ProgressSquare size={88} radius={36} stroke={8} progress={progress} color={color} stepMs={120} endsAt={endsAt} timerKey={timerKey}>
                      {time(88)}
                    </ProgressSquare>
                  }
                  footer={
                    <View className="flex-row items-center justify-between px-4">
                      <RoundButton icon={SkipBack} label="Previous" tone="ghost" size={56} />
                      {main(72, 32)}
                      <RoundButton icon={SkipForward} label="Next" tone="ghost" size={56} />
                    </View>
                  }
                />
              </View>
              {/* Controls view: the big timer, the clip shrunk beside the name. */}
              <View style={{ width: SCREEN_W }} className="flex-1 px-5 pt-4">
                <View className="flex-1 items-center justify-center">
                  <ProgressRing size={232} stroke={24} progress={progress} color={color} stepMs={120} endsAt={endsAt} timerKey={timerKey}>
                    {time(232)}
                  </ProgressRing>
                </View>
                <ExerciseTile
                  className="mt-4"
                  title={title}
                  meta={meta}
                  equipment={exercise.equipment}
                  aside={
                    <View>
                      {clip({ width: 88, height: 88, className: 'rounded-3xl' })}
                      <View className="absolute bottom-1 right-1 size-6 items-center justify-center rounded-full bg-black/60">
                        <Icon icon={Maximize2} size={12} color="#FFFFFF" />
                      </View>
                    </View>
                  }
                />
                <View className="flex-row items-center justify-between px-3 pt-4">
                  <RoundButton icon={SkipBack} label="Previous" tone="ghost" size={72} />
                  {main(104, 44)}
                  <RoundButton icon={SkipForward} label="Next" tone="ghost" size={72} />
                </View>
              </View>
            </Animated.View>
          </View>
          <View className="flex-row justify-center gap-2 pt-3">
            <Animated.View className="h-2 rounded-full bg-foreground" style={dotA} />
            <Animated.View className="h-2 rounded-full bg-foreground/30" style={dotB} />
          </View>
        </View>
      </Phone>
    </Stage>
  );
}

/* ───────────── 5. Mix and match: pick three coaches' workouts in Merge, merge, and get one session ───────────── */

export function MergeSlide({ active, w, h, demo }: SlideProps) {
  const [phoneIn, t1, t2, t3, tapBtn, btn, push, scroll, lift] = useValues(9) as SharedValue<number>[];
  const [order, setOrder] = useState<string[]>([]);
  const parts = useMemo(() => [demo.warmup, demo.dumbbell, demo.stretch], [demo]);
  const sheet = useSharedValue(1);
  useEffect(() => {
    if (!active) setOrder([]);
  }, [active]);
  const taps = [t1!, t2!, t3!];
  // Picks come a little quicker each time (the person knows what they want).
  const beats: Beat[] = [
    [0, () => (arrive(phoneIn!, MS.focal), sound('boop', 0.7))],
    ...[900, 1300, 1900].map((at, i): Beat => [at, () => (travel(taps[i]!, 520), setOrder(parts.slice(0, i + 1).map((p) => p.id)), sound('beep'))]),
    [1440, () => travel(lift!, 520)],
    [2500, () => (travel(tapBtn!, 520), press(btn!), sound('beep'))],
    [2700, () => ((push!.value = withTiming(1, { duration: 620, easing: EASE_DRAWER })), sound('ready'))],
    [3700, () => travel(scroll!, 1500)],
  ];
  const ends = new Map([...taps, tapBtn!, btn!].map((v) => [v, 0] as [SharedValue<number>, number]));
  const stage = useBeats(active, [phoneIn!, ...taps, tapBtn!, btn!, push!, scroll!, lift!], beats, ends);
  const btnA = usePressStyle(btn!);
  const total = parts.filter((p) => order.includes(p.id)).reduce((s, p) => s + workoutMinutes(p), 0);
  // Where each tile sits (the picked summary above them grows with each pick and pushes them down).
  const [tileYs, setTileYs] = useState<number[]>([0, 0, 0]);
  const onTile = (i: number, y: number) => setTileYs((ys) => (ys[i] === y ? ys : ys.map((v, j) => (j === i ? y : v))));
  // The list scrolls up a little as it grows, as you would to reach the last one.
  const liftA = useAnimatedStyle(() => ({ transform: [{ translateY: -lift!.value * 96 }] }));

  const merge = (
    <View className="flex-1 bg-background pt-8">
      <ModalHeader title="Merge workouts" action={<RoundButton icon={X} label="Close" tone="ghost" size={40} />} />
      <View className="flex-1 overflow-hidden">
      <Animated.View className="gap-3 px-5 pt-2" style={liftA}>
        <MergeList workouts={parts} order={order} onToggle={noop} entering={false} onTileLayout={onTile} />
        {taps.map((t, i) => (
          <TapRipple key={i} p={t} x={SCREEN_W - 20 - 16 - 22} y={tileYs[i]! + 44} />
        ))}
      </Animated.View>
      </View>
      <BottomBar>
        <Animated.View style={btnA}>
          <ActionButton icon={Check} label={order.length < 2 ? 'Pick at least 2' : `Merge ${order.length} workouts · ${total} min`} isDisabled={order.length < 2} onPress={noop} />
        </Animated.View>
      </BottomBar>
      <TapRipple p={tapBtn!} x={SCREEN_W / 2} y={SCREEN_H - 58 - 20 - 16 - 28} />
    </View>
  );
  return (
    <Stage opacity={stage}>
      <Phone w={w} h={h} p={phoneIn}>
        <Push p={push!} under={<PageSheet p={sheet} under={<IntroHome workouts={parts} active={false} />}>{merge}</PageSheet>}>
          <IntroWorkoutPage workout={demo.merged} scroll={scroll!} scrollTo={0.6} />
        </Push>
      </Phone>
    </Stage>
  );
}

/* ───────────── 6. Support the creators: tap Follow, a heart lands on the coach ───────────── */

const HEARTS = [
  { dx: -96, rise: 176, wobble: 10, size: 32, color: 'danger' },
  { dx: 72, rise: 208, wobble: -12, size: 40, color: 'violet' },
  { dx: -24, rise: 232, wobble: 8, size: 28, color: 'danger' },
  { dx: 112, rise: 160, wobble: 10, size: 28, color: 'cat-hiit-ink' },
  { dx: -120, rise: 216, wobble: -8, size: 36, color: 'violet' },
  { dx: 32, rise: 168, wobble: -10, size: 32, color: 'danger' },
];

export function FollowSlide({ active, w, h, demo }: SlideProps) {
  const [cards, tap, pressed, follow, love, ...hearts] = useValues(5 + HEARTS.length) as SharedValue<number>[];
  const coach = demo.warmup.creators[0]!;
  const cw = g4(Math.min(w - 80, 280));
  const ch = 272;
  const top = Math.max(8, (h - ch) / 2);
  const btnY = top + ch - 16 - 28;

  const beats: Beat[] = [
    [0, () => (arrive(cards!, MS.focal), sound('boop', 0.7))],
    [1000, () => (travel(tap!, 520), press(pressed!), sound('beep'))],
    // The press is the cause: the label, the heart and the floating hearts all answer it together.
    [1120, () => (arrive(follow!, 260), land(love!), sound('ready'))],
    ...hearts.map((v, i): Beat => [1160 + [0, 60, 110, 150, 180, 200][i]!, () => travel(v!, 1600)]),
  ];
  const ends = new Map([[tap!, 0], [pressed!, 0], ...hearts.map((v) => [v!, 0] as [SharedValue<number>, number])]);
  const stage = useBeats(active, [cards!, tap!, pressed!, follow!, love!, ...hearts], beats, ends);
  const loveA = useAnimatedStyle(() => ({ opacity: love!.value, transform: [{ scale: interpolate(love!.value, [0, 1], [0.6, 1]) }] }));
  const backL = useAnimatedStyle(() => ({ opacity: cards!.value * 0.9, transform: [{ translateX: -28 * cards!.value }, { rotate: `${-7 * cards!.value}deg` }, { scale: 0.92 }] }));
  const backR = useAnimatedStyle(() => ({ opacity: cards!.value * 0.9, transform: [{ translateX: 28 * cards!.value }, { rotate: `${7 * cards!.value}deg` }, { scale: 0.92 }] }));
  const front = useAnimatedStyle(() => fadeRise(cards!, 32));

  const card = { left: (w - cw) / 2, top, width: cw, height: ch };
  return (
    <Stage opacity={stage}>
      <Animated.View className="absolute rounded-[32px] bg-cat-strength" style={[card, backL]} />
      <Animated.View className="absolute rounded-[32px] bg-cat-core" style={[card, backR]} />
      <Animated.View className="absolute items-center rounded-[32px] bg-surface px-4 pt-6 shadow-overlay" style={[card, front]}>
        <View>
          <CreatorAvatar creator={coach} size={80} className="border-0" />
          {/* The heart that lands on the coach as you follow. */}
          <Animated.View className="absolute -bottom-1 -right-2 size-8 items-center justify-center rounded-full bg-surface shadow-surface" style={loveA}>
            <Icon icon={Heart} size={20} color="danger" />
          </Animated.View>
        </View>
        <AppText variant="title" className="mt-3">
          {coach.name}
        </AppText>
        <AppText variant="caption">{coach.handle} · Mobility coach</AppText>
        <FollowButton follow={follow!} pressed={pressed!} />
      </Animated.View>
      <TapRipple p={tap!} x={w / 2 + 40} y={btnY} />
      {HEARTS.map((hh, i) => (
        <FloatingHeart key={i} p={hearts[i]!} x={w / 2 + hh.dx} y={btnY - 8} {...hh} />
      ))}
    </Stage>
  );
}

function FollowButton({ follow, pressed }: { follow: SharedValue<number>; pressed: SharedValue<number> }) {
  const btn = useAnimatedStyle(() => ({ transform: [{ scale: 1 - pressed.value * 0.03 }] }));
  const lime = useAnimatedStyle(() => ({ opacity: 1 - follow.value }));
  // The old label leaves before the new one arrives, so the two never overlap.
  const a = useAnimatedStyle(() => ({ opacity: interpolate(follow.value, [0, 0.45], [1, 0], 'clamp'), transform: [{ translateY: -follow.value * 8 }] }));
  const b = useAnimatedStyle(() => ({ opacity: interpolate(follow.value, [0.45, 1], [0, 1], 'clamp'), transform: [{ translateY: (1 - follow.value) * 8 }] }));
  return (
    <Animated.View className="absolute inset-x-4 bottom-4 h-14 overflow-hidden rounded-full bg-default" style={btn}>
      <Animated.View className="absolute inset-0 bg-accent" style={lime} />
      <Animated.View className="absolute inset-0 flex-row items-center justify-center gap-2" style={a}>
        <Icon icon={UserPlus} size={20} color="accent-foreground" />
        <AppText variant="headline" className="text-accent-foreground">
          Follow
        </AppText>
      </Animated.View>
      <Animated.View className="absolute inset-0 flex-row items-center justify-center gap-2" style={b}>
        <Icon icon={Check} size={20} color="foreground" />
        <AppText variant="headline">Following</AppText>
      </Animated.View>
    </Animated.View>
  );
}

function FloatingHeart({ p, x, y, rise, wobble, size, color }: { p: SharedValue<number>; x: number; y: number; dx: number; rise: number; wobble: number; size: number; color: string }) {
  const a = useAnimatedStyle(() => {
    const t = p.value;
    return {
      opacity: t <= 0 ? 0 : interpolate(t, [0, 0.08, 0.7, 1], [0, 1, 1, 0]),
      transform: [{ translateY: -rise * t }, { translateX: Math.sin(t * Math.PI * 2) * wobble * t }, { scale: interpolate(t, [0, 0.2, 1], [0.7, 1, 0.9]) }],
    };
  });
  return (
    <Animated.View pointerEvents="none" className="absolute" style={[{ left: x - size / 2, top: y - size / 2 }, a]}>
      <Icon icon={Heart} size={size} color={color} />
    </Animated.View>
  );
}
