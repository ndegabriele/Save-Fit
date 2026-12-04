import { cn } from 'heroui-native';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { ScopedTheme } from 'uniwind';
import { ActionButton } from '@/components/ui/action-button';
import { CreatorAvatar } from '@/components/ui/avatar';
import { ClockPill } from '@/components/ui/clock-pill';
import { Icon } from '@/components/ui/icon';
import { Check, Facebook, Heart, Instagram, Link2, Mail, Maximize2, Pause, Plus, Repeat, SkipBack, SkipForward, TikTok, UserPlus, X, YouTube } from '@/components/ui/icons';
import { ProgressRing } from '@/components/ui/progress-ring';
import { ProgressSquare } from '@/components/ui/progress-square';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { DiscLabel } from '@/components/workout/disc-label';
import { ExerciseCarousel, exKey } from '@/components/workout/exercise-carousel';
import { ExerciseTile } from '@/components/workout/exercise-tile';
import { RoundsBar } from '@/components/workout/rounds-bar';
import { VideoClip } from '@/components/workout/video-clip';
import { WorkoutCard } from '@/components/workout/workout-card';
import { WorkoutListTile } from '@/components/workout/workout-list-tile';
import { clock } from '@/lib/format';
import { EASE_DRAWER } from '@/lib/motion';
import { playerTheme } from '@/lib/palettes';
import { buildSequence } from '@/lib/sequence';
import { useStore } from '@/lib/store';
import { CATEGORY_BG, CATEGORY_BORDER } from '@/lib/theme';
import { arrive, land, MS, press, sound, travel, useBeats, type Beat } from './beats';
import type { Demo } from './demo';
import { Fit, PlatformBadge, Reel, reelButton, reelHeight, TapRipple, type Post } from './parts';

export interface SlideProps {
  active: boolean;
  /** The stage's size (the coloured tile the scene plays on). */
  w: number;
  h: number;
  demo: Demo;
}

const g4 = (n: number) => Math.round(n / 4) * 4;
/** Reel width that fits the stage with room around it. */
const reelFor = (w: number, h: number, k = 0.5) => g4(Math.min(w * k, (h * 0.84 * 9) / 16));
/** The width real screens are laid out at before they're scaled onto the stage. */
const PHONE_W = 360;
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

/* ───────────── 1. Find: a coach's reel plays, the apps it can come from appear around it ───────────── */

const PLATFORMS = [
  { icon: Instagram, label: 'Instagram' },
  { icon: TikTok, label: 'TikTok' },
  { icon: Facebook, label: 'Facebook' },
  { icon: YouTube, label: 'Shorts' },
];

export function FindSlide({ active, w, h, demo }: SlideProps) {
  const [reelIn, b1, b2, b3, b4, swipe, like] = useValues(7) as SharedValue<number>[];
  const badges = [b1!, b2!, b3!, b4!];
  const rw = reelFor(w, h, 0.46);
  const rh = reelHeight(rw);
  const side = (w - rw) / 4;
  const posts: Post[] = [
    { video: demo.kettlebellVideo, creator: demo.kettlebell.creators[0]! },
    { video: demo.yogaVideo, creator: demo.yoga.creators[0]! },
  ];

  // Lead: the reel. Decoration: the four marks, fading in with shrinking gaps (a wave, not a metronome).
  const beats: Beat[] = [
    [0, () => (arrive(reelIn!, MS.focal), sound('boop'))],
    ...[260, 340, 400, 440].map((at, i): Beat => [at, () => arrive(badges[i]!, 320)]),
    [1900, () => (travel(swipe!, MS.move), sound('boop', 0.6))],
    [2700, () => (arrive(like!, 180), sound('beep'))],
  ];
  const stage = useBeats(active, [reelIn!, ...badges, swipe!, like!], beats);
  const reelA = useAnimatedStyle(() => fadeRise(reelIn!, 32));
  const spots = [
    { left: side - 36, top: h * 0.12 },
    { left: w - side - 36, top: h * 0.3 },
    { left: side - 36, top: h * 0.5 },
    { left: w - side - 36, top: h * 0.66 },
  ];
  return (
    <Stage opacity={stage}>
      <Animated.View className="absolute" style={[{ left: (w - rw) / 2, top: (h - rh) / 2 }, reelA]}>
        <Reel width={rw} posts={posts} playing={active} swipe={swipe} liked={like} />
      </Animated.View>
      {PLATFORMS.map((pl, i) => (
        <PlatformBadge key={pl.label} icon={pl.icon} label={pl.label} p={badges[i]!} style={spots[i]!} />
      ))}
    </Stage>
  );
}

/* ───────────── 2. Share: tap Share, pick Save workout, and the post lands in the library as Saving ───────────── */

const SHARE_TARGETS = [
  { icon: Plus, label: 'Save workout', ours: true },
  { icon: Link2, label: 'Copy link' },
  { icon: Mail, label: 'Mail' },
  { icon: null, label: 'More' },
] as const;

export function ShareSlide({ active, w, h, demo }: SlideProps) {
  const [reelIn, tap1, sheet, tap2, pressOurs, leave, card] = useValues(7) as SharedValue<number>[];
  const rw = reelFor(w, h, 0.46);
  const rh = reelHeight(rw);
  const rx = (w - rw) / 2;
  const ry = Math.max(16, (h - rh) / 2 - 24);
  const shareBtn = reelButton(rw, 0);
  const sheetH = 196;
  const cell = (w - 32) / 4;
  const post: Post = { video: demo.kettlebellVideo, creator: demo.kettlebell.creators[0]! };

  const beats: Beat[] = [
    [0, () => arrive(reelIn!, 360)],
    [560, () => (travel(tap1!, 520), sound('beep'))],
    // The sheet is the system's: its own drawer curve, the targets arrive with it (one entrance).
    [680, () => ((sheet!.value = withTiming(1, { duration: 440, easing: EASE_DRAWER })), sound('boop', 0.7))],
    [1560, () => (travel(tap2!, 520), press(pressOurs!), sound('beep'))],
    // Everything leaves together and the post lands in the library, still being read.
    [1860, () => travel(leave!, MS.exit)],
    [2000, () => (arrive(card!, MS.enter), sound('tick', 0.8))],
  ];
  const ends = new Map([
    [tap1!, 0],
    [tap2!, 0],
    [pressOurs!, 0],
  ]);
  const stage = useBeats(active, [reelIn!, tap1!, sheet!, tap2!, pressOurs!, leave!, card!], beats, ends);

  const reelA = useAnimatedStyle(() => ({
    opacity: reelIn!.value * (1 - leave!.value) * interpolate(sheet!.value, [0, 1], [1, 0.6]),
    transform: [{ scale: interpolate(leave!.value, [0, 1], [1, 0.96]) }],
  }));
  const sheetA = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(sheet!.value - leave!.value, [0, 1], [h, 0]) }] }));
  const oursA = useAnimatedStyle(() => ({ transform: [{ scale: 1 - pressOurs!.value * 0.06 }] }));
  const cardA = useAnimatedStyle(() => fadeRise(card!, 16));

  return (
    <Stage opacity={stage}>
      <Animated.View className="absolute" style={[{ left: rx, top: ry }, reelA]}>
        <Reel width={rw} posts={[post]} playing={active} />
        <TapRipple p={tap1!} x={shareBtn.x} y={shareBtn.y} light />
      </Animated.View>

      {/* The phone's share sheet: our target first, then everyday ones. */}
      <Animated.View className="absolute inset-x-0 bottom-0 rounded-t-[32px] bg-surface px-4 pt-3 shadow-overlay" style={[{ height: sheetH }, sheetA]}>
        <View className="mb-4 h-1 w-10 self-center rounded-full bg-separator" />
        <View className="flex-row">
          {SHARE_TARGETS.map((t) => {
            const ours = 'ours' in t;
            return (
              <View key={t.label} className="items-center gap-2" style={{ width: cell }}>
                <Animated.View className={cn('size-16 items-center justify-center rounded-[20px]', ours ? 'bg-accent' : 'bg-default')} style={ours ? oursA : undefined}>
                  {t.icon ? (
                    <Icon icon={t.icon} size={ours ? 32 : 24} color={ours ? 'accent-foreground' : 'muted'} />
                  ) : (
                    <View className="flex-row gap-1">
                      {[0, 1, 2].map((d) => (
                        <View key={d} className="size-1 rounded-full bg-muted" />
                      ))}
                    </View>
                  )}
                </Animated.View>
                <AppText variant="caption" className={cn('text-center', ours ? 'font-semibold text-foreground' : 'text-muted')} numberOfLines={1}>
                  {t.label}
                </AppText>
              </View>
            );
          })}
        </View>
        <TapRipple p={tap2!} x={16 + cell / 2} y={12 + 4 + 16 + 32} />
      </Animated.View>

      {/* The library's own Saving card. */}
      <Animated.View className="absolute inset-x-4" style={[{ top: h / 2 - 84 }, cardA]}>
        <WorkoutCard workout={demo.saving} onPress={noop} onPlay={noop} onRetry={noop} onRemove={noop} />
      </Animated.View>
    </Stage>
  );
}

/* ───────────── 3. It becomes a workout: Saving turns into the real tile, then its moves with their clips ───────────── */

const STAGES = ['reading', 'watching', 'structuring'] as const;
const TILE_H = 256;
/** The convert scene's height at phone width: the tile, the part header and the moves carousel. */
const CONVERT_H = 656;

export function ConvertSlide({ active, w, h, demo }: SlideProps) {
  const [ready, part, tap] = useValues(3) as SharedValue<number>[];
  const [stageIx, setStageIx] = useState(0);
  const [playing, setPlaying] = useState<string | null>(null);
  const block = demo.kettlebell.blocks[0]!;
  const saving = useMemo(() => ({ ...demo.saving, jobStage: STAGES[stageIx] }), [demo.saving, stageIx]);

  useEffect(() => {
    if (!active) {
      setStageIx(0);
      setPlaying(null);
    }
  }, [active]);

  const beats: Beat[] = [
    [500, () => setStageIx(1)],
    [1000, () => setStageIx(2)],
    // Lead: the finished tile replaces the Saving card in place.
    [1500, () => (arrive(ready!, 360), sound('ready'))],
    // Support: the part and its moves arrive as one piece.
    [2100, () => (arrive(part!, MS.enter), sound('boop', 0.6))],
    [2900, () => (travel(tap!, 520), sound('beep'), setPlaying(exKey(block, block.exercises[0]!)))],
  ];
  const stage = useBeats(active, [ready!, part!, tap!], beats, new Map([[tap!, 0]]));
  const savingA = useAnimatedStyle(() => ({ opacity: 1 - ready!.value }));
  const readyA = useAnimatedStyle(() => ({ opacity: ready!.value, transform: [{ scale: interpolate(ready!.value, [0, 1], [0.98, 1]) }] }));
  const partA = useAnimatedStyle(() => fadeRise(part!, 24));

  return (
    <Stage opacity={stage}>
      <Fit w={w} h={h} pad={12} dw={PHONE_W} dh={CONVERT_H}>
        <View style={{ height: TILE_H }}>
          <Animated.View className="absolute inset-x-0 top-0" style={savingA}>
            <WorkoutCard workout={saving} onPress={noop} onPlay={noop} onRetry={noop} onRemove={noop} />
          </Animated.View>
          <Animated.View className="absolute inset-x-0 top-0" style={readyA}>
            <WorkoutCard workout={demo.kettlebell} onPress={noop} onPlay={noop} onRetry={noop} onRemove={noop} active={active} />
          </Animated.View>
        </View>
        <Animated.View style={[{ marginTop: 24 }, partA]}>
          {/* The workout page's part header: its name and rounds. */}
          <View className="h-8 flex-row items-center justify-between">
            <AppText variant="title">{block.title}</AppText>
            <View className="flex-row items-center gap-2 rounded-full bg-foreground px-3 py-1">
              <Icon icon={Repeat} size={16} color="background" />
              <AppText variant="label" className="text-background">
                {block.rounds} rounds · 1 min rest
              </AppText>
            </View>
          </View>
          <View className="-mx-5 mt-3">
            <ExerciseCarousel workout={demo.kettlebell} block={block} playing={playing} onPlaying={noop} onInfo={noop} onTrim={noop} />
          </View>
          <TapRipple p={tap!} x={100} y={44 + 136} light />
        </Animated.View>
      </Fit>
    </Stage>
  );
}

/* ───────────── 4. Press play: the player's video view, a swipe to the big timer, Samantha counts 5 to 1 ───────────── */

const PLAYER_H = 720;
/** The timed move's length and where the scene joins it (seconds left), then its rest. */
const MOVE_SEC = 30;
const JOIN_LEFT = 8;
const REST_SEC = 20;

export function PlayerSlide({ active, w, h, demo }: SlideProps) {
  const palette = useStore((s) => s.settings.palette ?? 'default');
  const [swipe] = useValues(1) as SharedValue<number>[];
  const workout = demo.kettlebell;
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
    // Two views of one move: the coach's clip, then a swipe to the big timer.
    [1900, () => (travel(swipe!, MS.move), sound('boop', 0.6))],
    // Samantha's count starts with 5 s on the clock, the bleeps under her, the start beep at zero.
    [(JOIN_LEFT - 5) * 1000, () => (sound('count'), sound('countTicks', 0.55))],
    [JOIN_LEFT * 1000, () => sound('go')],
  ];
  const stage = useBeats(active, [swipe!], beats);
  const pagerA = useAnimatedStyle(() => ({ transform: [{ translateX: -swipe!.value * PHONE_W }] }));
  const dotA = useAnimatedStyle(() => ({ width: 8 + 24 * (1 - swipe!.value) }));
  const dotB = useAnimatedStyle(() => ({ width: 8 + 24 * swipe!.value }));

  const title = resting ? 'Rest' : exercise.name;
  const meta = resting ? 'Next: Clean and Press' : 'Round 1 of 3';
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
  const clip = (props: { width?: number; height?: number; className?: string }) => <VideoClip uri={demo.kettlebellVideo} clip={exercise.clip} paused={!active} {...props} />;

  return (
    <Stage opacity={stage}>
      <Fit w={w} h={h} pad={16} dw={PHONE_W} dh={PLAYER_H}>
        {/* The player is always dark, as in the app. */}
        <ScopedTheme theme={playerTheme(palette) as Parameters<typeof ScopedTheme>[0]['theme']}>
          <View className="flex-1 overflow-hidden bg-background pb-4 pt-5" style={{ borderRadius: 48, borderCurve: 'continuous' }}>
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
              <Animated.View className="flex-1 flex-row" style={[{ width: PHONE_W * 2 }, pagerA]}>
                {/* Video view: the clip fills the screen, compact controls under it. */}
                <View style={{ width: PHONE_W }} className="flex-1 gap-3 px-4 pt-3">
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
                <View style={{ width: PHONE_W }} className="flex-1 px-5 pt-4">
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
        </ScopedTheme>
      </Fit>
    </Stage>
  );
}

/* ───────────── 5. Mix and match: pick three coaches' workouts in order, merge, get one session ───────────── */

const LIST_TILE_H = 88;

export function MergeSlide({ active, w, h, demo }: SlideProps) {
  const [listIn, t1, t2, t3, tapBtn, btn, done] = useValues(7) as SharedValue<number>[];
  const [picked, setPicked] = useState(0);
  const parts = [demo.warmup, demo.kettlebell, demo.yoga];
  const DH = 3 * LIST_TILE_H + 2 * 8 + 16 + 64;
  useEffect(() => {
    if (!active) setPicked(0);
  }, [active]);
  const taps = [t1!, t2!, t3!];
  // Picks come a little quicker each time (the person knows what they want).
  const beats: Beat[] = [
    [0, () => (arrive(listIn!, MS.enter), sound('boop', 0.7))],
    ...[700, 1080, 1400].map((at, i): Beat => [at, () => (travel(taps[i]!, 480), setPicked(i + 1), sound('beep'))]),
    [1900, () => (travel(tapBtn!, 480), press(btn!), sound('beep'))],
    [2240, () => (arrive(done!, MS.enter), sound('ready'))],
  ];
  const ends = new Map(taps.concat(tapBtn!, btn!).map((v) => [v, 0] as [SharedValue<number>, number]));
  const stage = useBeats(active, [listIn!, ...taps, tapBtn!, btn!, done!], beats, ends);
  const listA = useAnimatedStyle(() => ({
    opacity: listIn!.value * (1 - done!.value),
    transform: [{ translateY: (1 - listIn!.value) * 16 }, { scale: interpolate(done!.value, [0, 1], [1, 0.97]) }],
  }));
  const btnA = useAnimatedStyle(() => ({ transform: [{ scale: 1 - btn!.value * 0.03 }] }));
  const doneA = useAnimatedStyle(() => fadeRise(done!, 16));

  return (
    <Stage opacity={stage}>
      <Fit w={w} h={h} pad={12} dw={PHONE_W} dh={DH}>
        <Animated.View className="gap-2" style={listA}>
          {parts.map((wk, i) => {
            const on = picked > i;
            return (
              <View key={wk.id}>
                {/* The Merge screen's own tile and pick circle. */}
                <WorkoutListTile
                  workout={wk}
                  onPress={noop}
                  tintedThumb={false}
                  className={cn(CATEGORY_BG[wk.category], on && cn('border-2', CATEGORY_BORDER[wk.category]))}
                  trailing={
                    <View className={cn('size-11 items-center justify-center rounded-full', on ? 'bg-foreground' : cn('border-2 opacity-40', CATEGORY_BORDER[wk.category]))}>
                      {on ? (
                        <AppText variant="headline" className="text-background">
                          {i + 1}
                        </AppText>
                      ) : null}
                    </View>
                  }
                />
                <TapRipple p={taps[i]!} x={PHONE_W - 34} y={44} />
              </View>
            );
          })}
          <Animated.View className="mt-2" style={btnA}>
            <ActionButton label="Merge 3 workouts" onPress={noop} />
            <TapRipple p={tapBtn!} x={PHONE_W / 2} y={32} />
          </Animated.View>
        </Animated.View>
        <Animated.View className="absolute inset-x-0" style={[{ top: (DH - TILE_H) / 2 }, doneA]}>
          <WorkoutCard workout={demo.merged} onPress={noop} onPlay={noop} onRetry={noop} onRemove={noop} />
        </Animated.View>
      </Fit>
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
