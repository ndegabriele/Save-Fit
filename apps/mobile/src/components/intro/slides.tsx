import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { interpolate, scrollTo, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { ImportProgress } from '@/components/import/import-progress';
import { STAGES } from '@/components/import/save-form';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { AccountRow } from '@/components/account/account-row';
import { FloatingTabBar } from '@/components/home/floating-tab-bar';
import { Icon } from '@/components/ui/icon';
import { Check, Coins, Heart, Microphone, Timer, Vibrate, Video, X } from '@/components/ui/icons';
import { NavRow } from '@/components/ui/nav-row';
import { Section } from '@/components/ui/section';
import { SettingsList, SettingsRow } from '@/components/ui/settings-list';
import { Stepper } from '@/components/ui/stepper';
import { SwitchRow } from '@/components/ui/switch-row';
import { ModalHeader } from '@/components/ui/modal-header';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { exKey } from '@/components/workout/exercise-carousel';
import { MergeList } from '@/components/workout/merge-list';
import { PlayerView, type PlayerControls } from '@/components/workout/player-view';
import { StartCountdown } from '@/components/workout/start-countdown';
import { WorkoutPageBar, WorkoutPageContent } from '@/components/workout/workout-page';
import { grid } from '@/lib/grid';
import { buildSequence, workoutMinutes } from '@/lib/sequence';
import { toHex, useColor } from '@/lib/theme';
import type { Workout } from '@/lib/types';
import { arrive, GLIDE, MS, press, sound, travel, useBeats, type Beat } from './beats';
import { APP_ICON, PLATFORM_ICONS, PLATFORMS, type Demo, type Platform } from './demo';
import { DarkApp, INSETS, Push, SCREEN_H, SCREEN_RADIUS, SCREEN_W, ScreenPanel } from './phone';
import { Reel, reelButton, reelHeight, TapRipple, type Post } from './parts';

/**
 * The intro's six scenes, in the "dark keynote" style Nick picked (2026-12-12): one subject per
 * slide on a still stage, a soft band of light across each thing as it arrives, one lime element
 * per slide, and one thing opening into the next. Screens are the app's real screens at their real
 * size (393 × 852 pt with the iPhone's insets), shown without a phone around them and scaled as one
 * picture. Every move is unhurried and eases the same way. Sound only where it means something:
 * the done chime when the shared workout is ready, and the coach counting into a move.
 */
export interface SlideProps {
  active: boolean;
  /** The stage's size (the tile the scene plays on). */
  w: number;
  h: number;
  demo: Demo;
}

/** Scenes that aren't a full screen (the social post, the share sheet) are laid out on this canvas, in points. */
const CW = 352;
const CH = 560;
const PAD = 16;
const noop = () => {};

function useValues(n: number) {
  // A fixed number of hooks per slide (n never changes for a slide).
  const vs: SharedValue<number>[] = [];
  // eslint-disable-next-line react-hooks/rules-of-hooks
  for (let i = 0; i < n; i++) vs.push(useSharedValue(0));
  return vs;
}

/** Where a `dw` × `dh` picture sits when scaled to fit the stage (never above its real size). */
function fitRect(w: number, h: number, dw: number, dh: number) {
  const k = Math.min(1, (w - PAD * 2) / dw, (h - PAD * 2) / dh);
  return { k, x: (w - dw * k) / 2, y: (h - dh * k) / 2, w: dw * k, h: dh * k };
}

/** A picture laid out at `dw` × `dh` points, scaled as one to fit the stage and centred on it. */
function Fitted({ w, h, dw, dh, children }: { w: number; h: number; dw: number; dh: number; children: React.ReactNode }) {
  const { k } = fitRect(w, h, dw, dh);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: dw, height: dh, left: (w - dw) / 2, top: (h - dh) / 2, transform: [{ scale: k }] }}>
      {children}
    </View>
  );
}

/** The scene, in the app's dark theme. Reduce Motion fades the finished picture in. */
function Scene({ opacity, children }: { opacity: SharedValue<number>; children: React.ReactNode }) {
  const a = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View pointerEvents="none" style={[{ flex: 1 }, a]}>
      <DarkApp>{children}</DarkApp>
    </Animated.View>
  );
}

/** An arrival: a fade and a short rise. */
const riseIn = (p: SharedValue<number>, dy = 24) => {
  'worklet';
  return { opacity: interpolate(p.value, [0, 0.5], [0, 1], 'clamp'), transform: [{ translateY: (1 - p.value) * dy }] };
};

/** A press on something: a slight give, then back. */
function usePressStyle(p: SharedValue<number>, depth = 0.03) {
  return useAnimatedStyle(() => ({ transform: [{ scale: 1 - p.value * depth }] }));
}

/** One of the app's screens on the stage: it rises in. */
function ScreenScene({ w, h, opacity, inP, children }: { w: number; h: number; opacity: SharedValue<number>; inP: SharedValue<number>; children: React.ReactNode }) {
  const a = useAnimatedStyle(() => riseIn(inP));
  return (
    <Scene opacity={opacity}>
      <Fitted w={w} h={h} dw={SCREEN_W} dh={SCREEN_H}>
        <Animated.View style={a}>
          <ScreenPanel>
            {children}
                      </ScreenPanel>
        </Animated.View>
      </Fitted>
    </Scene>
  );
}

/** A social app's icon (placeholder art for now), clipped to the home-screen squircle. */
function AppIconTile({ source, size }: { source: number; size: number }) {
  return (
    <View className="overflow-hidden bg-white" style={{ width: size, height: size, borderRadius: size * 0.2246, borderCurve: 'continuous' }}>
      <Image source={source} style={{ width: size, height: size }} contentFit="cover" />
    </View>
  );
}

/* ───────────── The workout page, as the app shows it, scrolled and swiped by the scene ───────────── */

/**
 * The workout page (hero, numbers, equipment, then each part's carousel of clips) with its Start bar.
 * `scroll` moves it down (0→1 of `scrollTo` of the way), `swipe` slides the first carousel by cards,
 * `playing` is the move whose clip plays.
 */
function IntroWorkoutPage({
  workout,
  stills,
  scroll,
  swipe,
  scrollTo: upTo = 1,
  playing = null,
}: {
  workout: Workout;
  stills: Record<string, (string | null)[]>;
  scroll: SharedValue<number>;
  swipe?: SharedValue<number>;
  scrollTo?: number;
  playing?: string | null;
}) {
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
  const bg = toHex(useColor('background'));
  const edgeA = useAnimatedStyle(() => ({ opacity: interpolate(scroll.value * maxY.value * upTo, [0, 24], [0, 1], 'clamp') }));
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
        contentContainerStyle={{ paddingBottom: INSETS.bottom + 120 }}
        onContentSizeChange={(_, ch) => (maxY.value = Math.max(0, ch - SCREEN_H))}
      >
        <WorkoutPageContent
          workout={workout}
          top={INSETS.top}
          playing={playing}
          onPlaying={noop}
          onInfo={noop}
          onTrim={noop}
          onBack={noop}
          onMore={noop}
          onTray={noop}
          viewportWidth={SCREEN_W}
          carouselRef={carouselRef}
          stills={stills}
        />
      </Animated.ScrollView>
      {/* iOS blurs what scrolls up under the status bar (its scroll edge effect); a soft fade stands in for it. */}
      <Animated.View pointerEvents="none" className="absolute inset-x-0 top-0" style={[{ height: INSETS.top + 16 }, edgeA]}>
        <LinearGradient colors={[bg, `${bg}D9`, `${bg}00`]} locations={[0, 0.6, 1]} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <WorkoutPageBar workout={workout} onEdit={noop} onStart={noop} />
    </View>
  );
}

/* ───────────── 1. Find: a coach's reel, and the four apps it can come from ───────────── */

const REEL_W = 228;
const ICON = 48;
const ICON_GAP = 16;
/** The reel and the row of apps under it, centred on the canvas as one group. */
const REEL = { x: (CW - REEL_W) / 2, y: (CH - (reelHeight(REEL_W) + 28 + ICON)) / 2, w: REEL_W, h: reelHeight(REEL_W) };
const ICON_ROW_Y = REEL.y + REEL.h + 28;
const iconX = (i: number) => (CW - (PLATFORMS.length * ICON + (PLATFORMS.length - 1) * ICON_GAP)) / 2 + i * (ICON + ICON_GAP);

function RowIcon({ platform, i, p }: { platform: Platform; i: number; p: SharedValue<number> }) {
  const a = useAnimatedStyle(() => riseIn(p, 16));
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
  const [reelIn, i1, i2, i3, i4, swipe] = useValues(6) as SharedValue<number>[];
  const icons = [i1!, i2!, i3!, i4!];
  const beats: Beat[] = [
    [0, () => (arrive(reelIn!, MS.focal))],
    // The apps arrive one after another, left to right, at an even pace.
    ...[900, 1100, 1300, 1500].map((at, i): Beat => [at, () => arrive(icons[i]!, MS.enter)]),
    [3400, () => travel(swipe!, MS.move)],
  ];
  const stage = useBeats(active, [reelIn!, ...icons, swipe!], beats);
  const reelA = useAnimatedStyle(() => riseIn(reelIn!));
  return (
    <Scene opacity={stage}>
      <Fitted w={w} h={h} dw={CW} dh={CH}>
        <Animated.View className="absolute overflow-hidden rounded-[24px] shadow-overlay" style={[{ left: REEL.x, top: REEL.y }, reelA]}>
          <Reel width={REEL.w} posts={posts(demo)} playing={active} swipe={swipe} />
                  </Animated.View>
        {PLATFORMS.map((pl, i) => (
          <RowIcon key={pl} platform={pl} i={i} p={icons[i]!} />
        ))}
      </Fitted>
    </Scene>
  );
}

/* ───────────── 2. Share: Share on the post, pick wodstash in the share sheet, and the Save a workout screen makes it ───────────── */

/** The share sheet, as iOS raises it over the post: the post's preview, then a row of apps. */
const SHEET = { x: 0, y: CH - 232, w: CW, h: 232 };
const TILE = 60;
/** Where each app sits in the sheet's row; wodstash is the second, as if the person had scrolled to it. */
const SLOT_X = [20, 108, 196, 284];
const OURS = 1;
const ROW_Y = 104;
const OUR_TILE = { x: SHEET.x + SLOT_X[OURS]!, y: SHEET.y + ROW_Y };

function ShareSheet({ demo, ring, tapOurs }: { demo: Demo; ring: SharedValue<number>; tapOurs: SharedValue<number> }) {
  const ringA = useAnimatedStyle(() => ({ opacity: ring.value, transform: [{ scale: interpolate(ring.value, [0, 1], [1.08, 1]) }] }));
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
    [1100, () => travel(tapShare!, 600)],
    // The sheet rises on the system's drawer curve.
    [1300, () => travel(sheet!, MS.move)],
    [2700, () => arrive(ring!, 700)],
    [3600, () => (travel(tapOurs!, 600), press(pressOurs!))],
    // wodstash's tile opens into the Save a workout screen; the post and the sheet fold away under it.
    [3800, () => travel(open!, MS.move)],
    [4500, () => setReached(1)],
    [5300, () => (setDoneCount(1), setReached(2))],
    [6100, () => (setDoneCount(2), setReached(3))],
    [6900, () => (setDoneCount(3), setReached(4))],
    // The workout is ready: the intro's one celebration.
    [7700, () => (setDoneCount(4), sound('done', 0.8))],
  ];
  const ends = new Map([
    [tapShare!, 0],
    [tapOurs!, 0],
    [pressOurs!, 0],
  ]);
  const stage = useBeats(active, [reelIn!, tapShare!, sheet!, ring!, tapOurs!, pressOurs!, open!], beats, ends);
  // The tile, on the stage, and the screen it opens into.
  const A = fitRect(w, h, CW, CH);
  const B = fitRect(w, h, SCREEN_W, SCREEN_H);
  const from = { x: A.x + OUR_TILE.x * A.k, y: A.y + OUR_TILE.y * A.k, s: TILE * A.k };
  const behindA = useAnimatedStyle(() => ({ opacity: 1 - open!.value, transform: [{ scale: interpolate(open!.value, [0, 1], [1, 0.94]) }] }));
  const reelA = useAnimatedStyle(() => riseIn(reelIn!, 16));
  const sheetA = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - sheet!.value) * (SHEET.h + 48) }] }));
  // The tile grows into the screen: its frame moves from the tile's to the screen's.
  const frameA = useAnimatedStyle(() => {
    const t = open!.value;
    return {
      opacity: t > 0 ? 1 : 0,
      left: interpolate(t, [0, 1], [from.x, B.x]),
      top: interpolate(t, [0, 1], [from.y, B.y]),
      width: interpolate(t, [0, 1], [from.s, B.w]),
      height: interpolate(t, [0, 1], [from.s, B.h]),
      borderRadius: interpolate(t, [0, 1], [from.s * 0.2246, SCREEN_RADIUS * B.k]),
    };
  });
  const iconA = useAnimatedStyle(() => ({ opacity: interpolate(open!.value, [0, 0.4], [1, 0], 'clamp') }));
  const screenA = useAnimatedStyle(() => ({ opacity: interpolate(open!.value, [0.6, 1], [0, 1], 'clamp') }));
  return (
    <Scene opacity={stage}>
      <Animated.View style={[StyleSheet.absoluteFill, behindA]}>
        <Fitted w={w} h={h} dw={CW} dh={CH}>
          <Animated.View className="absolute overflow-hidden rounded-[24px] shadow-overlay" style={[{ left: REEL.x, top: REEL.y }, reelA]}>
            <Reel width={REEL.w} posts={posts(demo)} playing={active} />
          </Animated.View>
          <TapRipple p={tapShare!} x={REEL.x + share.x} y={REEL.y + share.y} light />
          <Animated.View className="absolute inset-0" style={sheetA}>
            <ShareSheet demo={demo} ring={ring!} tapOurs={pressOurs!} />
            <TapRipple p={tapOurs!} x={OUR_TILE.x + TILE / 2} y={OUR_TILE.y + TILE / 2} light />
          </Animated.View>
        </Fitted>
      </Animated.View>
      <Animated.View className="absolute overflow-hidden border-2 border-accent bg-background" style={frameA}>
        <Animated.View style={[StyleSheet.absoluteFill, iconA]}>
          <Image source={APP_ICON} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        </Animated.View>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, screenA]}>
        <Fitted w={w} h={h} dw={SCREEN_W} dh={SCREEN_H}>
          {/* The Save a workout screen as a shared link opens it: already making the workout. */}
          <ScreenPanel>
            <View className="flex-1 pt-8">
              <View className="flex-row justify-end px-5 pb-3">
                <RoundButton icon={X} label="Close" tone="ghost" size={40} />
              </View>
              <View className="flex-1" style={{ paddingBottom: INSETS.bottom }}>
                <ImportProgress stage={doneCount >= STAGES.length ? 'done' : (STAGES[Math.max(0, reached - 1)] ?? 'queued')} onDone={noop} onLibrary={noop} />
              </View>
            </View>
          </ScreenPanel>
        </Fitted>
      </Animated.View>
    </Scene>
  );
}

/* ───────────── 3. It becomes a workout: the workout page, down to its moves, and their clips playing ───────────── */

export function WorkoutSlide({ active, w, h, demo }: SlideProps) {
  const [screenIn, scroll, swipe] = useValues(3) as SharedValue<number>[];
  const [playing, setPlaying] = useState<string | null>(null);
  const block = demo.dumbbell.blocks[0]!;
  useEffect(() => {
    if (!active) setPlaying(null);
  }, [active]);
  const beats: Beat[] = [
    [0, () => (arrive(screenIn!, MS.focal))],
    // A slow, even scroll from the header down to the moves.
    [1800, () => travel(scroll!, MS.scroll)],
    // The first move's clip plays, then a swipe to the next one, which plays in turn.
    [4400, () => setPlaying(exKey(block, block.exercises[0]!))],
    [6800, () => travel(swipe!, MS.move)],
    [7400, () => setPlaying(exKey(block, block.exercises[1]!))],
  ];
  const stage = useBeats(active, [screenIn!, scroll!, swipe!], beats);
  return (
    <ScreenScene w={w} h={h} opacity={stage} inP={screenIn!}>
      <IntroWorkoutPage workout={demo.dumbbell} stills={demo.stills} scroll={scroll!} swipe={swipe} scrollTo={0.72} playing={playing} />
    </ScreenScene>
  );
}

/* ───────────── 4. Press play: the get-ready countdown, the first move in clip view, then a swipe to the big view ───────────── */

/** The start countdown, as long as the app's (5 s), with Samantha counting it down from five. */
const START_SEC = 5;

export function PlayerSlide({ active, w, h, demo }: SlideProps) {
  const [screenIn, started] = useValues(2) as SharedValue<number>[];
  const workout = demo.dumbbell;
  const steps = useMemo(() => buildSequence(workout), [workout]);
  const firstIx = Math.max(0, steps.findIndex((s) => s.kind === 'work'));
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
  const goAt = (t0 ?? 0) + START_SEC * 1000;
  const counting = t0 == null || now < goAt;
  const sinceGo = t0 == null ? 0 : Math.max(0, (now - goAt) / 1000);
  // The app's own screens, fed the moment the scene shows: the start countdown, then the first move.
  const p: PlayerControls = {
    steps,
    index: firstIx,
    step: steps[firstIx],
    phase: counting ? 'intro' : 'running',
    paused: !active,
    remaining: counting ? (t0 == null ? START_SEC : Math.max(0, (goAt - now) / 1000)) : 0,
    phaseTotal: counting ? START_SEC : 0,
    timerEndsAt: t0 == null ? null : counting ? goAt : null,
    timerRev: t0 ?? 0,
    intervalLeft: null,
    partClock: null,
    lap: 1,
    repElapsed: sinceGo,
    elapsed: sinceGo,
    workDone: 0,
    workSkipped: 0,
    doneSteps: new Set(),
    extraLaps: new Map(),
    next: noop,
    skip: noop,
    prev: noop,
    togglePause: noop,
    addTime: noop,
    goNow: noop,
  };

  const beats: Beat[] = [
    [0, () => (arrive(screenIn!, MS.focal), sound('count'))],
    // "Go": the countdown gives way to the first move, its coach's clip playing.
    [START_SEC * 1000, () => (sound('sayGo'), arrive(started!, 700))],
    // Then a swipe to the other view of the same move: its number, big.
    [START_SEC * 1000 + 3400, () => setView(1)],
  ];
  const stage = useBeats(active, [screenIn!, started!], beats);
  const countA = useAnimatedStyle(() => ({ opacity: 1 - started!.value }));
  const playA = useAnimatedStyle(() => ({ opacity: started!.value }));
  return (
    <ScreenScene w={w} h={h} opacity={stage} inP={screenIn!}>
      <Animated.View style={[StyleSheet.absoluteFill, playA]}>
        <PlayerView workout={workout} p={p} width={SCREEN_W} height={SCREEN_H} showVideo onEnd={noop} onHowTo={noop} view={view} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, countA]} pointerEvents="none">
        <StartCountdown workout={workout} p={p} onExit={noop} width={SCREEN_W} />
      </Animated.View>
    </ScreenScene>
  );
}

/* ───────────── 5. Just say next: Voice commands on in Settings, then "next" skips a move mid-workout ───────────── */

/** The Voice commands switch in Settings (its centre, in screen points). */
const VOICE_SWITCH = { x: 329, y: 609 };

/** The top of the Settings tab, as the app draws it: the account, then During workouts. */
function IntroSettings({ voiceOn, press: pressP }: { voiceOn: boolean; press: SharedValue<number> }) {
  const pressA = usePressStyle(pressP, 0.02);
  return (
    <View className="flex-1 bg-background" style={{ paddingTop: INSETS.top }}>
      <View className="gap-8 px-5 pt-4">
        <AppText variant="hero">Settings</AppText>
        <SettingsList>
          <AccountRow />
          <NavRow icon={Coins} title="Plan" description="Your plan and purchases" onPress={noop} />
        </SettingsList>
        <Section title="During workouts">
          <SettingsList footer="The countdown gives you time to get ready before each timed move.">
            <SettingsRow icon={Timer} title="Countdown" right={<Stepper compact label="seconds" format={(v) => `${v} s`} value={5} min={0} max={15} onChange={noop} className="-mr-1" />} />
            <SwitchRow icon={Video} title="Coach video" description="Loops each move’s clip" value onChange={noop} />
            <SwitchRow icon={Vibrate} title="Haptics" description="A tap on each transition" value onChange={noop} />
            <Animated.View style={pressA}>
              <SwitchRow icon={Microphone} title="Voice commands" description="Say play, pause, next or previous" value={voiceOn} onChange={noop} />
            </Animated.View>
            <SwitchRow icon={Heart} title="Save to Apple Health" description="Logs each finished workout" value={false} onChange={noop} />
          </SettingsList>
        </Section>
      </View>
      <FloatingTabBar current="settings" onTab={noop} onSave={noop} />
    </View>
  );
}

/** What the person says, shown as it's heard: a mic and the word. */
function Heard({ p, word }: { p: SharedValue<number>; word: string }) {
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 12 }] }));
  return (
    <Animated.View pointerEvents="none" className="absolute inset-x-0 items-center" style={[{ top: 96 }, a]}>
      <View className="flex-row items-center gap-3 rounded-full bg-surface px-6 py-3 shadow-overlay">
        <Icon icon={Microphone} size={24} color="accent" />
        <AppText variant="title">“{word}”</AppText>
      </View>
    </Animated.View>
  );
}

/** The player joins Curl Hold with this many seconds left; "next" then skips to the rest after it. */
const HOLD_LEFT = 16;

export function VoiceSlide({ active, w, h, demo }: SlideProps) {
  const [screenIn, tap, pressRow, push, heard] = useValues(5) as SharedValue<number>[];
  const [voiceOn, setVoiceOn] = useState(false);
  const workout = demo.dumbbell;
  const steps = useMemo(() => buildSequence(workout), [workout]);
  const holdIx = Math.max(
    0,
    steps.findIndex((s) => s.kind === 'work' && s.exercise.id === workout.blocks[0]!.exercises[2]!.id),
  );
  const restIx = Math.min(steps.length - 1, holdIx + 1);
  const holdSec = steps[holdIx]?.durationSec ?? 30;
  const restSec = steps[restIx]?.durationSec ?? 20;
  // The clock: the player opens on Curl Hold; "next" moves it to the rest.
  const [t0, setT0] = useState<number | null>(null);
  const [skippedAt, setSkippedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) {
      setVoiceOn(false);
      setT0(null);
      setSkippedAt(null);
      return;
    }
    const start = Date.now();
    setT0(start);
    setNow(start);
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [active]);
  const resting = skippedAt != null;
  const index = resting ? restIx : holdIx;
  const remaining = resting ? Math.max(0, restSec - (now - skippedAt) / 1000) : Math.max(0, HOLD_LEFT - (t0 == null ? 0 : (now - t0) / 1000));
  const p: PlayerControls = {
    steps,
    index,
    step: steps[index],
    phase: 'running',
    paused: !active,
    remaining,
    phaseTotal: resting ? restSec : holdSec,
    timerEndsAt: t0 == null ? null : resting ? skippedAt + restSec * 1000 : t0 + HOLD_LEFT * 1000,
    timerRev: resting ? (skippedAt ?? 0) : (t0 ?? 0),
    intervalLeft: null,
    partClock: null,
    lap: 1,
    repElapsed: 0,
    elapsed: 96 + (t0 == null ? 0 : (now - t0) / 1000),
    workDone: 2,
    workSkipped: 0,
    doneSteps: new Set(),
    extraLaps: new Map(),
    next: noop,
    skip: noop,
    prev: noop,
    togglePause: noop,
    addTime: noop,
    goNow: noop,
  };
  const beats: Beat[] = [
    [0, () => arrive(screenIn!, MS.focal)],
    // Voice commands goes on.
    [1600, () => (travel(tap!, 600), press(pressRow!), setVoiceOn(true))],
    // Into a workout: the player slides in over Settings.
    [3000, () => travel(push!, MS.move)],
    // The person says "next" and the player moves on to the rest, as the coach says "rest".
    [5600, () => arrive(heard!, 600)],
    [6200, () => (setSkippedAt(Date.now()), sound('sayRest'))],
    [7800, () => (heard!.value = withTiming(0, { duration: 600, easing: GLIDE }))],
  ];
  const stage = useBeats(active, [screenIn!, tap!, pressRow!, push!, heard!], beats, new Map([[tap!, 0], [pressRow!, 0], [heard!, 0]]));
  return (
    <ScreenScene w={w} h={h} opacity={stage} inP={screenIn!}>
      <Push
        p={push!}
        under={
          <View className="flex-1">
            <IntroSettings voiceOn={voiceOn} press={pressRow!} />
            <TapRipple p={tap!} x={VOICE_SWITCH.x} y={VOICE_SWITCH.y} light />
          </View>
        }
      >
        <PlayerView workout={workout} p={p} width={SCREEN_W} height={SCREEN_H} showVideo onEnd={noop} onHowTo={noop} view={1} />
        <Heard p={heard!} word="Next" />
      </Push>
    </ScreenScene>
  );
}

/* ───────────── 5. Mix and match: pick three coaches' workouts on Merge, merge, and the session opens ───────────── */

export function MergeSlide({ active, w, h, demo }: SlideProps) {
  const [screenIn, t1, t2, t3, lift, tapBtn, btn, push, scroll] = useValues(9) as SharedValue<number>[];
  const [order, setOrder] = useState<string[]>([]);
  const parts = useMemo(() => [demo.warmup, demo.dumbbell, demo.stretch], [demo]);
  useEffect(() => {
    if (!active) setOrder([]);
  }, [active]);
  const taps = [t1!, t2!, t3!];
  const beats: Beat[] = [
    [0, () => (arrive(screenIn!, MS.focal))],
    // One pick after another, at an even pace.
    ...[1400, 2200, 3000].map((at, i): Beat => [at, () => (travel(taps[i]!, 600), setOrder(parts.slice(0, i + 1).map((p) => p.id)))]),
    // The list moves up a little as it grows, as you would to reach the last one.
    [2300, () => travel(lift!, MS.move)],
    [4000, () => (travel(tapBtn!, 600), press(btn!))],
    // The merged session opens as a workout page.
    [4200, () => travel(push!, MS.move)],
    [5800, () => travel(scroll!, MS.scroll)],
  ];
  const ends = new Map([...taps, tapBtn!, btn!].map((v) => [v, 0] as [SharedValue<number>, number]));
  const stage = useBeats(active, [screenIn!, ...taps, lift!, tapBtn!, btn!, push!, scroll!], beats, ends);
  const btnA = usePressStyle(btn!);
  const total = parts.filter((p) => order.includes(p.id)).reduce((s, p) => s + workoutMinutes(p), 0);
  // Where each tile sits (the picked summary above them grows with each pick and pushes them down).
  const [tileYs, setTileYs] = useState<number[]>([0, 0, 0]);
  const onTile = (i: number, y: number) => setTileYs((ys) => (ys[i] === y ? ys : ys.map((v, j) => (j === i ? y : v))));
  const liftA = useAnimatedStyle(() => ({ transform: [{ translateY: -lift!.value * 96 }] }));
  const merge = (
    // The Merge screen as the app presents it (a sheet: no status bar above its header).
    <View className="flex-1 bg-background pt-8">
      <ModalHeader title="Merge workouts" action={<RoundButton icon={X} label="Close" tone="ghost" size={40} />} />
      <View className="flex-1 overflow-hidden">
        <Animated.View className="gap-3 px-5 pt-2" style={liftA}>
          <MergeList workouts={parts} order={order} onToggle={noop} entering={false} onTileLayout={onTile} />
          {taps.map((t, i) => (
            <TapRipple key={i} p={t} x={SCREEN_W - 20 - 16 - 22} y={tileYs[i]! + 44} light />
          ))}
        </Animated.View>
      </View>
      <BottomBar>
        <Animated.View style={btnA}>
          <ActionButton icon={Check} label={order.length < 2 ? 'Pick at least 2' : `Merge ${order.length} workouts · ${total} min`} isDisabled={order.length < 2} onPress={noop} />
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
            <View className="size-12">
              <TapRipple p={tapBtn!} x={24} y={24} />
            </View>
          </View>
        </Animated.View>
      </BottomBar>
    </View>
  );
  return (
    <ScreenScene w={w} h={h} opacity={stage} inP={screenIn!}>
      <Push p={push!} under={merge}>
        <IntroWorkoutPage workout={demo.merged} stills={demo.stills} scroll={scroll!} scrollTo={0.6} />
      </Push>
    </ScreenScene>
  );
}

/* ───────────── 6. Support the creators: the coach lit up on the workout page, tapped, and back to their reel for a like ───────────── */

/** The coach's row on the workout page's header (avatar, name and handle), in screen points. */
const COACH = { x: 12, y: 263, w: 200, h: 48 };

export function FollowSlide({ active, w, h, demo }: SlideProps) {
  const [screenIn, light, tap, pressRow, away, reelIn, tapLike, like] = useValues(8) as SharedValue<number>[];
  const zero = useSharedValue(0);
  const heart = reelButton(REEL.w, 2);
  const beats: Beat[] = [
    [0, () => arrive(screenIn!, MS.focal)],
    // The rest of the page dims; the coach stays lit, and the lime ring finds them.
    [1800, () => arrive(light!, MS.enter)],
    [3200, () => (travel(tap!, 600), press(pressRow!))],
    // Full circle: their name opens their post, the reel the intro started on, and it gets a like.
    [3900, () => travel(away!, MS.move)],
    [4500, () => arrive(reelIn!, MS.focal)],
    [6400, () => travel(tapLike!, 600)],
    [6500, () => arrive(like!, 900)],
  ];
  const ends = new Map([
    [tap!, 0],
    [pressRow!, 0],
    [tapLike!, 0],
  ]);
  const stage = useBeats(active, [screenIn!, light!, tap!, pressRow!, away!, reelIn!, tapLike!, like!], beats, ends);
  const dimA = useAnimatedStyle(() => ({ opacity: light!.value * 0.6 }));
  const ringA = useAnimatedStyle(() => ({ opacity: light!.value, transform: [{ scale: interpolate(light!.value, [0, 1], [1.06, 1]) - pressRow!.value * 0.03 }] }));
  const pageA = useAnimatedStyle(() => ({ opacity: 1 - away!.value, transform: [{ scale: interpolate(away!.value, [0, 1], [1, 0.94]) }] }));
  const reelA = useAnimatedStyle(() => riseIn(reelIn!));
  // The dim is four panes around the coach's row, so the row itself stays at full light.
  const dims = [
    { left: 0, top: 0, width: SCREEN_W, height: COACH.y },
    { left: 0, top: COACH.y + COACH.h, width: SCREEN_W, height: SCREEN_H - COACH.y - COACH.h },
    { left: 0, top: COACH.y, width: COACH.x, height: COACH.h },
    { left: COACH.x + COACH.w, top: COACH.y, width: SCREEN_W - COACH.x - COACH.w, height: COACH.h },
  ];
  return (
    <Scene opacity={stage}>
      <Animated.View style={[StyleSheet.absoluteFill, pageA]}>
        <ScreenScene w={w} h={h} opacity={stage} inP={screenIn!}>
          <IntroWorkoutPage workout={demo.dumbbell} stills={demo.stills} scroll={zero} />
          {dims.map((d, i) => (
            <Animated.View key={i} className="absolute bg-black" style={[d, dimA]} />
          ))}
          <Animated.View className="absolute rounded-full border-2 border-accent" style={[{ left: COACH.x, top: COACH.y, width: COACH.w, height: COACH.h }, ringA]} />
          <TapRipple p={tap!} x={COACH.x + 28} y={COACH.y + COACH.h / 2} light />
        </ScreenScene>
      </Animated.View>
      <Fitted w={w} h={h} dw={CW} dh={CH}>
        <Animated.View className="absolute overflow-hidden rounded-[24px] shadow-overlay" style={[{ left: REEL.x, top: REEL.y }, reelA]}>
          <Reel width={REEL.w} posts={posts(demo).slice(0, 1)} playing={active} liked={like} />
        </Animated.View>
        <TapRipple p={tapLike!} x={REEL.x + heart.x} y={REEL.y + heart.y} light />
      </Fitted>
    </Scene>
  );
}
