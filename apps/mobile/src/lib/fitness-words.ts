import { useEffect, useState } from 'react';
import { useReelStep } from './reel-clock';

/**
 * Fun fitness words that roll by while a workout is being prepared, on the Preparing screen and on
 * Home's preparing card and rows (Nick, Dec 9). They say nothing about what the app is really doing.
 * Each word comes with an equipment icon, on the reel's beat (one every 1.4 s, Nick Dec 10): 48 words
 * is over a minute before any word comes back, longer than most imports.
 */
export const FITNESS_WORDS = [
  'Squatting',
  'Lifting',
  'Lunging',
  'Loading',
  'Stretching',
  'Pressing',
  'Curling',
  'Rowing',
  'Planking',
  'Jumping',
  'Sprinting',
  'Pulling',
  'Pushing',
  'Deadlifting',
  'Bracing',
  'Crunching',
  'Twisting',
  'Hinging',
  'Swinging',
  'Skipping',
  'Flexing',
  'Pumping',
  'Spotting',
  'Climbing',
  'Kicking',
  'Punching',
  'Dipping',
  'Shrugging',
  'Thrusting',
  'Bridging',
  'Balancing',
  'Pivoting',
  'Hopping',
  'Bounding',
  'Sweating',
  'Grinding',
  'Repping',
  'Chalking up',
  'Racking',
  'Warming up',
  'Cycling',
  'Burpeeing',
  'Boxing',
  'Battling ropes',
  'Holding',
  'Breathing',
  'Stomping',
  'Cooling down',
] as const;

function shuffle<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * An endless supply of words in a fresh shuffled order: every word comes once before any comes back,
 * and a new round never starts with the word the last one ended on.
 */
export function fitnessWords(): () => string {
  let order = shuffle(FITNESS_WORDS);
  let i = 0;
  return () => {
    if (i >= order.length) {
      const last = order[order.length - 1];
      order = shuffle(FITNESS_WORDS);
      if (order[0] === last) order.push(order.shift()!);
      i = 0;
    }
    return order[i++]!;
  };
}

/** The current word, changing on every beat of the equipment reel while `active`. */
export function useFitnessWord(active = true): string {
  // Both run as initialisers: the first makes this caller's word supply, the second takes its first word.
  const [next] = useState(fitnessWords);
  const [word, setWord] = useState(next);
  const step = useReelStep(active);
  useEffect(() => {
    if (step > 0) setWord(next());
  }, [step, next]);
  return word;
}
