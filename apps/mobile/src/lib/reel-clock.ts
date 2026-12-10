import { useEffect, useState } from 'react';

/**
 * One beat for everything that rolls while a workout is being prepared: the equipment icons in the
 * violet circle and the fitness words under it change together, one word per icon (Nick, Dec 10).
 * Each icon holds, then slides on to the next; the word rolls in over the same slide.
 */
export const REEL_HOLD = 850;
export const REEL_SLIDE = 550;
export const REEL_STEP = REEL_HOLD + REEL_SLIDE;

/**
 * How many beats have passed since this caller started, going up by one on every beat while
 * `active`. The beats are cut from one shared clock (multiples of REEL_STEP), so every circle and
 * every word on screen (the Preparing screen, Home's preparing card, tag and rows) changes at the
 * same moment, without passing anything between them. The first change is never less than half a
 * beat after it appears, so a new word or icon is never swapped straight away.
 */
export function useReelStep(active = true): number {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!active) return;
    let t: ReturnType<typeof setTimeout>;
    const schedule = (minWait: number) => {
      const now = Date.now();
      let wait = REEL_STEP - (now % REEL_STEP);
      if (wait < minWait) wait += REEL_STEP;
      t = setTimeout(() => {
        setStep((s) => s + 1);
        schedule(REEL_STEP / 2);
      }, wait);
    };
    schedule(REEL_STEP / 2);
    return () => clearTimeout(t);
  }, [active]);
  return step;
}
