import { useEffect, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { toHex, useColor } from '@/lib/theme';

/** One full breath during rest: ~4 s in, ~4 s out (Nick, 2026-12-07: slow growth and deflation, eased). */
export const BREATH_MS = 8000;
const FADE_MS = 700;

/**
 * Rest breathing, 0 (out) .. 1 (in), as a shared value.
 *
 * Read from the clock, not a withRepeat, so every piece that breathes (the glow at the bottom, the halo
 * and ring round the timer) swells and settles together even though they start at different moments.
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

/**
 * A soft glow in the rest colour (theme token 'violet') behind the rest timer, breathing with it:
 * it grows and brightens on the in-breath and sinks back on the out-breath. No edge, never takes touches.
 * `size` is the timer's size; the halo reaches `reach` times past it.
 */
export function BreathHalo({ size, breath, reach = 1.3, square = false }: { size: number; breath: SharedValue<number>; reach?: number; square?: boolean }) {
  const violet = toHex(useColor('violet'));
  // Unique per halo: the video page and the controls page can both show one.
  const id = `breath${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const d = Math.round(size * reach);
  // Where the timer's edge falls on the gradient (a rounded square reaches a little further out on its corners).
  const edge = (1 / reach) * (square ? 1.05 : 1);
  const style = useAnimatedStyle(() => ({
    opacity: 0.35 + breath.value * 0.65,
    transform: [{ scale: 0.9 + breath.value * 0.18 }],
  }));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
      <Animated.View style={[{ width: d, height: d }, style]}>
        <Svg width={d} height={d}>
          <Defs>
            <RadialGradient id={id} cx="50%" cy="50%" r="50%">
              {/* A faint tint inside the timer, strongest at its edge, then many soft stops out to nothing. */}
              <Stop offset={0} stopColor={violet} stopOpacity={0.1} />
              <Stop offset={edge * 0.85} stopColor={violet} stopOpacity={0.22} />
              <Stop offset={edge} stopColor={violet} stopOpacity={0.5} />
              <Stop offset={edge + (1 - edge) * 0.4} stopColor={violet} stopOpacity={0.2} />
              <Stop offset={edge + (1 - edge) * 0.75} stopColor={violet} stopOpacity={0.06} />
              <Stop offset={1} stopColor={violet} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={d} height={d} fill={`url(#${id})`} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** Scales its child with the breath: a gentle swell (up to +5 %) on the in-breath. */
export function Breathe({ breath, children }: { breath: SharedValue<number>; children: React.ReactNode }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 + breath.value * 0.05 }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
