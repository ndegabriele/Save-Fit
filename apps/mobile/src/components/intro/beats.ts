import { useEffect, useRef } from 'react';
import { cancelAnimation, Easing, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { introSound, type IntroSound } from '@/lib/feedback';
import { EASE_IN_OUT, EASE_OUT } from '@/lib/motion';

/**
 * Each intro slide is one short score: a list of beats, each starting its motion and its sound at the
 * same instant (the same JS tick starts the animation and the player), so what you hear lands with
 * what you see. Every moving part is a 0→1 progress value: a slide resets to 0 when it leaves and
 * replays from the top when it comes back; with Reduce Motion everything is set to 1 and the stage
 * fades in, with no sounds. No haptics: nothing here is the person's own action
 * (only the buttons they press tap back).
 */
export type Beat = [at: number, run: () => void];

/** Silenced from the intro's speaker button (for this viewing only; Settings keeps its own switch). */
let muted = false;
export const setIntroMuted = (m: boolean) => {
  muted = m;
  if (m) introSound.stop();
};

export function sound(k: IntroSound, gain = 1, at = 0) {
  if (!muted) introSound.play(k, gain, at);
}

// Durations (ms). Routine entrances stay under 300; the slide's one authored move takes longer.
export const MS = { pop: 520, enter: 560, move: 680, focal: 760, exit: 320 } as const;

/** Ease out to `to` (arrivals). */
export const arrive = (v: SharedValue<number>, ms: number = MS.enter, to = 1) => {
  v.value = withTiming(to, { duration: ms, easing: EASE_OUT });
};
/** Ease in-out to `to` (things travelling across the stage). */
export const travel = (v: SharedValue<number>, ms: number = MS.move, to = 1) => {
  v.value = withTiming(to, { duration: ms, easing: EASE_IN_OUT });
};
/**
 * Snaps into its slot on the grid: fast out, one small overshoot, settled at once (the keynote look,
 * used for things that land in a row or a grid, never for a whole screen).
 */
export const snap = (v: SharedValue<number>, ms = 340, to = 1) => {
  v.value = withTiming(to, { duration: ms, easing: Easing.out(Easing.back(1.3)) });
};
/** Settles without overshoot: nothing here was flung, so nothing bounces. */
export const land = (v: SharedValue<number>, to = 1) => {
  v.value = withSpring(to, { duration: MS.pop, dampingRatio: 1 });
};
/** Constant speed (a timer ring), looping. */
export const loopLinear = (v: SharedValue<number>, ms: number) => {
  v.value = 0;
  v.value = withRepeat(withTiming(1, { duration: ms, easing: Easing.linear }), -1, false);
};
/** Slow breathing float for idle parts once a slide has played (−1..1). */
export const float = (v: SharedValue<number>, ms: number, delay = 0) => {
  v.value = withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: ms, easing: EASE_IN_OUT }), withTiming(-1, { duration: ms, easing: EASE_IN_OUT })), -1, false));
};
/** A press: quick dip and back. */
export const press = (v: SharedValue<number>) => {
  v.value = withSequence(withTiming(1, { duration: 120, easing: EASE_OUT }), withTiming(0, { duration: 320, easing: EASE_OUT }));
};

/**
 * Runs a slide's beats while it is the active slide.
 * `values` are the slide's progress values (reset to 0 on leave; set to their end in Reduce Motion).
 * Returns the stage's opacity for Reduce Motion's fade.
 */
export function useBeats(active: boolean, values: SharedValue<number>[], beats: Beat[], ends?: Map<SharedValue<number>, number>) {
  const reduced = useReducedMotion();
  const stage = useSharedValue(1);
  const latest = useRef({ values, beats, ends });
  latest.current = { values, beats, ends };

  useEffect(() => {
    const { values: vs, beats: bs, ends: e } = latest.current;
    vs.forEach((v) => {
      cancelAnimation(v);
      v.value = 0;
    });
    if (!active) return;
    if (reduced) {
      vs.forEach((v) => (v.value = e?.get(v) ?? 1));
      stage.value = 0;
      stage.value = withTiming(1, { duration: 300 });
      return;
    }
    const timers = bs.map(([at, run]) => setTimeout(run, at));
    return () => timers.forEach(clearTimeout);
  }, [active, reduced, stage]);

  return stage;
}
