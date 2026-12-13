import { useEffect, useRef } from 'react';
import { cancelAnimation, Easing, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { introSound, type IntroSound } from '@/lib/feedback';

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

// Durations (ms). Unhurried and the same everywhere (Nick, 2026-12-12: smooth and consistent, never rushed):
// things arrive in `enter`, screens and scrolls travel in `move`, the band of light crosses in `glint`.
export const MS = { pop: 520, enter: 1100, move: 1400, focal: 1200, exit: 320, scroll: 3000 } as const;

/**
 * The intro's two curves (Nick, 2026-12-13: "much smoother, with more easing"): a long, soft
 * ease-out for things arriving, and a gentle slow-in, slow-out for anything travelling, so nothing
 * starts or stops abruptly. Gentler than the app's own UI curves on purpose: the intro is watched, not used.
 */
export const GLIDE_OUT = Easing.bezier(0.33, 1, 0.68, 1);
export const GLIDE = Easing.bezier(0.65, 0, 0.35, 1);

/** Ease out to `to` (arrivals). */
export const arrive = (v: SharedValue<number>, ms: number = MS.enter, to = 1) => {
  v.value = withTiming(to, { duration: ms, easing: GLIDE_OUT });
};
/** Ease in-out to `to` (things travelling across the stage). */
export const travel = (v: SharedValue<number>, ms: number = MS.move, to = 1) => {
  v.value = withTiming(to, { duration: ms, easing: GLIDE });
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
  v.value = withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: ms, easing: GLIDE }), withTiming(-1, { duration: ms, easing: GLIDE })), -1, false));
};
/** A press: quick dip and back. */
export const press = (v: SharedValue<number>) => {
  v.value = withSequence(withTiming(1, { duration: 180, easing: GLIDE }), withTiming(0, { duration: 480, easing: GLIDE_OUT }));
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
