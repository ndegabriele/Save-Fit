import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedProps, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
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
 * Timer progress as a shared value, worked out on the UI thread every frame from the clock.
 *
 * With `endsAt` it runs linearly to 1 by that time, so the screen only re-renders when the number
 * changes. When the end moves a little (the countdown re-syncing to the coach's voice), it carries on
 * from where it is at the new speed: a timer's ring only ever moves forward, and it is full exactly
 * when the timer reaches 0. It restarts from `progress` only when `timerKey` changes (a new step,
 * pause, resume, +time).
 *
 * Without `endsAt` (paused, a stopwatch, the start countdown waiting for the voice) it eases forward
 * to `progress` over `stepMs`, and waits rather than stepping back. A big drop (a stopwatch going
 * round again) still resets. Shared by the ring and the square.
 *
 * Why not withTiming: re-aiming a running withTiming (which the voice re-sync does several times a
 * second) made Reanimated start the new animation from a stale frame time, so the ring leapt ahead
 * and closed seconds early. Here the value is always "where it was when re-aimed, plus the share of
 * time gone since", so there is nothing to go stale.
 */
export function useTimerProgress(
  progress: number,
  endsAt: number | null | undefined,
  stepMs: number,
  timerKey?: string | number,
): SharedValue<number> {
  const p = useSharedValue(clamp(progress));
  // The current leg: from `fromV` at `fromT` to `goal` at `endT` (epoch ms). endT 0 = standing still.
  const fromV = useSharedValue(clamp(progress));
  const goal = useSharedValue(clamp(progress));
  const fromT = useSharedValue(0);
  const endT = useSharedValue(0);

  useFrameCallback(() => {
    if (endT.value <= 0) return;
    const now = Date.now();
    const span = endT.value - fromT.value;
    const k = span > 0 ? Math.min(1, Math.max(0, (now - fromT.value) / span)) : 1;
    p.value = fromV.value + (goal.value - fromV.value) * k;
    if (k >= 1) endT.value = 0;
  });

  // No end seen yet, so a timer that's already running when this mounts starts its sweep.
  const last = useRef<{ key: string | number | undefined; endsAt: number | null }>({ key: timerKey, endsAt: null });
  useEffect(() => {
    const target = clamp(progress);
    const restarted = timerKey !== last.current.key;
    const end = endsAt ?? null;
    const endMoved = end !== last.current.endsAt;
    last.current = { key: timerKey, endsAt: end };
    const running = end !== null && end > Date.now();
    if (running && !restarted && !endMoved) return;
    scheduleOnUI(
      (t: number, end: number | null, running: boolean, restarted: boolean, stepMs: number) => {
        'worklet';
        const now = Date.now();
        // Where the ring is right now (mid-leg included).
        let cur = p.value;
        if (endT.value > 0) {
          const span = endT.value - fromT.value;
          const k = span > 0 ? Math.min(1, Math.max(0, (now - fromT.value) / span)) : 1;
          cur = fromV.value + (goal.value - fromV.value) * k;
        }
        if (running && end !== null) {
          fromV.value = restarted ? t : cur;
          goal.value = 1;
          fromT.value = now;
          endT.value = end;
          p.value = fromV.value;
          return;
        }
        if (restarted || t < cur - 0.25) {
          // Snap: a new timer, or a stopwatch going round again.
          endT.value = 0;
          fromV.value = t;
          goal.value = t;
          p.value = t;
        } else if (t > cur) {
          fromV.value = cur;
          goal.value = t;
          fromT.value = now;
          endT.value = now + stepMs;
        } else {
          // Never step back: wait here until the clock catches up.
          endT.value = 0;
          p.value = cur;
        }
      },
      target,
      end,
      running,
      restarted,
      stepMs,
    );
  }, [progress, endsAt, stepMs, timerKey, p, fromV, goal, fromT, endT]);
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
