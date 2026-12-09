import { useEffect, useState } from 'react';

/**
 * Fun fitness words that roll by while a workout is being prepared, on the Preparing screen and on
 * Home's preparing card and rows (Nick, Dec 9). They say nothing about what the app is really doing.
 * 48 words at one every 2 s is over a minute and a half before any word comes back, longer than an import.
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

/** How long each word stays before the next rolls in. */
export const WORD_EVERY = 2000;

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

/** The current word, changing every WORD_EVERY while `active`. */
export function useFitnessWord(active = true): string {
  // Both run as initialisers: the first makes this caller's word supply, the second takes its first word.
  const [next] = useState(fitnessWords);
  const [word, setWord] = useState(next);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setWord(next()), WORD_EVERY);
    return () => clearInterval(t);
  }, [active, next]);
  return word;
}
