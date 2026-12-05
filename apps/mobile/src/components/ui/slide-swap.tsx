import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { DURATION, EASE_OUT } from '@/lib/motion';

/** Space between the outgoing and incoming slide, like the gap between cards in a carousel. */
const GAP = 20;
/** A card-sized move: longer than a button's, so the strong ease-out has room to settle softly. */
const SLIDE_MS = 420;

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
  // What the previous step looked like, refreshed after every commit.
  const lastGhost = useRef<ReactNode>(ghost ?? children);
  // The step on screen. A new index is caught during render (React re-renders before painting),
  // so the outgoing copy appears in the very same frame the new step does: no blank first frame.
  const [shownIndex, setShownIndex] = useState(index);
  const [slideDir, setSlideDir] = useState(1);
  if (index !== shownIndex) {
    setShownIndex(index);
    setSlideDir(index > shownIndex ? 1 : -1);
    if (width > 0) setOut(lastGhost.current);
  }
  // 0 = settled; 1 = new slide fully off to the side it comes from.
  const p = useSharedValue(0);
  const dir = useSharedValue(1);

  const mounted = useRef(false);
  useLayoutEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (width === 0) return;
    dir.value = slideDir;
    p.value = 1;
    // Strong ease-out: moves straight away (no slow start) and spends its last part gliding in.
    p.value = withTiming(0, { duration: reduced ? DURATION.fast : SLIDE_MS, easing: EASE_OUT }, (done) => {
      if (done) scheduleOnRN(setOut, null);
    });
    // Only a new step starts a slide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownIndex]);
  useLayoutEffect(() => {
    lastGhost.current = ghost ?? children;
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
