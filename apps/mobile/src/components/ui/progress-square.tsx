import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useColor } from '@/lib/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

export interface ProgressSquareProps {
  /** 0..1 */
  progress: number;
  size: number;
  /** Corner radius of the tile it traces (36 = rounded-3xl in this theme, like the small reps tile). */
  radius?: number;
  stroke?: number;
  color?: string;
  /** Tile colour underneath the stroke. */
  fill?: string;
  children?: React.ReactNode;
  stepMs?: number;
}

/**
 * The compact timer: the same rounded-square tile as the compact reps, with the time running
 * round its edge clockwise from the top centre. Progress animates linearly, like ProgressRing.
 */
export function ProgressSquare({ progress, size, radius = 36, stroke = 8, color = 'accent', fill = 'default', children, stepMs = 250 }: ProgressSquareProps) {
  const c = useColor(color);
  const bg = useColor(fill);
  const i = stroke / 2;
  const r = Math.max(0, radius - i);
  const lo = i;
  const hi = size - i;
  const mid = size / 2;
  // Clockwise from the top centre, so it starts where a clock hand would.
  const d = [
    `M ${mid} ${lo}`,
    `H ${hi - r}`,
    `A ${r} ${r} 0 0 1 ${hi} ${lo + r}`,
    `V ${hi - r}`,
    `A ${r} ${r} 0 0 1 ${hi - r} ${hi}`,
    `H ${lo + r}`,
    `A ${r} ${r} 0 0 1 ${lo} ${hi - r}`,
    `V ${lo + r}`,
    `A ${r} ${r} 0 0 1 ${lo + r} ${lo}`,
    'Z',
  ].join(' ');
  const length = 4 * (size - 2 * i - 2 * r) + 2 * Math.PI * r;
  const p = useSharedValue(progress);

  useEffect(() => {
    if (progress < p.value - 0.02) p.value = progress;
    else p.value = withTiming(progress, { duration: stepMs, easing: Easing.linear });
  }, [progress, stepMs, p]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: length * (1 - Math.min(1, Math.max(0, p.value))),
  }));

  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: bg }} className="items-center justify-center">
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <AnimatedPath
          d={d}
          stroke={c}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${length} ${length}`}
          animatedProps={animatedProps}
        />
      </Svg>
      {children}
    </View>
  );
}
