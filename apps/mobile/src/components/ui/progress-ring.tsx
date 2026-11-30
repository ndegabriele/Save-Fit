import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedProps, useSharedValue, withTiming, Easing, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { useColor } from '@/lib/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export interface ProgressRingProps {
  /** 0..1 */
  progress: number;
  size: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: React.ReactNode;
  /** Duration of each progress step when there's no `endsAt` (e.g. a stopwatch updated once a second). */
  stepMs?: number;
  /** When a running timer reaches the end (epoch ms): the ring then sweeps to full on its own, on the UI thread. */
  endsAt?: number | null;
}

/**
 * Timer progress as a shared value. With `endsAt` it runs linearly to 1 by that time, so the
 * screen only needs to re-render when the number changes; without it (paused, a stopwatch) it eases
 * to `progress` over `stepMs`. Jumps back (a new step) happen at once. Shared by the ring and the square.
 */
export function useTimerProgress(progress: number, endsAt: number | null | undefined, stepMs: number): SharedValue<number> {
  const p = useSharedValue(progress);
  useEffect(() => {
    if (progress < p.value - 0.02) p.value = progress;
    const left = endsAt ? endsAt - Date.now() : 0;
    if (left > 0) p.value = withTiming(1, { duration: left, easing: Easing.linear });
    else p.value = withTiming(progress, { duration: stepMs, easing: Easing.linear });
  }, [progress, endsAt, stepMs, p]);
  return p;
}

/** Circular timer ring. Progress animates linearly (constant motion = linear). */
export function ProgressRing({ progress, size, stroke = 14, color = 'accent', track = 'default', children, stepMs = 250, endsAt }: ProgressRingProps) {
  const c = useColor(color);
  const t = useColor(track);
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const p = useTimerProgress(progress, endsAt, stepMs);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - Math.min(1, Math.max(0, p.value))),
  }));

  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t} strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={c}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${circumference} ${circumference}`}
          animatedProps={animatedProps}
        />
      </Svg>
      {children}
    </View>
  );
}
