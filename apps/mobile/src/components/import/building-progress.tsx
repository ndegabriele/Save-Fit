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
import { EquipmentIcon } from '@/components/ui/equipment-icon';
import { BoldCheck } from '@/components/ui/bold-check';
import { AppText } from '@/components/ui/text';
import type { ImportStage } from '@/lib/api';
import { EQUIPMENT_ICONS } from '@/lib/equipment-icons';
import { EASE_IN_OUT } from '@/lib/motion';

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

/**
 * The import at work, centred on the screen: a theme-coloured circle with the equipment icons
 * sliding through it, "Preparing your workout" under it with a slow sheen, and status lines rolling
 * in below. When it's ready the circle shows a tick, the lines fold away and only the circle and
 * the title stay. Every movement eases in and out (Nick, Dec 8). Shared by the Save a workout
 * screen and the intro, so both show exactly the same thing.
 */
export function BuildingProgress({ stage, kind = 'link' }: { stage: ImportStage; kind?: BuildKind }) {
  const done = stage === 'done';
  return (
    <View className="w-full items-center gap-8">
      <EquipmentCircle done={done} />
      <View className="w-full items-center gap-3">
        <SheenTitle text={done ? 'Workout ready' : 'Preparing your workout'} active={!done} />
        <RollingLines stage={stage} kind={kind} />
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Circle of equipment                                                 */
/* ------------------------------------------------------------------ */

const CIRCLE = 112;
const ICON = 52;
/** The workout player's Done tick, the same size as on the finish screen's disc relative to it. */
const TICK = 52;
/** Every drawn piece of equipment (not the generic one), in the app's own order. */
const ICONS = Object.keys(EQUIPMENT_ICONS).filter((k) => k !== 'Other');
const ICON_HOLD = 850;
const ICON_SLIDE = 550;

function EquipmentCircle({ done }: { done: boolean }) {
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const x = useSharedValue(0);
  const tick = useSharedValue(0);

  // One icon at a time: it holds, then the strip slides on to the next.
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setIndex((i) => i + 1), ICON_HOLD + ICON_SLIDE);
    return () => clearInterval(t);
  }, [done]);

  useEffect(() => {
    const at = index % ICONS.length;
    if (reduceMotion) {
      x.value = -at * CIRCLE;
      return;
    }
    // The strip ends with the first icon again, so the loop jumps back to the start unseen.
    const target = at === 0 && index > 0 ? ICONS.length : at;
    x.value = withTiming(-target * CIRCLE, { duration: ICON_SLIDE, easing: EASE_IN_OUT }, (finished) => {
      if (finished && target === ICONS.length) x.value = 0;
    });
  }, [index, reduceMotion, x]);

  // Ready: the icons fade out and the player's Done tick is drawn on, left to right, as the done
  // chime plays (the import runner plays it the moment the workout arrives, which is this render),
  // while one soft ring breathes out behind the circle, as on the finish screen.
  const ring = useSharedValue(0);
  useEffect(() => {
    if (!done) return;
    if (reduceMotion) {
      tick.value = withTiming(1, { duration: 300, easing: EASE_IN_OUT });
      return;
    }
    tick.value = withTiming(1, { duration: 420, easing: EASE_IN_OUT });
    ring.value = withTiming(1, { duration: 1000, easing: EASE_IN_OUT });
  }, [done, reduceMotion, tick, ring]);

  const stripA = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], opacity: 1 - Math.min(1, tick.value * 2) }));
  const wipeA = useAnimatedStyle(() => ({ width: TICK * (reduceMotion ? 1 : tick.value), opacity: reduceMotion ? tick.value : 1 }));
  const settleA = useAnimatedStyle(() => ({ transform: [{ scale: 0.9 + 0.1 * tick.value }] }));
  const haloA = useAnimatedStyle(() => ({ opacity: 0.35 * 4 * ring.value * (1 - ring.value), transform: [{ scale: 1 + 0.4 * ring.value }] }));

  return (
    <View style={{ width: CIRCLE, height: CIRCLE }} className="items-center justify-center">
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2 }, haloA]} className="bg-violet" />
      <View className="items-center justify-center overflow-hidden rounded-full bg-violet" style={{ width: CIRCLE, height: CIRCLE }}>
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0, height: CIRCLE, flexDirection: 'row' }, stripA]}>
          {[...ICONS, ICONS[0]!].map((name, i) => (
            <View key={`${name}-${i}`} style={{ width: CIRCLE, height: CIRCLE, alignItems: 'center', justifyContent: 'center' }}>
              <EquipmentIcon name={name} size={ICON} color="violet-foreground" />
            </View>
          ))}
        </Animated.View>
        <Animated.View pointerEvents="none" style={[{ width: TICK, height: TICK }, settleA]}>
          <Animated.View style={[{ height: TICK, overflow: 'hidden' }, wipeA]}>
            <BoldCheck size={TICK} color="violet-foreground" />
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Title with a sheen                                                  */
/* ------------------------------------------------------------------ */

/**
 * The sheen: many wide, very faint bands stacked, widest first. Each adds a little colour, so the
 * light builds up softly towards its middle and has no visible edge (a blur, without a mask).
 */
const WIDEST = 320;
const BANDS = [320, 270, 220, 175, 135, 100, 70, 44].map((width) => ({ width, opacity: 0.06 }));
const SWEEP_MS = 3200;
const SWEEP_PAUSE = 1800;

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
      glow.value = withTiming(1, { duration: 400, easing: EASE_IN_OUT });
      return;
    }
    if (reduceMotion) {
      // No travel: the title breathes instead.
      glow.value = withRepeat(withTiming(0.7, { duration: 1600, easing: EASE_IN_OUT }), -1, true);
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
    <View className="w-full" onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} accessibilityRole="header" accessibilityLabel={text}>
      <Animated.View style={baseA}>
        <AppText variant="display" className="text-center">
          {text}
        </AppText>
      </Animated.View>
      {active && !reduceMotion && size.w > 0
        ? BANDS.map((b) => <SheenBand key={b.width} p={p} band={b.width} opacity={b.opacity} w={size.w} h={size.h} text={text} />)
        : null}
    </View>
  );
}

/** One window of the sheen: a strip that slides across, showing the title in the theme colour inside it. */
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
        <AppText variant="display" className="text-center text-violet" importantForAccessibility="no" accessibilityElementsHidden>
          {text}
        </AppText>
      </Animated.View>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* Rolling status lines                                                */
/* ------------------------------------------------------------------ */

/** A new line every so often: slow enough to read without hurry. */
const LINE_EVERY = 2600;
const LINE_MOVE = 900;
const LINE_H = 28;
/** Lines on screen at once: the newest, and the one before it fading as it rises. */
const VISIBLE = 2;
const SLOT_OPACITY = [1, 0.35] as const;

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

  // Always two rows tall while it works, so the centred stack never shifts; folds away when it's ready.
  const height = useSharedValue(VISIBLE * LINE_H);
  const fade = useSharedValue(1);
  useEffect(() => {
    height.value = withTiming(done ? 0 : VISIBLE * LINE_H, { duration: 600, easing: EASE_IN_OUT });
    fade.value = withTiming(done ? 0 : 1, { duration: 400, easing: EASE_IN_OUT });
  }, [done, height, fade]);
  const boxA = useAnimatedStyle(() => ({ height: height.value, opacity: fade.value }));

  return (
    <Animated.View style={[{ overflow: 'hidden', alignSelf: 'stretch' }, boxA]} accessibilityLiveRegion="polite">
      {lines.map((l, i) => (
        <RollingLine key={l.id} text={l.text} slot={lines.length - 1 - i} />
      ))}
    </Animated.View>
  );
}

/** One status line. Slot 0 is the newest, at the bottom; the one before rises and fades, the next leaves. */
function RollingLine({ text, slot }: { text: string; slot: number }) {
  const reduceMotion = useReducedMotion();
  // Arrives from one line below the bottom slot.
  const pos = useSharedValue(reduceMotion ? slot : -1);
  useEffect(() => {
    // Reduced motion: lines swap places without travelling, the fade still shows the change.
    pos.value = reduceMotion ? slot : withTiming(slot, { duration: LINE_MOVE, easing: EASE_IN_OUT });
  }, [slot, pos, reduceMotion]);
  const a = useAnimatedStyle(() => {
    // Anchored to the bottom of the box: slot 0 sits on it, a new line starts one row below.
    const y = -pos.value * LINE_H;
    const opacity = interpolate(pos.value, [-1, 0, 1, 2], [0, SLOT_OPACITY[0], SLOT_OPACITY[1], 0], 'clamp');
    return { opacity, transform: [{ translateY: y }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height: LINE_H, justifyContent: 'center' }, a]}>
      <AppText variant="body" className="text-center text-muted" numberOfLines={1}>
        {text}
        {slot === 0 ? '…' : ''}
      </AppText>
    </Animated.View>
  );
}
