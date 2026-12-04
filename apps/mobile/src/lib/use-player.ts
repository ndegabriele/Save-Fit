import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COUNTDOWN_SEC, countdown, type CountdownKind, haptic, play, preloadAudio, sayGo, sayRest } from './feedback';
import { buildSequence, type Step } from './sequence';
import type { Workout } from './types';

/** intro = the big 'get ready' countdown before the first exercise of every workout. */
export type Phase = 'ready' | 'intro' | 'countdown' | 'running' | 'done';

/** The start countdown is always at least this long, even if per-move countdowns are off. */
export const INTRO_MIN_SEC = 5;
/** Longest the start countdown waits on 5 for the first sound to come out. */
const HOLD_MAX_MS = 2500;

export interface PlayerState {
  steps: Step[];
  index: number;
  step: Step | undefined;
  phase: Phase;
  paused: boolean;
  /** Seconds left in the current countdown / timed step. */
  remaining: number;
  /** Seconds the current phase lasts (for the ring). */
  phaseTotal: number;
  /** When the running timer reaches 0 (epoch ms); null while paused or untimed. */
  timerEndsAt: number | null;
  /** Bumps whenever the timer's end moves (start, pause, resume, +time). */
  timerRev: number;
  /** Seconds spent on the current reps step. */
  repElapsed: number;
  /** Active workout time, excluding pauses. */
  elapsed: number;
  workDone: number;
}

const TICK_MS = 100;

/**
 * The workout clock.
 *  - Start: every workout opens with a get-ready countdown (intro).
 *  - Timed work: optional get-ready countdown, then counts down and
 *    auto-advances.
 *  - Rest: counts down and auto-advances (can be extended or skipped).
 *  - Reps: no timer; shows the count and waits for "Done".
 * Time is computed from timestamps so it stays right if JS stalls.
 */
export function usePlayer(workout: Pick<Workout, 'blocks'> | undefined, countdownSec: number) {
  const steps = useMemo(() => (workout ? buildSequence(workout) : []), [workout]);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>('ready');
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [workDone, setWorkDone] = useState(0);
  /** Bumped whenever the current timer's end moves, so the cue schedule is rebuilt. */
  const [timerRev, setTimerRev] = useState(0);
  /** The start countdown is holding on its first number until the coach's voice starts. */
  const [holding, setHolding] = useState(false);

  // Timestamps for the current phase.
  const endsAt = useRef(0);
  const phaseTotal = useRef(0);
  const pausedLeft = useRef(0);
  const stepStartedAt = useRef(Date.now());
  const activeMs = useRef(0);
  const lastTick = useRef(Date.now());
  const lastBeep = useRef<number | null>(null);
  /** When the current pause began (rep stopwatch freezes while paused). */
  const pausedAt = useRef(0);

  const step = steps[index];

  const startTimer = useCallback((seconds: number) => {
    phaseTotal.current = seconds;
    const t = Date.now();
    endsAt.current = t + seconds * 1000;
    lastBeep.current = null;
    // Render from the same instant: a clock left over from before would put the new timer a
    // fraction over its length, so a 5 s countdown opened on "6" for a frame.
    setNow(t);
    setTimerRev((r) => r + 1);
  }, []);

  const enterStep = useCallback(
    (i: number, withCountdown: boolean) => {
      const s = steps[i];
      setIndex(i);
      setPaused(false);
      stepStartedAt.current = Date.now();
      if (!s) {
        setPhase('done');
        return;
      }
      if (s.kind === 'work' && s.mode === 'time' && withCountdown && countdownSec > 0) {
        setPhase('countdown');
        startTimer(countdownSec);
      } else {
        setPhase('running');
        if (s.kind === 'rest' || s.mode === 'time') startTimer(s.durationSec);
        // "Rest" as every rest starts (not for a blink of a rest, where it would talk over the countdown).
        if (s.kind === 'rest' && s.durationSec > 3) sayRest();
        if (s.kind === 'work') {
          play('go');
          haptic.firm();
        }
      }
    },
    [steps, countdownSec, startTimer],
  );

  const start = useCallback(() => {
    setIndex(0);
    setPaused(false);
    setPhase('intro');
    const total = Math.max(INTRO_MIN_SEC, countdownSec);
    // A start countdown of 5 s waits for the coach from its very first frame (see below), so its ring
    // doesn't set off and then stop.
    setHolding(countdown.enabled() && total <= COUNTDOWN_SEC);
    startTimer(total);
  }, [countdownSec, startTimer]);

  const next = useCallback(() => {
    if (step?.kind === 'work') setWorkDone((n) => n + 1);
    if (index >= steps.length - 1) {
      setPhase('done');
      play('done');
      haptic.success();
      return;
    }
    const upcoming = steps[index + 1];
    // Countdown only when coming from work (rest already acts as a get-ready).
    enterStep(index + 1, step?.kind !== 'rest' || upcoming?.kind !== 'work');
  }, [index, steps, step, enterStep]);

  const prev = useCallback(() => {
    // Within the first 3 s, go to the previous step; otherwise restart this one.
    const target = Date.now() - stepStartedAt.current < 3000 ? Math.max(0, index - 1) : index;
    enterStep(target, true);
  }, [index, enterStep]);

  const togglePause = useCallback(() => {
    if (phase === 'ready') return start();
    // Side effects stay out of the state updater (React may run updaters twice in dev).
    if (!paused) {
      pausedLeft.current = Math.max(0, endsAt.current - Date.now());
      pausedAt.current = Date.now();
    } else {
      endsAt.current = Date.now() + pausedLeft.current;
      setNow(Date.now());
      // Don't count the pause on a reps move's stopwatch.
      stepStartedAt.current += Date.now() - pausedAt.current;
    }
    setPaused(!paused);
    setTimerRev((r) => r + 1);
    haptic.tap();
  }, [phase, paused, start]);

  const addTime = useCallback((sec: number) => {
    if (paused) pausedLeft.current += sec * 1000;
    else endsAt.current += sec * 1000;
    phaseTotal.current += sec;
    setTimerRev((r) => r + 1);
    haptic.select();
  }, [paused]);

  /** Skip the get-ready countdown (the start one or a per-move one). */
  const goNow = useCallback(() => {
    if (phase === 'intro') {
      pausedLeft.current = 0;
      return enterStep(0, false);
    }
    if (phase !== 'countdown' || !step) return;
    // Starting now also un-pauses: the saved remainder belonged to the countdown.
    setPaused(false);
    pausedLeft.current = 0;
    setPhase('running');
    startTimer(step.durationSec);
    play('go');
    haptic.firm();
  }, [phase, step, startTimer, enterStep]);

  // Clock. Ticks often enough to catch each second on time, but only re-renders the player when
  // a number on screen changes (the timer, the rep stopwatch or the workout clock): the rings
  // animate on their own to the timer's end (see ProgressRing), so ten renders a second were waste.
  // Nothing on screen moves while paused, so the clock stops too.
  useEffect(() => {
    if (phase === 'ready' || phase === 'done' || paused) return;
    lastTick.current = Date.now();
    let shown = '';
    const id = setInterval(() => {
      const t = Date.now();
      // The start countdown isn't workout time.
      if (phase !== 'intro') activeMs.current += t - lastTick.current;
      lastTick.current = t;
      const key = `${Math.ceil((endsAt.current - t) / 1000)}|${Math.floor((t - stepStartedAt.current) / 1000)}|${Math.floor(activeMs.current / 1000)}`;
      if (key !== shown) {
        shown = key;
        setNow(t);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [phase, paused]);

  const timed = phase === 'intro' || phase === 'countdown' || (phase === 'running' && (step?.kind === 'rest' || step?.mode === 'time'));
  const remainingMs = Math.min(phaseTotal.current * 1000, paused ? pausedLeft.current : Math.max(0, endsAt.current - now));
  const remaining = timed ? remainingMs / 1000 : 0;

  // Load the sounds when the player opens, so the first cue is on time.
  useEffect(() => preloadAudio(), []);

  const isIntro = phase === 'intro';

  // The last 5 seconds: one pre-timed audio track (voice + ticks) started as the timer reaches 5,
  // or part way through if it's already under 5 (a short timer, a resume).
  // While it plays, the track is the clock: the timer's end is re-anchored to where the audio
  // really is, so the number on screen is always the one the coach is saying, however long the
  // phone took to start the sound. Without audio (sound off) the wall clock runs it as before.
  useEffect(() => {
    if (!timed || paused) return;
    // Before a move starts (a get-ready countdown, a rest): beeps from 5, "ready" on 2, "set" on 1,
    // and the start beep is the go. The workout's start countdown and a move running out count 5 to 1.
    const leadsIntoMove = phase === 'countdown' || (step?.kind === 'rest' && steps[index + 1]?.kind === 'work');
    const kind: CountdownKind = leadsIntoMove ? 'readySet' : 'count';
    const t0 = Date.now();
    const wallEnd = endsAt.current;
    const ids: ReturnType<typeof setTimeout>[] = [];
    let poll: ReturnType<typeof setInterval> | undefined;
    let lastPos = -1;
    // The last reading where the track had moved on, to tell a steady track from a bad reading
    // and to notice when it stalls.
    let movedPos = -1;
    let movedAt = 0;
    let shown = Math.ceil((wallEnd - t0) / 1000);

    // The start countdown begins the moment the player opens, while the phone is still busy
    // opening the screen and waking its audio, so "five" can come out a second or more late.
    // Hold the number on 5 until the voice actually starts (up to HOLD_MAX_MS), instead of
    // letting the screen run ahead of the coach.
    const holdForAudio = isIntro && countdown.enabled();
    const startIn = wallEnd - COUNTDOWN_SEC * 1000 - t0;
    // start() may already have set the hold; the first reading confirms or lifts it.
    let held = false;
    let first = true;
    const follow = () => {
      const t = Date.now();
      const pos = countdown.position();
      if (holdForAudio && pos === null && lastPos < 0 && t - t0 < HOLD_MAX_MS && endsAt.current - t <= COUNTDOWN_SEC * 1000) {
        endsAt.current = t + COUNTDOWN_SEC * 1000;
        // The ring waits too, instead of sweeping towards an end that keeps moving.
        if (!held) {
          held = true;
          setHolding(true);
        }
        first = false;
        return;
      }
      if (held || first) {
        held = false;
        setHolding(false);
        setNow(t);
      }
      first = false;
      // Only trust a track that's moving (it can report 0 while it's still starting up).
      if (pos !== null && pos > lastPos + 0.001 && pos < COUNTDOWN_SEC) {
        const audioEnd = t + (COUNTDOWN_SEC - pos) * 1000;
        const drift = Math.abs(audioEnd - endsAt.current);
        // A track that moved on by as much time as really passed is playing for sure, so follow it
        // however far off the screen got (the phone held the sound back: a slow start, the audio
        // session waking up). A single odd reading may only nudge the end by under a second.
        const steady = movedPos >= 0 && Math.abs(pos - movedPos - (t - movedAt) / 1000) < 0.08;
        if (drift > 20 && (drift < 1000 || steady)) {
          endsAt.current = audioEnd;
          // Tell the ring, so it follows the coach too (it speeds up or eases off, never steps back).
          setNow(t);
        }
        movedPos = pos;
        movedAt = t;
      } else if (pos !== null && movedPos >= 0 && pos < COUNTDOWN_SEC - 0.05 && t - movedAt > 250) {
        // Playing, but the sound has stopped moving (iOS stalled it): wait for the coach
        // instead of counting on without them.
        endsAt.current = t + (COUNTDOWN_SEC - pos) * 1000;
      }
      if (pos !== null) lastPos = pos;
      const n = Math.ceil((endsAt.current - t) / 1000);
      if (n !== shown) {
        shown = n;
        // Re-render on the second itself, so the number changes with the word, not on the next tick.
        setNow(t);
        if (n >= 1 && n < COUNTDOWN_SEC && lastBeep.current !== n) {
          lastBeep.current = n;
          haptic.tap();
        }
      }
    };

    const begin = () => {
      countdown.start(Math.max(0, (endsAt.current - Date.now()) / 1000), kind);
      if (lastBeep.current !== COUNTDOWN_SEC && endsAt.current - Date.now() > (COUNTDOWN_SEC - 1) * 1000) {
        lastBeep.current = COUNTDOWN_SEC;
        haptic.tap();
      }
      poll = setInterval(follow, 25);
    };
    if (startIn <= 0) begin();
    else ids.push(setTimeout(begin, startIn));
    return () => {
      ids.forEach(clearTimeout);
      if (poll) clearInterval(poll);
      setHolding(false);
      countdown.stop();
    };
  }, [timed, paused, timerRev, isIntro]);

  // Transitions when the timer hits 0.
  useEffect(() => {
    if (!timed || paused) return;
    if (remainingMs <= 0) {
      // The coach says "go" only when a countdown hands over to a move starting:
      // never when a move runs out, or a rest leads somewhere other than a move.
      if (phase === 'intro') {
        if (steps[0]?.kind === 'work') sayGo();
        enterStep(0, false);
      } else if (phase === 'countdown' && step) {
        setPhase('running');
        startTimer(step.durationSec);
        play('go');
        sayGo();
        haptic.firm();
      } else {
        if (step?.kind === 'rest' && steps[index + 1]?.kind === 'work') sayGo();
        next();
      }
    }
  }, [timed, paused, remaining, remainingMs, phase, step, steps, index, next, startTimer, enterStep]);

  const state: PlayerState = {
    steps,
    index,
    step,
    phase,
    paused,
    remaining,
    phaseTotal: phaseTotal.current,
    timerEndsAt: timed && !paused && !holding ? endsAt.current : null,
    timerRev,
    repElapsed: step?.kind === 'work' && step.mode !== 'time' ? Math.max(0, (paused ? pausedAt.current : now) - stepStartedAt.current) / 1000 : 0,
    elapsed: activeMs.current / 1000,
    workDone,
  };

  return { ...state, start, next, prev, togglePause, addTime, goNow, jump: (i: number) => enterStep(i, true) };
}
