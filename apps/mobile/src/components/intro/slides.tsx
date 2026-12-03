import { cn } from 'heroui-native';
import { View } from 'react-native';
import Animated, { interpolate, useAnimatedProps, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { Icon } from '@/components/ui/icon';
import { Check, Facebook, Heart, Instagram, Link2, Mail, Play, Plus, Repeat, TikTok, UserPlus, YouTube } from '@/components/ui/icons';
import { AppText } from '@/components/ui/text';
import { useColor } from '@/lib/theme';
import { arrive, feel, float, land, loopLinear, MS, press, sound, travel, useBeats, type Beat } from './beats';
import { PlatformBadge, POSTS, Reel, reelButton, reelHeight, TapRipple } from './parts';

export interface SlideProps {
  active: boolean;
  /** The stage's size (the coloured tile the illustration plays on). */
  w: number;
  h: number;
}

const g4 = (n: number) => Math.round(n / 4) * 4;
/** Reel width that fits the stage with room around it. */
const reelFor = (w: number, h: number, k = 0.5) => g4(Math.min(w * k, ((h * 0.84) * 9) / 16));

function useValues(n: number) {
  // A fixed number of hooks per slide (n never changes for a slide).
  const vs: SharedValue<number>[] = [];
  for (let i = 0; i < n; i++) vs.push(useSharedValue(0)); // eslint-disable-line react-hooks/rules-of-hooks
  return vs;
}

/** Stage wrapper: Reduce Motion fades the finished picture in. */
function Stage({ opacity, children }: { opacity: SharedValue<number>; children: React.ReactNode }) {
  const a = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[{ flex: 1 }, a]}>{children}</Animated.View>;
}

/* ───────────── 1. Find it: the post arrives, the apps it can come from pop in around it ───────────── */

const PLATFORMS = [
  { icon: Instagram, label: 'Instagram' },
  { icon: TikTok, label: 'TikTok' },
  { icon: Facebook, label: 'Facebook' },
  { icon: YouTube, label: 'Shorts' },
];

export function FindSlide({ active, w, h }: SlideProps) {
  const [reelIn, b1, b2, b3, b4, swipe, like, f1, f2, f3, f4] = useValues(11) as [SharedValue<number>, ...SharedValue<number>[]];
  const badges = [b1!, b2!, b3!, b4!];
  const drifts = [f1!, f2!, f3!, f4!];
  const rw = reelFor(w, h, 0.46);
  const rh = reelHeight(rw);
  const side = (w - rw) / 4;

  const beats: Beat[] = [
    [0, () => (arrive(reelIn!, MS.focal), sound('whoosh'))],
    ...badges.map((b, i): Beat => [480 + i * 120, () => (land(b), sound(`pop${(i + 1) as 1 | 2 | 3 | 4}`, 0.8))]),
    [1500, () => (travel(swipe!, MS.move), sound('whoosh', 0.6))],
    [2180, () => (land(like!), sound('heart', 1.4), feel.tap())],
    ...drifts.map((d, i): Beat => [1100, () => float(d, 2400 + i * 300, i * 200)]),
  ];
  const ends = new Map(drifts.map((d) => [d, 0]));
  const stage = useBeats(active, [reelIn!, ...badges, swipe!, like!, ...drifts], beats, ends);

  const reelA = useAnimatedStyle(() => ({
    opacity: Math.min(1, reelIn!.value * 1.6),
    transform: [{ translateY: interpolate(reelIn!.value, [0, 1], [48, 0]) }, { scale: interpolate(reelIn!.value, [0, 1], [0.94, 1]) }],
  }));
  // Badges sit either side of the reel, staggered in height so the four don't read as a grid.
  const spots = [
    { left: side - 28, top: h * 0.14 },
    { left: w - side - 28, top: h * 0.3 },
    { left: side - 28, top: h * 0.52 },
    { left: w - side - 28, top: h * 0.66 },
  ];
  return (
    <Stage opacity={stage}>
      <Animated.View className="absolute" style={[{ left: (w - rw) / 2, top: (h - rh) / 2 }, reelA]}>
        <Reel width={rw} swipe={swipe} liked={like} />
      </Animated.View>
      {PLATFORMS.map((pl, i) => (
        <PlatformBadge key={pl.label} icon={pl.icon} label={pl.label} p={badges[i]!} drift={drifts[i]!} style={{ ...spots[i]!, width: 56, alignItems: 'center', overflow: 'visible' }} />
      ))}
    </Stage>
  );
}

/* ───────────── 2. Share it: tap Share on the post, the share sheet rises, pick Save workout ───────────── */

const SHARE_TARGETS = [
  { icon: Plus, label: 'Save workout', ours: true },
  { icon: Link2, label: 'Copy link' },
  { icon: Mail, label: 'Mail' },
  { icon: null, label: 'More' },
] as const;

export function ShareSlide({ active, w, h }: SlideProps) {
  const [reelIn, tap1, sheet, a1, a2, a3, a4, tap2, pressOurs, sheetOut, toast] = useValues(11) as SharedValue<number>[];
  const apps = [a1!, a2!, a3!, a4!];
  const rw = reelFor(w, h, 0.44);
  const rh = reelHeight(rw);
  const rx = (w - rw) / 2;
  // Low enough to leave the top for the saved toast.
  const ry = Math.max(80, (h - rh) / 2 - h * 0.08);
  const shareBtn = reelButton(rw, 0);
  const sheetH = g4(Math.min(h * 0.5, 208));
  const cell = (w - 32) / 4;

  const beats: Beat[] = [
    [0, () => arrive(reelIn!, MS.enter)],
    [520, () => (travel(tap1!, 520), sound('tap'), feel.tap())],
    [700, () => (travel(sheet!, MS.move), sound('whoosh', 0.8))],
    ...apps.map((a, i): Beat => [860 + i * 50, () => arrive(a, 300)]),
    [1760, () => (travel(tap2!, 520), press(pressOurs!), sound('tap'), feel.tap())],
    [2080, () => (travel(sheetOut!, MS.exit), sound('whoosh', 0.45))],
    [2300, () => (land(toast!), sound('pop4'), feel.success())],
  ];
  // Reduce Motion ends on the saved state: sheet gone, toast showing.
  const ends = new Map([
    [tap1!, 0],
    [tap2!, 0],
    [pressOurs!, 0],
  ]);
  const stage = useBeats(active, [reelIn!, tap1!, sheet!, ...apps, tap2!, pressOurs!, sheetOut!, toast!], beats, ends);

  const reelA = useAnimatedStyle(() => ({
    opacity: interpolate(reelIn!.value, [0, 1], [0, 1]) * interpolate(sheet!.value - sheetOut!.value, [0, 1], [1, 0.55]),
    transform: [{ scale: interpolate(reelIn!.value, [0, 1], [0.96, 1]) }],
  }));
  const sheetA = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(sheet!.value - sheetOut!.value, [0, 1], [h, 0]) }],
  }));
  const oursA = useAnimatedStyle(() => ({ transform: [{ scale: 1 - pressOurs!.value * 0.08 }] }));
  const toastA = useAnimatedStyle(() => ({
    opacity: Math.min(1, toast!.value * 2),
    transform: [{ translateY: interpolate(toast!.value, [0, 1], [-16, 0]) }, { scale: interpolate(toast!.value, [0, 1], [0.8, 1]) }],
  }));

  return (
    <Stage opacity={stage}>
      <Animated.View className="absolute" style={[{ left: rx, top: ry }, reelA]}>
        <Reel width={rw} posts={[POSTS[0]!]} />
        <TapRipple p={tap1!} x={shareBtn.x} y={shareBtn.y} light />
      </Animated.View>

      {/* The phone's share sheet, generic: our target first, then everyday ones. */}
      <Animated.View className="absolute inset-x-0 bottom-0 rounded-t-[32px] bg-surface px-4 pt-3 shadow-overlay" style={[{ height: sheetH }, sheetA]}>
        <View className="mb-4 h-1 w-10 self-center rounded-full bg-separator" />
        <View className="flex-row">
          {SHARE_TARGETS.map((t, i) => (
            <ShareTarget key={t.label} t={t} p={apps[i]!} width={cell} style={'ours' in t ? oursA : undefined} />
          ))}
        </View>
        <TapRipple p={tap2!} x={16 + cell / 2} y={12 + 4 + 16 + 32} />
      </Animated.View>

      <Animated.View className="absolute self-center flex-row items-center gap-2 rounded-full bg-accent py-3 pl-3 pr-5 shadow-overlay" style={[{ top: 16 }, toastA]}>
        <View className="size-6 items-center justify-center rounded-full bg-accent-foreground">
          <Icon icon={Check} size={16} color="accent" />
        </View>
        <AppText variant="label" className="font-semibold text-accent-foreground">
          Saving your workout
        </AppText>
      </Animated.View>
    </Stage>
  );
}

function ShareTarget({ t, p, width, style }: { t: (typeof SHARE_TARGETS)[number]; p: SharedValue<number>; width: number; style?: object }) {
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: interpolate(p.value, [0, 1], [8, 0]) }] }));
  const ours = 'ours' in t;
  return (
    <Animated.View className="items-center gap-2" style={[{ width }, a]}>
      <Animated.View className={cn('size-16 items-center justify-center rounded-[20px]', ours ? 'bg-accent' : 'bg-default')} style={style}>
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
    </Animated.View>
  );
}

/* ───────────── 3. It becomes a workout: the post is read, shrinks into the workout's picture, and the plan builds ───────────── */

const MOVES = [
  { name: 'Jump squats', meta: 'Timed', clip: 'cat-hiit-ink' },
  { name: 'Push-ups', meta: 'Reps', clip: 'cat-strength-ink' },
  { name: 'Mountain climbers', meta: 'Timed', clip: 'cat-core-ink' },
];
// The picture is the reel itself, shrunk: 44 wide keeps its 9:16 inside an 80 tall header.
const CARD = { pad: 16, thumbW: 44, thumbH: 80, pill: 32, row: 56, gap: 12 } as const;
const CARD_H = CARD.pad * 2 + CARD.thumbH + CARD.gap + CARD.pill + CARD.gap + CARD.row * 3;

export function ConvertSlide({ active, w, h }: SlideProps) {
  const [reelIn, scan, morph, card, r1, r2, r3, rounds, ring, edit, done] = useValues(11) as SharedValue<number>[];
  const rows = [r1!, r2!, r3!];
  const rw = reelFor(w, h, 0.46);
  const rh = reelHeight(rw);
  const cardTop = Math.max(8, (h - CARD_H) / 2);
  // The reel's flight: from the middle of the stage to the card's picture spot.
  const k = CARD.thumbW / rw;
  const from = { x: w / 2, y: h / 2 };
  const to = { x: 16 + CARD.pad + CARD.thumbW / 2, y: cardTop + CARD.pad + CARD.thumbH / 2 };

  const beats: Beat[] = [
    [0, () => arrive(reelIn!, 360)],
    // The scan's crescendo is timed to peak as the line reaches the bottom.
    [260, () => travel(scan!, 960)],
    [420, () => sound('scan')],
    [1240, () => (travel(morph!, MS.focal), sound('whoosh', 0.9))],
    [1600, () => arrive(card!, MS.enter)],
    ...rows.map((r, i): Beat => [1780 + i * 130, () => (arrive(r, 320), sound(`pop${(i + 2) as 2 | 3 | 4}`, 0.6))]),
    [2240, () => (land(rounds!), sound('pop1', 0.7))],
    [2560, () => loopLinear(ring!, 2400)],
    [2900, () => (travel(edit!, 300), sound('tap'), feel.tap())],
    [3420, () => (land(done!), sound('chime'), feel.success())],
  ];
  const ends = new Map([
    [scan!, 0],
    [ring!, 0.6],
  ]);
  const stage = useBeats(active, [reelIn!, scan!, morph!, card!, ...rows, rounds!, ring!, edit!, done!], beats, ends);

  const reelA = useAnimatedStyle(() => {
    const m = morph!.value;
    return {
      opacity: reelIn!.value,
      transform: [
        { translateX: (to.x - from.x) * m },
        { translateY: (to.y - from.y) * m },
        { scale: interpolate(m, [0, 1], [1, k]) * interpolate(reelIn!.value, [0, 1], [0.96, 1]) },
      ],
    };
  });
  const lineA = useAnimatedStyle(() => ({
    opacity: scan!.value > 0 && scan!.value < 1 ? 1 : 0,
    transform: [{ translateY: scan!.value * (rh - 4) }],
  }));
  const washA = useAnimatedStyle(() => ({ opacity: interpolate(scan!.value, [0, 0.5, 1], [0, 0.18, 0]), height: scan!.value * rh }));
  const cardA = useAnimatedStyle(() => ({
    opacity: card!.value,
    transform: [{ translateY: interpolate(card!.value, [0, 1], [16, 0]) }],
  }));
  const roundsA = useAnimatedStyle(() => ({ opacity: Math.min(1, rounds!.value * 2), transform: [{ scale: interpolate(rounds!.value, [0, 1], [0.8, 1]) }] }));
  const doneA = useAnimatedStyle(() => ({ opacity: Math.min(1, done!.value * 2), transform: [{ scale: interpolate(done!.value, [0, 1], [0.5, 1]) }] }));

  return (
    <Stage opacity={stage}>
      <Animated.View className="absolute overflow-hidden rounded-[24px] bg-surface shadow-overlay" style={[{ left: 16, right: 16, top: cardTop, height: CARD_H, padding: CARD.pad }, cardA]}>
        <View className="flex-row items-center gap-3" style={{ height: CARD.thumbH, paddingLeft: CARD.thumbW + 4 }}>
          <View className="flex-1">
            <AppText variant="title" numberOfLines={1}>
              Full body burn
            </AppText>
            <AppText variant="caption" numberOfLines={1}>
              @maya.moves · 18 min
            </AppText>
          </View>
          <Animated.View className="size-8 items-center justify-center rounded-full bg-accent" style={doneA}>
            <Icon icon={Check} size={16} color="accent-foreground" />
          </Animated.View>
        </View>
        <Animated.View className="flex-row items-center gap-2 self-start rounded-full bg-foreground px-3" style={[{ height: CARD.pill, marginTop: CARD.gap }, roundsA]}>
          <Icon icon={Repeat} size={16} color="background" />
          <AppText variant="label" className="text-background">
            3 rounds · 1 min rest
          </AppText>
        </Animated.View>
        <View style={{ marginTop: CARD.gap }}>
          {MOVES.map((m, i) => (
            <MoveRow key={m.name} move={m} p={rows[i]!} ring={i !== 1 ? ring! : undefined} edit={i === 1 ? edit! : undefined} last={i === MOVES.length - 1} seconds={i === 0 ? 40 : 30} />
          ))}
        </View>
      </Animated.View>

      <Animated.View className="absolute" style={[{ left: from.x - rw / 2, top: from.y - rh / 2 }, reelA]}>
        <Reel width={rw} posts={[POSTS[0]!]} chrome={morph} />
        {/* Reading the video: a lime line runs down it, lighting what it has passed. */}
        <Animated.View pointerEvents="none" className="absolute inset-x-0 top-0 bg-accent" style={washA} />
        <Animated.View pointerEvents="none" className="absolute inset-x-0 top-0 h-1 bg-accent shadow-overlay" style={lineA} />
      </Animated.View>
    </Stage>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function MoveRow({ move, p, ring, edit, last, seconds }: { move: (typeof MOVES)[number]; p: SharedValue<number>; ring?: SharedValue<number>; edit?: SharedValue<number>; last: boolean; seconds: number }) {
  const clip = useColor(move.clip);
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateX: interpolate(p.value, [0, 1], [16, 0]) }] }));
  return (
    <Animated.View className={cn('flex-row items-center gap-3', !last && 'border-b border-separator/60')} style={[{ height: CARD.row }, a]}>
      <View className="h-10 w-8 items-center justify-center rounded-lg" style={{ backgroundColor: clip }}>
        <Icon icon={Play} size={16} color="#FFFFFF" />
      </View>
      <View className="flex-1">
        <AppText variant="label" className="font-semibold" numberOfLines={1}>
          {move.name}
        </AppText>
        <AppText variant="caption" numberOfLines={1}>
          {move.meta} · clip
        </AppText>
      </View>
      {ring ? <TimerChip p={ring} seconds={seconds} /> : edit ? <RepsChip p={edit} /> : null}
    </Animated.View>
  );
}

/** "0:40" with a small ring running round, like the player's. */
function TimerChip({ p, seconds }: { p: SharedValue<number>; seconds: number }) {
  const accent = useColor('chart-bar');
  const track = useColor('border');
  const C = 2 * Math.PI * 6;
  const props = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - p.value) }));
  return (
    <View className="h-8 flex-row items-center gap-2 rounded-full bg-default px-3">
      <Svg width={16} height={16} viewBox="0 0 16 16" style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={8} cy={8} r={6} stroke={track} strokeWidth={3} fill="none" />
        <AnimatedCircle cx={8} cy={8} r={6} stroke={accent} strokeWidth={3} fill="none" strokeDasharray={`${C} ${C}`} strokeLinecap="round" animatedProps={props} />
      </Svg>
      <AppText variant="label" className="font-semibold tabular-nums">
        0:{String(seconds).padStart(2, '0')}
      </AppText>
    </View>
  );
}

/** "12 reps" turning into "15 reps", to show that everything can be changed. */
function RepsChip({ p }: { p: SharedValue<number> }) {
  const chip = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(p.value, [0, 0.4, 1], [1, 1.08, 1]) }] }));
  const lime = useAnimatedStyle(() => ({ opacity: p.value }));
  const oldN = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0, 0.45], [1, 0], 'clamp'), transform: [{ translateY: -p.value * 12 }] }));
  const newN = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0.45, 1], [0, 1], 'clamp'), transform: [{ translateY: (1 - p.value) * 12 }] }));
  return (
    <Animated.View className="h-8 w-20 overflow-hidden rounded-full bg-default" style={chip}>
      <Animated.View className="absolute inset-0 rounded-full bg-accent" style={lime} />
      <Animated.View className="absolute inset-0 items-center justify-center" style={oldN}>
        <AppText variant="label" className="font-semibold">
          12 reps
        </AppText>
      </Animated.View>
      <Animated.View className="absolute inset-0 items-center justify-center" style={newN}>
        <AppText variant="label" className="font-semibold text-accent-foreground">
          15 reps
        </AppText>
      </Animated.View>
    </Animated.View>
  );
}

/* ───────────── 4. Mix and match: three coaches' parts drop in, gather and lock into one session ───────────── */

const PARTS = [
  { part: 'Warm-up', title: 'Morning mobility', min: 8, initials: 'MC', fill: 'bg-cat-mobility', ink: 'text-cat-mobility-ink' },
  { part: 'Circuit', title: 'Dumbbell circuit', min: 18, initials: 'TB', fill: 'bg-cat-strength', ink: 'text-cat-strength-ink' },
  { part: 'Stretch', title: 'Cool-down', min: 9, initials: 'AR', fill: 'bg-cat-core', ink: 'text-cat-core-ink' },
];
const TILE_H = 72;
const SESSION_HEAD = 56;
const SESSION_H = 16 + SESSION_HEAD + 3 * TILE_H + 2 * 8 + 16;
// Where each part lies before it's merged: offset from its place in the session, and a tilt.
const SCATTER = [
  { dx: -20, dy: -28, rot: -8 },
  { dx: 28, dy: 12, rot: 7 },
  { dx: -12, dy: 44, rot: -5 },
];

export function MergeSlide({ active, w, h }: SlideProps) {
  const [d1, d2, d3, gather, lock, av] = useValues(6) as SharedValue<number>[];
  const drops = [d1!, d2!, d3!];
  const top = Math.max(8, (h - SESSION_H) / 2);

  const beats: Beat[] = [
    ...drops.map((d, i): Beat => [120 + i * 160, () => (land(d), sound(`pop${(i + 1) as 1 | 2 | 3}`, 0.8))]),
    [1240, () => (travel(gather!, MS.move), sound('whoosh', 0.7))],
    [1780, () => (land(lock!), sound('snap'), feel.firm())],
    [2160, () => (arrive(av!, 360), sound('pop4', 0.6))],
  ];
  const stage = useBeats(active, [...drops, gather!, lock!, av!], beats);

  const sessionA = useAnimatedStyle(() => ({
    opacity: lock!.value,
    transform: [{ scale: interpolate(lock!.value, [0, 1], [0.94, 1]) }],
  }));
  const avA = useAnimatedStyle(() => ({ opacity: av!.value, transform: [{ translateX: interpolate(av!.value, [0, 1], [8, 0]) }] }));
  const total = PARTS.reduce((s, p) => s + p.min, 0);

  return (
    <Stage opacity={stage}>
      {/* The merged session forms behind the parts as they lock together. */}
      <Animated.View className="absolute rounded-[32px] bg-surface shadow-overlay" style={[{ left: 16, right: 16, top, height: SESSION_H }, sessionA]}>
        <View className="flex-row items-center justify-between px-4 pt-4" style={{ height: 16 + SESSION_HEAD }}>
          <View>
            <AppText variant="title">My session</AppText>
            <AppText variant="caption">
              3 coaches · {total} min
            </AppText>
          </View>
          <Animated.View className="flex-row" style={avA}>
            {PARTS.map((p, i) => (
              <View key={p.initials} className={cn('size-8 items-center justify-center rounded-full border-2 border-surface', p.fill)} style={{ marginLeft: i ? -8 : 0 }}>
                <AppText className={cn('font-semibold text-[12px] leading-[16px]', p.ink)}>{p.initials}</AppText>
              </View>
            ))}
          </Animated.View>
        </View>
      </Animated.View>
      {PARTS.map((p, i) => (
        <PartTile key={p.part} part={p} i={i} drop={drops[i]!} gather={gather!} lock={lock!} left={32} width={w - 64} top={top + 16 + SESSION_HEAD + i * (TILE_H + 8)} />
      ))}
    </Stage>
  );
}

function PartTile({ part, i, drop, gather, lock, left, width, top }: { part: (typeof PARTS)[number]; i: number; drop: SharedValue<number>; gather: SharedValue<number>; lock: SharedValue<number>; left: number; width: number; top: number }) {
  const s = SCATTER[i]!;
  const a = useAnimatedStyle(() => {
    const g = gather.value;
    const d = drop.value;
    return {
      opacity: Math.min(1, d * 2),
      transform: [
        { translateX: s.dx * (1 - g) },
        { translateY: s.dy * (1 - g) - (1 - d) * 56 },
        { rotate: `${s.rot * (1 - g) + (1 - d) * s.rot * 1.5}deg` },
        // A small squeeze as the pieces lock in.
        { scale: interpolate(lock.value, [0, 0.5, 1], [1, 0.97, 1]) },
      ],
    };
  });
  return (
    <Animated.View className={cn('absolute flex-row items-center gap-3 rounded-[20px] px-3 shadow-surface', part.fill)} style={[{ left, width, top, height: TILE_H }, a]}>
      <View className="size-12 items-center justify-center rounded-full bg-veil">
        <AppText className={cn('font-display text-[18px] leading-[24px]', part.ink)}>{part.initials}</AppText>
      </View>
      <View className="flex-1">
        <AppText variant="overline" className="text-foreground/70">
          {part.part}
        </AppText>
        <AppText variant="headline" numberOfLines={1}>
          {part.title}
        </AppText>
      </View>
      <AppText className={cn('font-display text-[24px] leading-[28px]', part.ink)}>{String(part.min).padStart(2, '0')}′</AppText>
    </Animated.View>
  );
}

/* ───────────── 5. Support the creators: tap Follow, it turns to Following, hearts float up ───────────── */

const HEARTS = [
  { dx: -96, rise: 176, wobble: 10, size: 32, color: 'danger' },
  { dx: 72, rise: 208, wobble: -12, size: 40, color: 'violet' },
  { dx: -24, rise: 232, wobble: 8, size: 28, color: 'danger' },
  { dx: 112, rise: 160, wobble: 10, size: 28, color: 'cat-hiit-ink' },
  { dx: -120, rise: 216, wobble: -8, size: 36, color: 'violet' },
  { dx: 32, rise: 168, wobble: -10, size: 32, color: 'danger' },
]

export function FollowSlide({ active, w, h }: SlideProps) {
  const [cards, tap, pressed, follow, love, ...hearts] = useValues(5 + HEARTS.length) as SharedValue<number>[];
  const cw = g4(Math.min(w - 80, 280));
  const ch = 272;
  const top = Math.max(8, (h - ch) / 2);
  const btnY = top + ch - 16 - 24;

  const beats: Beat[] = [
    [0, () => (arrive(cards!, MS.focal), sound('whoosh', 0.6))],
    [1000, () => (travel(tap!, 520), press(pressed!), sound('tap'), feel.tap())],
    [1120, () => (arrive(follow!, 280), land(love!), sound('pop4', 0.8), feel.success())],
    ...hearts.map((v, i): Beat => [1180 + i * 90, () => (arrive(v!, 1100), sound('heart', 1 - i * 0.1))]),
  ];
  const ends = new Map([[tap!, 0], [pressed!, 0], ...hearts.map((v) => [v!, 0] as [SharedValue<number>, number])]);
  const stage = useBeats(active, [cards!, tap!, pressed!, follow!, love!, ...hearts], beats, ends);
  const loveA = useAnimatedStyle(() => ({ opacity: Math.min(1, love!.value * 2), transform: [{ scale: interpolate(love!.value, [0, 1], [0.4, 1]) }] }));

  const back = (dir: -1 | 1) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useAnimatedStyle(() => ({
      opacity: cards!.value * 0.9,
      transform: [{ translateX: dir * 28 * cards!.value }, { rotate: `${dir * 7 * cards!.value}deg` }, { scale: 0.92 }],
    }));
  const left = back(-1);
  const right = back(1);
  const front = useAnimatedStyle(() => ({
    opacity: Math.min(1, cards!.value * 1.5),
    transform: [{ translateY: interpolate(cards!.value, [0, 1], [40, 0]) }],
  }));

  const card = { left: (w - cw) / 2, top, width: cw, height: ch };
  return (
    <Stage opacity={stage}>
      <Animated.View className="absolute rounded-[32px] bg-cat-strength" style={[card, left]} />
      <Animated.View className="absolute rounded-[32px] bg-cat-core" style={[card, right]} />
      <Animated.View className="absolute items-center rounded-[32px] bg-surface px-4 pt-6 shadow-overlay" style={[card, front]}>
        <View>
          <View className="size-20 items-center justify-center rounded-full bg-cat-hiit">
            <AppText className="font-display text-[32px] leading-[36px] text-cat-hiit-ink">MC</AppText>
          </View>
          {/* The heart that pops onto the coach as you follow. */}
          <Animated.View className="absolute -bottom-1 -right-2 size-8 items-center justify-center rounded-full bg-surface shadow-surface" style={loveA}>
            <Icon icon={Heart} size={20} color="danger" />
          </Animated.View>
        </View>
        <AppText variant="title" className="mt-3">
          Maya Chen
        </AppText>
        <AppText variant="caption">@maya.moves · Mobility coach</AppText>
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
  const btn = useAnimatedStyle(() => ({ transform: [{ scale: 1 - pressed.value * 0.06 }] }));
  const lime = useAnimatedStyle(() => ({ opacity: 1 - follow.value }));
  // The old label leaves before the new one arrives, so the two never overlap.
  const a = useAnimatedStyle(() => ({ opacity: interpolate(follow.value, [0, 0.45], [1, 0], 'clamp'), transform: [{ translateY: -follow.value * 12 }] }));
  const b = useAnimatedStyle(() => ({ opacity: interpolate(follow.value, [0.45, 1], [0, 1], 'clamp'), transform: [{ translateY: (1 - follow.value) * 12 }] }));
  const tick = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(follow.value, [0, 0.6, 1], [0.5, 1.15, 1]) }] }));
  return (
    <Animated.View className="absolute inset-x-4 bottom-4 h-12 overflow-hidden rounded-full bg-default" style={btn}>
      <Animated.View className="absolute inset-0 bg-accent" style={lime} />
      <Animated.View className="absolute inset-0 flex-row items-center justify-center gap-2" style={a}>
        <Icon icon={UserPlus} size={20} color="accent-foreground" />
        <AppText variant="headline" className="text-accent-foreground">
          Follow
        </AppText>
      </Animated.View>
      <Animated.View className="absolute inset-0 flex-row items-center justify-center gap-2" style={b}>
        <Animated.View style={tick}>
          <Icon icon={Check} size={20} color="foreground" />
        </Animated.View>
        <AppText variant="headline">Following</AppText>
      </Animated.View>
    </Animated.View>
  );
}

function FloatingHeart({ p, x, y, rise, wobble, size, color }: { p: SharedValue<number>; x: number; y: number; dx: number; rise: number; wobble: number; size: number; color: string }) {
  const a = useAnimatedStyle(() => {
    const t = p.value;
    return {
      opacity: t <= 0 ? 0 : interpolate(t, [0, 0.12, 0.6, 1], [0, 1, 0.9, 0]),
      transform: [
        { translateY: -rise * t },
        { translateX: Math.sin(t * Math.PI * 2) * wobble * t },
        { scale: interpolate(t, [0, 0.2, 1], [0.5, 1.1, 0.9]) },
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" className="absolute" style={[{ left: x - size / 2, top: y - size / 2 }, a]}>
      <Icon icon={Heart} size={size} color={color} />
    </Animated.View>
  );
}
