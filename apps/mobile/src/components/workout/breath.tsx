import { useEffect } from 'react';
import {
  cancelAnimation,
  Easing,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

/** One full breath during rest: 3 s in, 3 s out (Nick, 2026-12-07: slow eased growth and deflation; 8 s felt too slow). */
export const BREATH_MS = 6000;
const FADE_MS = 700;

/**
 * Rest breathing, 0 (out) .. 1 (in), as a shared value.
 *
 * Read from the clock, not a withRepeat, so the breath keeps one steady rhythm across rest -> get ready
 * and anything else that breathes later stays in step with the glow.
 * The curve is (1 - cos) / 2: a sine ease-in-out, so it never starts or stops sharply.
 * Starting and stopping fade the depth in and out over 700 ms, so nothing pops. Paused, ended or
 * reduced motion: it settles to 0 and the frame callback stops.
 */
export function useBreath(active: boolean): SharedValue<number> {
  const reduced = useReducedMotion();
  const run = active && !reduced;
  const depth = useSharedValue(0);
  const breath = useSharedValue(0);

  const frame = useFrameCallback(() => {
    const phase = (Date.now() % BREATH_MS) / BREATH_MS;
    breath.value = (depth.value * (1 - Math.cos(phase * 2 * Math.PI))) / 2;
  }, false);

  useEffect(() => {
    cancelAnimation(depth);
    depth.value = withTiming(run ? 1 : 0, { duration: FADE_MS, easing: Easing.inOut(Easing.sin) });
    if (run) {
      frame.setActive(true);
      return;
    }
    // Keep the clock running while the depth fades out, so it settles instead of freezing mid-breath.
    const t = setTimeout(() => {
      frame.setActive(false);
      breath.value = 0;
    }, FADE_MS + 50);
    return () => clearTimeout(t);
  }, [run]);

  return breath;
}
