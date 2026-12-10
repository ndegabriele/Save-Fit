import { useEffect, useRef, useState } from 'react';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { fitnessWords } from '@/lib/fitness-words';
import { useReelStep } from '@/lib/reel-clock';
import { AppText, type AppTextProps } from './text';

/** A soft ease for the word swap: no sharp start or stop. */
const SOFT = Easing.bezier(0.37, 0, 0.63, 1);
/** Out and back in over the icon's slide, so the word changes with its icon. */
const OUT_MS = 250;
const IN_MS = 300;

/**
 * A fun fitness word that changes by itself, fading out and the next one fading in (Home's preparing
 * card and rows). No dots after it: they made the word jump sideways (Nick, Dec 9).
 */
export function FitnessWord({ active = true, ...text }: AppTextProps & { active?: boolean }) {
  const word = useFitnessWord(active);
  const [shown, setShown] = useState(word);
  const reduceMotion = useReducedMotion();
  const o = useSharedValue(1);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reduceMotion) {
      setShown(word);
      return;
    }
    o.value = withTiming(0, { duration: OUT_MS, easing: SOFT });
    const t = setTimeout(() => {
      setShown(word);
      o.value = withTiming(1, { duration: IN_MS, easing: SOFT });
    }, OUT_MS);
    return () => clearTimeout(t);
  }, [word, reduceMotion, o]);

  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View style={a}>
      <AppText {...text}>{shown}</AppText>
    </Animated.View>
  );
}

/** The current word, changing on every beat of the equipment reel while `active`. */
function useFitnessWord(active = true): string {
  // Both run as initialisers: the first makes this caller's word supply, the second takes its first word.
  const [next] = useState(fitnessWords);
  const [word, setWord] = useState(next);
  const step = useReelStep(active);
  useEffect(() => {
    if (step > 0) setWord(next());
  }, [step, next]);
  return word;
}
