import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { Check, Info } from '@/components/ui/icons';
import { AppText } from '@/components/ui/text';
import type { ImportStage } from '@/lib/api';
import { DURATION, EASE_IN_OUT, EASE_OUT } from '@/lib/motion';

/** How the workout comes in: a downloaded link, a streamed post (the phone sends stills) or the user's own video. */
export type BuildKind = 'link' | 'stream' | 'own';

/**
 * What rolls in under the title, step by step. Each list belongs to the import step the server is
 * really on, so the words follow the work; within a step they take turns.
 */
const PHRASES: Record<BuildKind, Partial<Record<ImportStage, string[]>>> = {
  link: {
    queued: ['Lining things up', 'Getting ready'],
    fetching: ['Finding the post', 'Grabbing the video', 'Loading'],
    reading: ['Reading the caption', 'Spotting exercise names', 'Noting reps and sets'],
    watching: ['Watching the moves', 'Reading stills', 'Matching moves to the video'],
    structuring: ['Thinking', 'Timing each move', 'Adding rest breaks', 'Writing your workout', 'Almost there'],
  },
  stream: {
    queued: ['Lining things up', 'Getting ready'],
    fetching: ['Opening the post', 'Getting the stills', 'Loading'],
    reading: ['Reading the caption', 'Spotting exercise names', 'Noting reps and sets'],
    watching: ['Reading stills', 'Spotting each move', 'Matching moves to stills'],
    structuring: ['Thinking', 'Timing each move', 'Adding rest breaks', 'Writing your workout', 'Almost there'],
  },
  own: {
    queued: ['Lining things up', 'Getting ready'],
    fetching: ['Preparing your video', 'Uploading', 'Loading'],
    reading: ['Listening to what you say', 'Picking up the details', 'Noting reps and sets'],
    watching: ['Watching the moves', 'Reading stills', 'Spotting each move'],
    structuring: ['Thinking', 'Timing each move', 'Adding rest breaks', 'Writing your workout', 'Almost there'],
  },
};

/** A new line every so often: slow enough to read, quick enough to feel busy. */
const LINE_EVERY = 1700;
const LINE_H = 28;
/** Lines on screen at once: the newest, and two older ones fading as they rise. */
const VISIBLE = 3;
const SLOT_OPACITY = [1, 0.42, 0.16] as const;

/**
 * The import at work: a big "Building workout" title with a sheen sweeping through it, status
 * lines rolling in below, then the card. When it's ready only the title and the card stay.
 * Shared by the Save a workout screen and the intro, so both show exactly the same thing.
 */
export function BuildingProgress({ stage, kind = 'link' }: { stage: ImportStage; kind?: BuildKind }) {
  const done = stage === 'done';
  return (
    <View className="gap-6">
      <View className="gap-3">
        <SheenTitle text={done ? 'Workout ready' : 'Building workout'} active={!done} />
        <RollingLines stage={stage} kind={kind} />
      </View>
      <BuildNote done={done} />
    </View>
  );
}

/** Under the title: it's safe to leave while it works; where it went once it's ready. */
function BuildNote({ done }: { done: boolean }) {
  return (
    <View className="flex-row items-center gap-3 rounded-[22px] bg-surface px-4 py-4 shadow-surface">
      <Icon icon={done ? Check : Info} size={20} color={done ? 'foreground' : 'muted'} />
      <AppText variant="body" className="min-w-0 flex-1 text-muted">
        {done ? 'It’s in your library too.' : 'You can close this. It’ll be in your library in about a minute.'}
      </AppText>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Title with a sheen                                                  */
/* ------------------------------------------------------------------ */

/** The sheen's bands, widest and faintest first, so the light has soft edges without a mask. */
const WIDEST = 160;
const BANDS = [
  { width: WIDEST, opacity: 0.18 },
  { width: 120, opacity: 0.3 },
  { width: 84, opacity: 0.45 },
  { width: 52, opacity: 0.65 },
  { width: 24, opacity: 1 },
];
const SWEEP_MS = 1500;
const SWEEP_PAUSE = 450;

function SheenTitle({ text, active }: { text: string; active: boolean }) {
  const reduceMotion = useReducedMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const p = useSharedValue(0);
  const glow = useSharedValue(1);

  useEffect(() => {
    if (!active) {
      cancelAnimation(p);
      cancelAnimation(glow);
      p.value = 0;
      glow.value = withTiming(1, { duration: DURATION.base, easing: EASE_OUT });
      return;
    }
    if (reduceMotion) {
      // No travel: the title breathes instead.
      glow.value = withRepeat(withTiming(0.55, { duration: 1100, easing: EASE_IN_OUT }), -1, true);
      return;
    }
    p.value = 0;
    p.value = withRepeat(
      withSequence(withTiming(1, { duration: SWEEP_MS, easing: EASE_IN_OUT }), withTiming(1, { duration: SWEEP_PAUSE }), withTiming(0, { duration: 0 })),
      -1,
    );
  }, [active, reduceMotion, p, glow]);

  const baseA = useAnimatedStyle(() => ({ opacity: glow.value }));

  return (
    <View onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} accessibilityRole="header" accessibilityLabel={text}>
      <Animated.View style={baseA}>
        <AppText variant="hero">{text}</AppText>
      </Animated.View>
      {active && !reduceMotion && size.w > 0
        ? BANDS.map((b) => <SheenBand key={b.width} p={p} band={b.width} opacity={b.opacity} w={size.w} h={size.h} text={text} />)
        : null}
    </View>
  );
}

/** One window of the sheen: a strip that slides across, showing the title in the bright colour inside it. */
function SheenBand({ p, band, opacity, w, h, text }: { p: SharedValue<number>; band: number; opacity: number; w: number; h: number; text: string }) {
  // The window's left edge, from fully off the left to fully off the right.
  const left = (v: number) => {
    'worklet';
    return interpolate(v, [0, 1], [-WIDEST, w + WIDEST]) - band / 2;
  };
  const windowA = useAnimatedStyle(() => ({ transform: [{ translateX: left(p.value) }] }));
  const textA = useAnimatedStyle(() => ({ transform: [{ translateX: -left(p.value) }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, width: band, height: h, overflow: 'hidden', opacity }, windowA]}>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, width: w }, textA]}>
        <AppText variant="hero" className="text-violet" importantForAccessibility="no" accessibilityElementsHidden>
          {text}
        </AppText>
      </Animated.View>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* Rolling status lines                                                */
/* ------------------------------------------------------------------ */

type Line = { id: number; text: string };

function RollingLines({ stage, kind }: { stage: ImportStage; kind: BuildKind }) {
  const done = stage === 'done' || stage === 'failed';
  const [lines, setLines] = useState<Line[]>([]);
  const nextId = useRef(0);
  const turn = useRef(0);
  const list = PHRASES[kind][stage] ?? PHRASES[kind].queued!;

  // A new step starts with its own first line, right away.
  useEffect(() => {
    if (done) return;
    turn.current = 0;
    const push = () => {
      const text = list[turn.current % list.length] ?? '';
      turn.current += 1;
      setLines((ls) => (ls[ls.length - 1]?.text === text ? ls : [...ls, { id: nextId.current++, text }].slice(-(VISIBLE + 1))));
    };
    push();
    const t = setInterval(push, LINE_EVERY);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, kind, done]);

  // The box grows a line at a time (no empty gap under the title at the start), and folds away
  // when it's ready, leaving the title and the card.
  const rows = done ? 0 : Math.min(lines.length, VISIBLE);
  const height = useSharedValue(0);
  useEffect(() => {
    height.value = withTiming(rows * LINE_H, { duration: done ? DURATION.slow : 520, easing: EASE_OUT });
  }, [rows, done, height]);
  const boxA = useAnimatedStyle(() => ({ height: height.value, opacity: done ? withTiming(0, { duration: DURATION.slow }) : 1 }));

  return (
    <Animated.View style={[{ overflow: 'hidden' }, boxA]} accessibilityLiveRegion="polite">
      {lines.map((l, i) => (
        <RollingLine key={l.id} text={l.text} slot={lines.length - 1 - i} />
      ))}
    </Animated.View>
  );
}

/** One status line. Slot 0 is the newest, at the bottom; older ones rise and fade, the fourth leaves. */
function RollingLine({ text, slot }: { text: string; slot: number }) {
  const reduceMotion = useReducedMotion();
  // Arrives from one line below the bottom slot.
  const pos = useSharedValue(reduceMotion ? slot : -1);
  useEffect(() => {
    // Reduced motion: lines swap places without travelling, the fade still shows the change.
    pos.value = reduceMotion ? slot : withTiming(slot, { duration: 520, easing: EASE_OUT });
  }, [slot, pos, reduceMotion]);
  const a = useAnimatedStyle(() => {
    // Anchored to the bottom of the box: slot 0 sits on it, a new line starts one row below.
    const y = -pos.value * LINE_H;
    const opacity = interpolate(pos.value, [-1, 0, 1, 2, 3], [0, SLOT_OPACITY[0], SLOT_OPACITY[1], SLOT_OPACITY[2], 0], 'clamp');
    return { opacity, transform: [{ translateY: y }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height: LINE_H, justifyContent: 'center' }, a]}>
      <AppText variant="body" className={slot === 0 ? 'text-foreground' : 'text-muted'} numberOfLines={1}>
        {text}
        {slot === 0 ? '…' : ''}
      </AppText>
    </Animated.View>
  );
}
