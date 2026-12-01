import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedProps, useSharedValue, withTiming, cancelAnimation, Easing, type SharedValue } from 'react-native-reanimated';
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
  /** Changes whenever the timer starts over (see useTimerProgress). */
  timerKey?: string | number;
}

/**
 * Timer progress as a shared value, drawn on the UI thread.
 *
 * With `endsAt` it runs linearly to 1 by that time, so the screen only re-renders when the number
 * changes. When the end moves a little (the countdown re-syncing to the coach's voice), it carries on
 * from where it is at the new speed: a timer's ring only ever moves forward. It restarts from
 * `progress` only when `timerKey` changes (a new step, pause, resume, +time).
 *
 * Without `endsAt` (paused, a stopwatch, the start countdown waiting for the voice) it eases forward
 * to `progress` over `stepMs`, and waits rather than stepping back. A big drop (a stopwatch going
 * round again) still resets. Shared by the ring and the square.
 */
export function useTimerProgress(
  progress: number,
  endsAt: number | null | undefined,
  stepMs: number,
  timerKey?: string | number,
): SharedValue<number> {
  const p = useSharedValue(clamp(progress));
  // No end seen yet, so a timer that's already running when this mounts starts its sweep.
  const last = useRef<{ key: string | number | undefined; endsAt: number | null }>({ key: timerKey, endsAt: null });
  useEffect(() => {
    const target = clamp(progress);
    const restarted = timerKey !== last.current.key;
    const endMoved = (endsAt ?? null) !== last.current.endsAt;
    last.current = { key: timerKey, endsAt: endsAt ?? null };
    const left = endsAt ? endsAt - Date.now() : 0;
    if (left > 0) {
      if (restarted) {
        cancelAnimation(p);
        p.value = target;
      }
      if (restarted || endMoved) p.value = withTiming(1, { duration: left, easing: Easing.linear });
      return;
    }
    cancelAnimation(p);
    if (restarted || target < p.value - 0.25) p.value = target;
    else if (target > p.value) p.value = withTiming(target, { duration: stepMs, easing: Easing.linear });
  }, [progress, endsAt, stepMs, timerKey, p]);
  return p;
}

function clamp(n: number) {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
}

/** Circular timer ring. Progress animates linearly (constant motion = linear). */
export function ProgressRing({ progress, size, stroke = 14, color = 'accent', track = 'default', children, stepMs = 250, endsAt, timerKey }: ProgressRingProps) {
  const c = useColor(color);
  const t = useColor(track);
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const p = useTimerProgress(progress, endsAt, stepMs, timerKey);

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
