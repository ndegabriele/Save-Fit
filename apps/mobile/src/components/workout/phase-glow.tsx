import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { useBreath } from '@/components/workout/breath';
import { toHex, useColor } from '@/lib/theme';
import Animated, {
  cancelAnimation,
  FadeIn,
  FadeOut,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

/** Hex colour plus an alpha (0..1) as #rrggbbaa. */
function withAlpha(hex: string, a: number) {
  return hex + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0');
}


/**
 * Very subtle ambient light rising from the bottom of the player.
 *  - work: a faint lime glow that softly pulses (swells and fades) every 2 s. No hard band, no sharp edge.
 *  - rest: a violet glow that slowly grows taller and brighter, then deflates, like deep breathing
 *    (Nick, 2026-12-07: bigger and brighter than work, so rest time is obvious). Only from the
 *    bottom: nothing breathes behind the timer ring (Nick, 2026-12-07).
 * Never takes touches. Reduced motion keeps the glow and drops the movement.
 */
export function PhaseGlow({ tone, paused }: { tone: 'work' | 'rest' | null; paused: boolean }) {
  const reduced = useReducedMotion();
  // From the theme, so the glow follows the chosen palette (the rest colour is each palette's secondary).
  const accent = toHex(useColor('accent'));
  const violet = toHex(useColor('violet'));
  const ripple = useSharedValue(0);
  const breath = useBreath(tone === 'rest' && !paused);

  useEffect(() => {
    cancelAnimation(ripple);
    ripple.value = 0;
    if (reduced || paused || !tone) return;
    if (tone === 'work') {
      // A slow, soft heartbeat: 1 s up, 1 s down on a sine curve so there's no sharp start or stop.
      const ease = Easing.inOut(Easing.sin);
      ripple.value = withRepeat(
        withSequence(withTiming(1, { duration: 1000, easing: ease }), withTiming(0, { duration: 1000, easing: ease })),
        -1,
        false,
      );
    }
  }, [tone, paused, reduced, ripple]);

  // Pulse: the glow brightens and reaches a little higher, then settles back.
  const rippleStyle = useAnimatedStyle(() => ({
    opacity: 0.45 + ripple.value * 0.55,
    transform: [{ scaleY: 0.9 + ripple.value * 0.15 }],
  }));

  // Breathing: the whole glow grows much taller and brighter (from ~40 % to ~95 % of the screen; Nick 2026-12-07: stronger), then deflates.
  const breathStyle = useAnimatedStyle(() => ({
    opacity: 0.35 + breath.value * 0.65,
    transform: [{ scaleY: 0.6 + breath.value * 0.85 }],
  }));

  if (!tone) return null;
  const hex = tone === 'work' ? accent : violet;
  const peak = tone === 'work' ? 0.12 : 0.45;

  return (
    // Keyed by tone so work -> rest crossfades instead of popping.
    <Animated.View key={tone} entering={FadeIn.duration(600)} exiting={FadeOut.duration(400)} pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.glow, tone === 'rest' ? [breathStyle, { height: '65%' }] : rippleStyle, { transformOrigin: 'bottom' }]}>
        {/* Many soft stops so the glow fades out with no visible edge. */}
        <LinearGradient
          colors={[withAlpha(hex, 0), withAlpha(hex, peak * 0.25), withAlpha(hex, peak * 0.6), withAlpha(hex, peak)]}
          locations={[0, 0.45, 0.78, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '50%' },
});
