import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { DURATION, EASE_DRAWER } from '@/lib/motion';

/** Space between the outgoing and incoming slide, like the gap between cards in a carousel. */
const GAP = 20;

/**
 * A carousel step between two versions of the same thing: when `index` changes, the old one slides
 * out and the new one slides in from the other side, locked together. Forward (index up) moves
 * left, back moves right. Both slides share one progress value on one curve, so they never drift apart.
 *
 * The incoming slide is the live `children` (same tree, so a video in it keeps playing); the outgoing
 * one is `ghost`, a still copy of what was shown before (defaults to the old children).
 * A new step mid-slide starts a fresh slide from the newest pair. Reduced motion: a crossfade, no movement.
 */
export function SlideSwap({
  index,
  children,
  ghost,
  style,
}: {
  index: number;
  children: ReactNode;
  ghost?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const [out, setOut] = useState<ReactNode>(null);
  const last = useRef({ index, ghost: ghost ?? children });
  // 0 = settled; 1 = new slide fully off to the side it comes from.
  const p = useSharedValue(0);
  const dir = useSharedValue(1);

  useLayoutEffect(() => {
    const prev = last.current;
    if (prev.index === index || width === 0) return;
    setOut(prev.ghost);
    dir.value = index > prev.index ? 1 : -1;
    p.value = 1;
    p.value = withTiming(0, { duration: reduced ? DURATION.fast : DURATION.slow, easing: EASE_DRAWER }, (done) => {
      if (done) scheduleOnRN(setOut, null);
    });
    // Only a new step starts a slide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  // After the effect above has read the previous step, remember this one (runs after it, every commit).
  useLayoutEffect(() => {
    last.current = { index, ghost: ghost ?? children };
  });

  const span = width + GAP;
  const inStyle = useAnimatedStyle(() =>
    reduced ? { opacity: 1 - p.value } : { transform: [{ translateX: dir.value * p.value * span }] },
  );
  const outStyle = useAnimatedStyle(() =>
    reduced ? { opacity: p.value } : { transform: [{ translateX: -dir.value * (1 - p.value) * span }] },
  );

  return (
    <View style={style} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={inStyle}>{children}</Animated.View>
      {out ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, outStyle]}>
          {out}
        </Animated.View>
      ) : null}
    </View>
  );
}
