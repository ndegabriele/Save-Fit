import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Animated, { interpolate, scrollTo, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { BuildingProgress } from '@/components/import/building-progress';
import { STAGES } from '@/components/import/save-form';
import { ActionButton } from '@/components/ui/action-button';
import { AppText } from '@/components/ui/text';
import { ExerciseCarousel, exKey } from '@/components/workout/exercise-carousel';
import { MergeList } from '@/components/workout/merge-list';
import { WorkoutCard } from '@/components/workout/workout-card';
import { PlayerView, type PlayerControls } from '@/components/workout/player-view';
import { WorkoutPageContent } from '@/components/workout/workout-page';
import { Check } from '@/components/ui/icons';
import { grid } from '@/lib/grid';
import { EASE_DRAWER, EASE_IN_OUT, EASE_OUT } from '@/lib/motion';
import { buildSequence, workoutMinutes } from '@/lib/sequence';
import { arrive, MS, press, snap, sound, travel, useBeats, type Beat } from './beats';
import { APP_ICON, PLATFORM_ICONS, PLATFORMS, type Demo, type Platform } from './demo';
import { DarkApp, INSETS, SCREEN_H, SCREEN_W, ScreenPanel } from './phone';
import { Fit, Glint, Reel, reelButton, reelHeight, TapRipple, type Post } from './parts';

/**
 * The intro's six scenes, in the "dark keynote" style Nick picked (2026-12-12): one subject per
 * slide, taken straight from the app's own components at their real proportions (no phone around
 * them), on a still stage with a hairline grid. Things land on the grid with one small overshoot,
 * a soft band of light crosses each one as it arrives, one element per slide wears the lime, and
 * scene changes are an element expanding into the next. Sound only where it means something: the
 * done chime when the shared workout is ready, and the coach counting into a move.
 */
export interface SlideProps {
  active: boolean;
  /** The stage's size (the tile the scene plays on). */
  w: number;
  h: number;
  demo: Demo;
}

/** Every scene is laid out on one canvas in points, scaled as one picture to the stage. */
const CW = 352;
const CH = 560;
const noop = () => {};

function useValues(n: number) {
  // A fixed number of hooks per slide (n never changes for a slide).
  const vs: SharedValue<number>[] = [];
  // eslint-disable-next-line react-hooks/rules-of-hooks
  for (let i = 0; i < n; i++) vs.push(useSharedValue(0));
  return vs;
}

/** The scene's canvas, centred and scaled to the stage, in the app's dark theme. Reduce Motion fades the finished picture in. */
function Scene({ w, h, opacity, children, dw = CW, dh = CH }: { w: number; h: number; opacity: SharedValue<number>; children: React.ReactNode; dw?: number; dh?: number }) {
  const a = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View pointerEvents="none" style={[{ flex: 1 }, a]}>
      <Fit w={w} h={h} dw={dw} dh={dh} pad={16}>
        <DarkApp>{children}</DarkApp>
      </Fit>
    </Animated.View>
  );
}

/** An arrival: fade, a short rise, and the band of light across it. */
const riseIn = (p: SharedValue<number>, dy = 16) => {
  'worklet';
  return { opacity: interpolate(p.value, [0, 0.4], [0, 1], 'clamp'), transform: [{ translateY: (1 - p.value) * dy }] };
};

/** A press on something: a slight give, then back. */
function usePressStyle(p: SharedValue<number>, depth = 0.03) {
  return useAnimatedStyle(() => ({ transform: [{ scale: 1 - p.value * depth }] }));
}

/** A social app's icon (placeholder art for now), clipped to the home-screen squircle. */
function AppIconTile({ source, size }: { source: number; size: number }) {
  return (
    <View className="overflow-hidden bg-white" style={{ width: size, height: size, borderRadius: size * 0.2246, borderCurve: 'continuous' }}>
      <Image source={source} style={{ width: size, height: size }} contentFit="cover" />
    </View>
  );
}

/* ───────────── 1. Find: a coach's reel, and the four apps it can come from snapping into a row ───────────── */

const REEL_W = 228;
const REEL = { x: (CW - REEL_W) / 2, y: 32, w: REEL_W, h: reelHeight(REEL_W) };
const ICON = 48;
const ICON_GAP = 16;
const ICON_ROW_Y = REEL.y + REEL.h + 28;
const iconX = (i: number) => (CW - (PLATFORMS.length * ICON + (PLATFORMS.length - 1) * ICON_GAP)) / 2 + i * (ICON + ICON_GAP);

function RowIcon({ platform, i, p }: { platform: Platform; i: number; p: SharedValue<number> }) {
  // Each drops onto its slot in the row (one motion for the four), landing on the grid.
  const a = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.3], [0, 1], 'clamp'),
    transform: [{ translateY: (1 - p.value) * -40 }],
  }));
  return (
    <Animated.View className="absolute shadow-overlay" style={[{ left: iconX(i), top: ICON_ROW_Y, borderRadius: ICON * 0.2246 }, a]}>
      <AppIconTile source={PLATFORM_ICONS[platform]} size={ICON} />
    </Animated.View>
  );
}

function posts(demo: Demo): Post[] {
  return [
    { video: demo.dumbbellVideo, creator: demo.dumbbell.creators[0]! },
    { video: demo.stretchVideo, creator: demo.stretch.creators[0]! },
  ];
}

export function FindSlide({ active, w, h, demo }: SlideProps) {
  const [reelIn, glint, i1, i2, i3, i4, swipe] = useValues(7) as SharedValue<number>[];
  const icons = [i1!, i2!, i3!, i4!];
  const beats: Beat[] = [
    [0, () => (arrive(reelIn!, MS.focal), travel(glint!, 1100))],
    // The apps land one per beat, left to right.
    ...[700, 820, 940, 1060].map((at, i): Beat => [at, () => snap(icons[i]!)]),
    [2400, () => travel(swipe!, MS.move)],
  ];
  const stage = useBeats(active, [reelIn!, glint!, ...icons, swipe!], beats, new Map([[glint!, 0]]));
  const reelA = useAnimatedStyle(() => riseIn(reelIn!, 24));
  return (
    <Scene w={w} h={h} opacity={stage}>
      <Animated.View className="absolute overflow-hidden rounded-[24px] shadow-overlay" style={[{ left: REEL.x, top: REEL.y }, reelA]}>
        <Reel width={REEL.w} posts={posts(demo)} playing={active} swipe={swipe} />
        <Glint p={glint!} width={REEL.w} />
      </Animated.View>
      {PLATFORMS.map((pl, i) => (
        <RowIcon key={pl} platform={pl} i={i} p={icons[i]!} />
      ))}
    </Scene>
  );
}

/* ───────────── 2. Share: Share on the post, pick wodstash in the share sheet, and the workout gets made ───────────── */

/** The share sheet, as iOS raises it over the post: the post's preview, then a row of apps. */
const SHEET = { x: 0, y: CH - 232, w: CW, h: 232 };
const TILE = 60;
/** Where each app sits in the sheet's row; wodstash is the second, as if the person had scrolled to it. */
const SLOT_X = [20, 108, 196, 284];
const OURS = 1;
const ROW_Y = 104;
const OUR_TILE = { x: SHEET.x + SLOT_X[OURS]!, y: SHEET.y + ROW_Y, w: TILE, h: TILE, r: TILE * 0.2246 };
/** What the wodstash tile opens into: the Save a workout screen at work. */
const PANEL = { x: 0, y: 24, w: CW, h: 480, r: 32 };

function ShareSheet({ demo, ring, tapOurs }: { demo: Demo; ring: SharedValue<number>; tapOurs: SharedValue<number> }) {
  const ringA = useAnimatedStyle(() => ({ opacity: ring.value, transform: [{ scale: interpolate(ring.value, [0, 1], [1.12, 1]) }] }));
  const ourA = usePressStyle(tapOurs, 0.06);
  return (
    <View className="absolute rounded-[32px] bg-surface shadow-overlay" style={{ left: SHEET.x, top: SHEET.y, width: SHEET.w, height: SHEET.h }}>
      <View className="mt-2 h-1 w-9 self-center rounded-full bg-muted/40" />
      {/* The post being shared. */}
      <View className="mx-5 mt-3 flex-row items-center gap-3">
        <Image source={demo.dumbbell.source?.thumbnailUrl ?? undefined} style={{ width: 48, height: 48, borderRadius: 12 }} contentFit="cover" />
        <View className="flex-1 gap-2">
          <AppText variant="label" className="font-semibold" numberOfLines={1}>
            {demo.dumbbell.creators[0]?.handle}
          </AppText>
          <View className="h-2 w-3/5 rounded-full bg-muted/30" />
        </View>
      </View>
      <View className="mx-5 mt-4 h-px bg-muted/20" />
      {SLOT_X.map((x, i) =>
        i === OURS ? (
          <View key={x} className="absolute items-center gap-2" style={{ left: x - 8, top: ROW_Y, width: TILE + 16 }}>
            <Animated.View style={ourA}>
              {/* The one lime thing on the slide: the ring that finds wodstash. */}
              <Animated.View className="absolute border-2 border-accent" style={[{ left: -6, top: -6, width: TILE + 12, height: TILE + 12, borderRadius: (TILE + 12) * 0.2246 + 2 }, ringA]} />
              <AppIconTile source={APP_ICON} size={TILE} />
            </Animated.View>
            <AppText variant="caption" className="text-foreground">
              wodstash
            </AppText>
          </View>
        ) : (
          // Other apps: placeholders, not anyone's real app.
          <View key={x} className="absolute items-center gap-2" style={{ left: x, top: ROW_Y, width: TILE }}>
            <View className="bg-muted/25" style={{ width: TILE, height: TILE, borderRadius: TILE * 0.2246, borderCurve: 'continuous' }} />
            <View className="mt-1 h-2 w-10 rounded-full bg-muted/30" />
          </View>
        ),
      )}
    </View>
  );
}

export function ShareSlide({ active, w, h, demo }: SlideProps) {
  const [reelIn, tapShare, sheet, ring, tapOurs, pressOurs, open] = useValues(7) as SharedValue<number>[];
  const [reached, setReached] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  useEffect(() => {
    if (!active) {
      setReached(0);
      setDoneCount(0);
    }
  }, [active]);
  const share = reelButton(REEL.w, 0);
  const beats: Beat[] = [
    [0, () => arrive(reelIn!, MS.enter)],
    [700, () => travel(tapShare!, 520)],
    // The sheet rises on the system's drawer curve.
    [820, () => (sheet!.value = withTiming(1, { duration: 560, easing: EASE_DRAWER }))],
    [1700, () => snap(ring!, 300)],
    [2300, () => (travel(tapOurs!, 520), press(pressOurs!))],
    // wodstash's tile opens into the screen that makes the workout; the post and the sheet fold away under it.
    [2460, () => (open!.value = withTiming(1, { duration: 640, easing: EASE_IN_OUT }))],
    [3000, () => setReached(1)],
    [3600, () => (setDoneCount(1), setReached(2))],
    [4200, () => (setDoneCount(2), setReached(3))],
    [4800, () => (setDoneCount(3), setReached(4))],
    // The workout is ready: the intro's one celebration.
    [5400, () => (setDoneCount(4), sound('done', 0.8))],
  ];
  const ends = new Map([
    [tapShare!, 0],
    [tapOurs!, 0],
    [pressOurs!, 0],
  ]);
  const stage = useBeats(active, [reelIn!, tapShare!, sheet!, ring!, tapOurs!, pressOurs!, open!], beats, ends);
  const behindA = useAnimatedStyle(() => ({ opacity: 1 - open!.value, transform: [{ scale: interpolate(open!.value, [0, 1], [1, 0.94]) }] }));
  const reelA = useAnimatedStyle(() => riseIn(reelIn!, 16));
  const sheetA = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - sheet!.value) * (SHEET.h + 48) }] }));
  // The tile grows into the panel: its frame moves from the tile's to the panel's.
  const panelA = useAnimatedStyle(() => {
    const t = open!.value;
    return {
      opacity: t > 0 ? 1 : 0,
      left: interpolate(t, [0, 1], [OUR_TILE.x, PANEL.x]),
      top: interpolate(t, [0, 1], [OUR_TILE.y, PANEL.y]),
      width: interpolate(t, [0, 1], [OUR_TILE.w, PANEL.w]),
      height: interpolate(t, [0, 1], [OUR_TILE.h, PANEL.h]),
      borderRadius: interpolate(t, [0, 1], [OUR_TILE.r, PANEL.r]),
    };
  });
  const iconA = useAnimatedStyle(() => ({ opacity: interpolate(open!.value, [0, 0.35], [1, 0], 'clamp') }));
  const workA = useAnimatedStyle(() => ({ opacity: interpolate(open!.value, [0.55, 1], [0, 1], 'clamp') }));
  return (
    <Scene w={w} h={h} opacity={stage}>
      <Animated.View className="absolute inset-0" style={behindA}>
        <Animated.View className="absolute overflow-hidden rounded-[24px] shadow-overlay" style={[{ left: REEL.x, top: REEL.y }, reelA]}>
          <Reel width={REEL.w} posts={posts(demo)} playing={active} />
        </Animated.View>
        <TapRipple p={tapShare!} x={REEL.x + share.x} y={REEL.y + share.y} light />
        <Animated.View className="absolute inset-0" style={sheetA}>
          <ShareSheet demo={demo} ring={ring!} tapOurs={pressOurs!} />
          <TapRipple p={tapOurs!} x={OUR_TILE.x + TILE / 2} y={OUR_TILE.y + TILE / 2} light />
        </Animated.View>
      </Animated.View>
      <Animated.View className="absolute overflow-hidden border border-border bg-background shadow-overlay" style={panelA}>
        <Animated.View className="absolute inset-0" style={iconA}>
          <Image source={APP_ICON} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        </Animated.View>
        <Animated.View className="absolute inset-0 items-center justify-center px-5" style={workA}>
          {reached > 0 ? <BuildingProgress stage={doneCount >= STAGES.length ? 'done' : (STAGES[reached - 1] ?? 'queued')} /> : null}
        </Animated.View>
      </Animated.View>
    </Scene>
  );
}

/* ───────────── 3. It becomes a workout: its card on Home, then the clip of every move ───────────── */

export function WorkoutSlide({ active, w, h, demo }: SlideProps) {
  const [cardIn, cardGlint, rowIn, rowGlint, swipe] = useValues(5) as SharedValue<number>[];
  const [playing, setPlaying] = useState<string | null>(null);
  const [cardH, setCardH] = useState(256);
  const workout = demo.dumbbell;
  const block = workout.blocks[0]!;
  const carouselRef = useAnimatedRef<Animated.ScrollView>();
  // The carousel's card width for this width (as ExerciseCarousel works it out), plus its gap.
  const step = grid(Math.min(CW * 0.52, 260)) + 12;
  useAnimatedReaction(
    () => swipe!.value * step,
    (x) => scrollTo(carouselRef, x, 0, false),
  );
  useEffect(() => {
    if (!active) setPlaying(null);
  }, [active]);
  const beats: Beat[] = [
    [0, () => (arrive(cardIn!, MS.focal), travel(cardGlint!, 1100))],
    // Its moves come out of it, each with its own clip.
    [900, () => (arrive(rowIn!, MS.focal), travel(rowGlint!, 1100))],
    [1900, () => setPlaying(exKey(block, block.exercises[0]!))],
    [3700, () => (swipe!.value = withTiming(1, { duration: 620, easing: EASE_DRAWER }))],
    [4200, () => setPlaying(exKey(block, block.exercises[1]!))],
  ];
  const stage = useBeats(active, [cardIn!, cardGlint!, rowIn!, rowGlint!, swipe!], beats, new Map([[cardGlint!, 0], [rowGlint!, 0]]));
  const cardA = useAnimatedStyle(() => riseIn(cardIn!, 24));
  const rowA = useAnimatedStyle(() => ({ opacity: interpolate(rowIn!.value, [0, 0.4], [0, 1], 'clamp'), transform: [{ translateY: (1 - rowIn!.value) * -24 }] }));
  const rowTop = Math.min(cardH + 16, CH - 280);
  return (
    <Scene w={w} h={h} opacity={stage}>
      <Animated.View className="absolute inset-x-0 top-0 overflow-hidden rounded-[32px]" style={cardA} onLayout={(e: LayoutChangeEvent) => setCardH(Math.round(e.nativeEvent.layout.height))}>
        <WorkoutCard workout={workout} active={active} onPress={noop} onPlay={noop} onRetry={noop} onRemove={noop} />
        <Glint p={cardGlint!} width={CW} />
      </Animated.View>
      <Animated.View className="absolute overflow-hidden" style={[{ top: rowTop, left: -20, width: CW + 40 }, rowA]}>
        <ExerciseCarousel
          workout={workout}
          block={block}
          playing={playing}
          onPlaying={noop}
          onInfo={noop}
          onTrim={noop}
          viewportWidth={CW}
          scrollRef={carouselRef}
          stills={demo.stills[block.id]}
        />
        <Glint p={rowGlint!} width={CW + 40} />
      </Animated.View>
    </Scene>
  );
}

/* ───────────── 4. Press play: the player, a swipe to the big timer, the camera leans in as the coach counts 3 to 1 ───────────── */

/** The scene joins the rest before Curl Hold with 6 s left; Samantha counts the last 3 and says "go" as the move starts. */
const JOIN_LEFT = 6;
/** Workout time already on the clock when the scene joins (two moves in). */
const ELAPSED_SEC = 84;
/** How far the camera leans in on the timer, and the point it leans towards (the ring's centre, in screen points). */
const PUSH = 1.22;
const RING_Y = 300;

export function PlayerSlide({ active, w, h, demo }: SlideProps) {
  const [panelIn, glint, push] = useValues(3) as SharedValue<number>[];
  const workout = demo.dumbbell;
  const steps = useMemo(() => buildSequence(workout), [workout]);
  const exercise = workout.blocks[0]!.exercises[2]!;
  const moveIx = Math.max(
    1,
    steps.findIndex((s) => s.kind === 'work' && s.exercise.id === exercise.id),
  );
  const restIx = moveIx - 1;
  const restSec = steps[restIx]?.durationSec ?? 20;
  const moveSec = steps[moveIx]?.durationSec ?? 30;
  // The clock: the rest joined with 6 s left, then the timed move.
  const [t0, setT0] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [view, setView] = useState(0);
  useEffect(() => {
    if (!active) {
      setT0(null);
      setView(0);
      return;
    }
    const start = Date.now();
    setT0(start);
    setNow(start);
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [active]);
  const restEnds = (t0 ?? 0) + JOIN_LEFT * 1000;
  const resting = t0 == null || now < restEnds;
  const remaining = t0 == null ? JOIN_LEFT : resting ? Math.max(0, (restEnds - now) / 1000) : Math.max(0, moveSec - (now - restEnds) / 1000);
  const index = resting ? restIx : moveIx;
  // The app's own player screen, fed the moment the scene shows (a rest, then the move it leads into).
  const p: PlayerControls = {
    steps,
    index,
    step: steps[index],
    phase: 'running',
    paused: !active,
    remaining,
    phaseTotal: resting ? restSec : moveSec,
    timerEndsAt: t0 == null ? null : resting ? restEnds : restEnds + moveSec * 1000,
    timerRev: (t0 ?? 0) + (resting ? 0 : 1),
    repElapsed: 0,
    elapsed: ELAPSED_SEC + (t0 == null ? 0 : (now - t0) / 1000),
    workDone: 2,
    next: noop,
    prev: noop,
    togglePause: noop,
    addTime: noop,
    goNow: noop,
  };

  const beats: Beat[] = [
    [0, () => (arrive(panelIn!, MS.focal), travel(glint!, 1200))],
    // Two views of one move: the coach's clip, then a swipe to the big timer.
    [1900, () => setView(1)],
    // The camera leans in on the ring for the count: the moment that matters.
    [2500, () => (push!.value = withTiming(1, { duration: 1400, easing: EASE_OUT }))],
    // Samantha counts 3, 2, 1 (her 5-to-1 take from "three"), then says "go" as the move begins. No bleeps under her.
    [(JOIN_LEFT - 3) * 1000, () => sound('count', 1, 2)],
    [JOIN_LEFT * 1000, () => sound('sayGo')],
  ];
  const stage = useBeats(active, [panelIn!, glint!, push!], beats, new Map([[glint!, 0], [push!, 0]]));
  const panelA = useAnimatedStyle(() => {
    const k = interpolate(push!.value, [0, 1], [1, PUSH]);
    return {
      ...riseIn(panelIn!, 24),
      // Scale about the ring, not the screen's middle.
      transform: [{ translateY: (1 - panelIn!.value) * 24 + (SCREEN_H / 2 - RING_Y) * (k - 1) }, { scale: k }],
    };
  });
  return (
    <Scene w={w} h={h} opacity={stage} dw={SCREEN_W} dh={SCREEN_H}>
      <Animated.View style={panelA}>
        <ScreenPanel>
          <PlayerView workout={workout} p={p} width={SCREEN_W} height={SCREEN_H} showVideo onEnd={noop} onHowTo={noop} view={view} />
          <Glint p={glint!} width={SCREEN_W} />
        </ScreenPanel>
      </Animated.View>
    </Scene>
  );
}

/* ───────────── 5. Mix and match: pick three coaches' workouts, merge, and they snap into one session ───────────── */

/** Merge's list is tall (its how-to line, the picks, three tiles), so this scene's canvas is too. */
const MERGE_H = 680;

export function MergeSlide({ active, w, h, demo }: SlideProps) {
  const [listIn, btnIn, tapBtn, btn, merge, cardGlint] = useValues(6) as SharedValue<number>[];
  const [order, setOrder] = useState<string[]>([]);
  const parts = useMemo(() => [demo.warmup, demo.dumbbell, demo.stretch], [demo]);
  useEffect(() => {
    if (!active) setOrder([]);
  }, [active]);
  // Picks come a little quicker each time (the person knows what they want).
  const beats: Beat[] = [
    [0, () => arrive(listIn!, MS.focal)],
    ...[800, 1200, 1500].map((at, i): Beat => [at, () => setOrder(parts.slice(0, i + 1).map((p) => p.id))]),
    [1200, () => arrive(btnIn!, MS.enter)],
    [2300, () => (travel(tapBtn!, 520), press(btn!))],
    // The three fold into one: the list leaves upwards as the merged session rises into its place.
    [2500, () => (merge!.value = withTiming(1, { duration: 640, easing: EASE_IN_OUT }))],
    [2900, () => travel(cardGlint!, 1100)],
  ];
  const ends = new Map([
    [tapBtn!, 0],
    [btn!, 0],
    [cardGlint!, 0],
  ]);
  const stage = useBeats(active, [listIn!, btnIn!, tapBtn!, btn!, merge!, cardGlint!], beats, ends);
  const btnA = usePressStyle(btn!);
  const total = parts.filter((p) => order.includes(p.id)).reduce((s, p) => s + workoutMinutes(p), 0);
  const listA = useAnimatedStyle(() => ({
    opacity: interpolate(listIn!.value, [0, 0.4], [0, 1], 'clamp') * (1 - merge!.value),
    transform: [{ translateY: (1 - listIn!.value) * 24 - merge!.value * 40 }, { scale: 1 - merge!.value * 0.06 }],
  }));
  const barA = useAnimatedStyle(() => ({ opacity: btnIn!.value * (1 - merge!.value), transform: [{ translateY: (1 - btnIn!.value) * 16 }] }));
  const mergedA = useAnimatedStyle(() => ({ opacity: interpolate(merge!.value, [0.4, 1], [0, 1], 'clamp'), transform: [{ translateY: (1 - merge!.value) * 48 }] }));
  return (
    <Scene w={w} h={h} opacity={stage} dh={MERGE_H}>
      <Animated.View className="absolute inset-x-0 top-0 gap-3" style={listA}>
        <MergeList workouts={parts} order={order} onToggle={noop} entering={false} />
      </Animated.View>
      <Animated.View className="absolute inset-x-0 bottom-0" style={barA}>
        <Animated.View style={btnA}>
          <ActionButton icon={Check} label={order.length < 2 ? 'Pick at least 2' : `Merge ${order.length} workouts · ${total} min`} isDisabled={order.length < 2} onPress={noop} />
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
            <View className="size-12">
              <TapRipple p={tapBtn!} x={24} y={24} />
            </View>
          </View>
        </Animated.View>
      </Animated.View>
      <Animated.View className="absolute inset-x-0 overflow-hidden rounded-[32px]" style={[{ top: (MERGE_H - 256) / 2 }, mergedA]}>
        <WorkoutCard workout={demo.merged} active={false} onPress={noop} onPlay={noop} onRetry={noop} onRemove={noop} />
        <Glint p={cardGlint!} width={CW} />
      </Animated.View>
    </Scene>
  );
}

/* ───────────── 6. Support the creators: the workout page's header, with the coach lit up ───────────── */

/** The top of the workout page, shown on its own. */
const HERO = { x: 0, y: 62, w: SCREEN_W, h: 296 };
const HERO_CANVAS_H = 420;
/** The coach's row on that header (avatar, name and handle), in the header's points. */
const COACH = { x: 12, y: 224, w: 200, h: 48 };

export function FollowSlide({ active, w, h, demo }: SlideProps) {
  const [heroIn, glint, light, tap, pressRow] = useValues(5) as SharedValue<number>[];
  const workout = demo.dumbbell;
  const beats: Beat[] = [
    [0, () => (arrive(heroIn!, MS.focal), travel(glint!, 1100))],
    // The rest of the header dims; the coach stays lit, and the lime ring finds them.
    [1200, () => (light!.value = withTiming(1, { duration: 480, easing: EASE_OUT }))],
    [2200, () => (travel(tap!, 520), press(pressRow!))],
  ];
  const ends = new Map([
    [glint!, 0],
    [tap!, 0],
    [pressRow!, 0],
  ]);
  const stage = useBeats(active, [heroIn!, glint!, light!, tap!, pressRow!], beats, ends);
  const heroA = useAnimatedStyle(() => riseIn(heroIn!, 24));
  const dimA = useAnimatedStyle(() => ({ opacity: light!.value * 0.55 }));
  const ringA = useAnimatedStyle(() => ({ opacity: light!.value, transform: [{ scale: interpolate(light!.value, [0, 1], [1.06, 1]) - pressRow!.value * 0.03 }] }));
  // The dim is four panes around the coach's row, so the row itself stays at full light.
  const dims = [
    { left: 0, top: 0, width: HERO.w, height: COACH.y },
    { left: 0, top: COACH.y + COACH.h, width: HERO.w, height: HERO.h - COACH.y - COACH.h },
    { left: 0, top: COACH.y, width: COACH.x, height: COACH.h },
    { left: COACH.x + COACH.w, top: COACH.y, width: HERO.w - COACH.x - COACH.w, height: COACH.h },
  ];
  return (
    <Scene w={w} h={h} opacity={stage} dw={SCREEN_W} dh={HERO_CANVAS_H}>
      <Animated.View className="absolute overflow-hidden rounded-[36px]" style={[{ left: HERO.x, top: HERO.y, width: HERO.w, height: HERO.h }, heroA]}>
        <WorkoutPageContent
          workout={workout}
          top={INSETS.top - 39}
          playing={null}
          onPlaying={noop}
          onInfo={noop}
          onTrim={noop}
          onBack={noop}
          onMore={noop}
          onTray={noop}
          viewportWidth={SCREEN_W}
          stills={demo.stills}
        />
        {dims.map((d, i) => (
          <Animated.View key={i} className="absolute bg-black" style={[d, dimA]} />
        ))}
        <Animated.View className="absolute rounded-full border-2 border-accent" style={[{ left: COACH.x, top: COACH.y, width: COACH.w, height: COACH.h }, ringA]} />
        <TapRipple p={tap!} x={COACH.x + 28} y={COACH.y + COACH.h / 2} light />
        <Glint p={glint!} width={HERO.w} />
      </Animated.View>
    </Scene>
  );
}
