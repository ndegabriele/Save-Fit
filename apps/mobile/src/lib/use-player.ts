import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COUNTDOWN_SEC, countdown, type CountdownKind, haptic, play, preloadAudio, sayGo, sayRest } from './feedback';
import { blockCapSec, buildSequence, emomRounds, type Step } from './sequence';
import type { BlockFormat, Workout } from './types';

/**
 * The clock of a timed part, as a gym clock runs it (CrossFit-style):
 *  - AMRAP counts down its time cap (the score is rounds done when it hits 0).
 *  - EMOM and Tabata count down the part's total time (each interval has its own timer as well).
 *  - For time counts up: the score is the time it took, so the clock shows elapsed time with the cap
 *    beside it, never time remaining (the CrossFit Open's rule for for-time scoring).
 */
export interface PartClock {
  format: BlockFormat;
  /** Seconds shown: left for a countdown, elapsed for For time. */
  sec: number;
  countsUp: boolean;
  /** For time: its cap, if it has one. */
  capSec: number | null;
}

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
  /** EMOM: seconds left in the current interval (it runs across all its moves), else null. */
  intervalLeft: number | null;
  /** The current part's own clock, when it's a timed format and its first move has started; else null. */
  partClock: PartClock | null;
  /** AMRAP: the round being done (1 = first time through), counting past the estimate. 1 elsewhere. */
  lap: number;
  /** Active workout time, excluding pauses. */
  elapsed: number;
  /** Moves finished (each step counted once, however often it's played): never more than there are. */
  workDone: number;
  /** Moves skipped with Next and not finished since. */
  workSkipped: number;
  /** The work steps (by index) finished. */
  doneSteps: ReadonlySet<number>;
  /** Extra finishes of a step from later AMRAP rounds (index -> times beyond the first). */
  extraLaps: ReadonlyMap<number, number>;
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
  /** Work steps (by index) finished, and those skipped: a step is in one of them at most. */
  const [doneSteps, setDoneSteps] = useState<ReadonlySet<number>>(() => new Set());
  const [skippedSteps, setSkippedSteps] = useState<ReadonlySet<number>>(() => new Set());
  const [extraLaps, setExtraLaps] = useState<ReadonlyMap<number, number>>(() => new Map());
  /** Steps finished in the current AMRAP lap, so replaying one with Back doesn't count it twice. */
  const lapDone = useRef(new Set<number>());
  /** Bumped whenever the current timer's end moves, so the cue schedule is rebuilt. */
  const [timerRev, setTimerRev] = useState(0);
  /** AMRAP: times its rounds have been gone through in full and started over (see PlayerState.lap). */
  const [replays, setReplays] = useState(0);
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
  /** EMOM: when the current interval started (its rest fills up to the next one). Pauses don't count. */
  const intervalStartedAt = useRef(0);
  /**
   * The part being played and when its clock started (its first move's "go", after any get-ready
   * countdown), for its time cap and its clock. Pauses don't count.
   */
  const blockStart = useRef<{ index: number; at: number }>({ index: -1, at: 0 });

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

  /** A step starts running (straight away, or when its get-ready countdown ends): a new part's clock and an EMOM interval start here. */
  const beginRunning = useCallback((s: Step, t: number) => {
    if (s.blockIndex !== blockStart.current.index) {
      blockStart.current = { index: s.blockIndex, at: t };
      setReplays(0);
    }
    if (s.kind === 'work' && s.intervalStart) intervalStartedAt.current = t;
  }, []);

  const enterStep = useCallback(
    (target: number, withCountdown: boolean) => {
      const t = Date.now();
      // An EMOM rest whose interval is already used up (the work ran long) is skipped.
      let i = target;
      const fillLeft = (st: Step | undefined) => (st?.kind === 'rest' && st.fillTo !== undefined ? (intervalStartedAt.current + st.fillTo * 1000 - t) / 1000 : null);
      while ((fillLeft(steps[i]) ?? 1) < 1) i++;
      const s = steps[i];
      setIndex(i);
      setPaused(false);
      stepStartedAt.current = t;
      if (!s) {
        setPhase('done');
        return;
      }
      if (s.kind === 'work' && s.mode === 'time' && withCountdown && countdownSec > 0 && !s.noCountdown) {
        setPhase('countdown');
        startTimer(countdownSec);
      } else {
        beginRunning(s, t);
        setPhase('running');
        if (s.kind === 'rest') startTimer(fillLeft(s) ?? s.durationSec);
        else if (s.mode === 'time') startTimer(s.durationSec);
        // "Rest" as every rest starts (not for a blink of a rest, where it would talk over the countdown).
        if (s.kind === 'rest' && s.durationSec > 3) sayRest();
        if (s.kind === 'work') {
          play('go');
          haptic.firm();
        }
      }
    },
    [steps, countdownSec, startTimer, beginRunning],
  );

  const start = useCallback(() => {
    setDoneSteps(new Set());
    setSkippedSteps(new Set());
    setExtraLaps(new Map());
    lapDone.current = new Set();
    blockStart.current = { index: -1, at: 0 };
    setReplays(0);
    setIndex(0);
    setPaused(false);
    setPhase('intro');
    const total = Math.max(INTRO_MIN_SEC, countdownSec);
    // A start countdown of 5 s waits for the coach from its very first frame (see below), so its ring
    // doesn't set off and then stop.
    setHolding(countdown.enabled() && total <= COUNTDOWN_SEC);
    startTimer(total);
  }, [countdownSec, startTimer]);

  const finish = useCallback(() => {
    setPhase('done');
    play('done');
    haptic.success();
  }, []);

  /** The part's time is up (or its last step is done): the first step after it, or the end. */
  const leaveBlock = useCallback(
    (blockIndex: number) => {
      const after = steps.findIndex((s) => s.blockIndex > blockIndex);
      if (after < 0) return finish();
      enterStep(after, true);
    },
    [steps, enterStep, finish],
  );

  /** Moves on. `skip`: the Next button on a move that wasn't done (it doesn't count as finished). */
  const advance = useCallback(
    (skip: boolean) => {
      if (step?.kind === 'work') {
        const add = (set: ReadonlySet<number>) => (set.has(index) ? set : new Set(set).add(index));
        const drop = (set: ReadonlySet<number>) => {
          if (!set.has(index)) return set;
          const out = new Set(set);
          out.delete(index);
          return out;
        };
        if (skip) {
          if (!doneSteps.has(index)) setSkippedSteps(add);
        } else {
          // A later AMRAP lap finishing a step again counts again.
          if (!lapDone.current.has(index) && doneSteps.has(index)) {
            setExtraLaps((m) => new Map(m).set(index, (m.get(index) ?? 0) + 1));
          }
          lapDone.current.add(index);
          setDoneSteps(add);
          setSkippedSteps(drop);
        }
      }
      // An AMRAP with time left goes round again from its first move.
      const block = step?.block;
      const lastOfBlock = step && steps[index + 1]?.blockIndex !== step.blockIndex;
      if (step && block?.format === 'amrap' && lastOfBlock) {
        const cap = blockCapSec(block);
        if (cap && Date.now() - blockStart.current.at < cap * 1000) {
          const first = steps.findIndex((s) => s.blockIndex === step.blockIndex);
          lapDone.current = new Set();
          setReplays((n) => n + 1);
          return enterStep(first, false);
        }
      }
      if (index >= steps.length - 1) return finish();
      const upcoming = steps[index + 1];
      // Countdown only when coming from work (rest already acts as a get-ready).
      enterStep(index + 1, step?.kind !== 'rest' || upcoming?.kind !== 'work');
    },
    [index, steps, step, enterStep, finish, doneSteps],
  );
  const next = useCallback(() => advance(false), [advance]);
  // A timed move skipped in its last 3 seconds counts as done.
  const skip = useCallback(
    () => advance(!(step?.kind === 'work' && step.mode === 'time' && phase === 'running' && endsAt.current - Date.now() <= 3000)),
    [advance, step, phase],
  );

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
      // Don't count the pause on a reps move's stopwatch, an EMOM interval or a part's time cap.
      const pausedFor = Date.now() - pausedAt.current;
      stepStartedAt.current += pausedFor;
      intervalStartedAt.current += pausedFor;
      blockStart.current = { ...blockStart.current, at: blockStart.current.at + pausedFor };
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
    beginRunning(step, Date.now());
    setPhase('running');
    startTimer(step.durationSec);
    play('go');
    haptic.firm();
  }, [phase, step, startTimer, enterStep, beginRunning]);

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
      // The part's clock and an EMOM interval tick on their own seconds too (they start mid-second of the others).
      const key = `${Math.ceil((endsAt.current - t) / 1000)}|${Math.floor((t - stepStartedAt.current) / 1000)}|${Math.floor(activeMs.current / 1000)}|${Math.floor((t - blockStart.current.at) / 1000)}|${Math.floor((t - intervalStartedAt.current) / 1000)}`;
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
        beginRunning(step, Date.now());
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
  }, [timed, paused, remaining, remainingMs, phase, step, steps, index, next, startTimer, enterStep, beginRunning]);

  // A part with a time cap (AMRAP, For time) ends when its time is up, wherever it is.
  useEffect(() => {
    if (paused || phase === 'ready' || phase === 'intro' || phase === 'done' || !step) return;
    const cap = blockCapSec(step.block);
    if (!cap || blockStart.current.index !== step.blockIndex) return;
    if (now - blockStart.current.at >= cap * 1000) {
      play('done');
      haptic.success();
      leaveBlock(step.blockIndex);
    }
  }, [now, paused, phase, step, leaveBlock]);

  // EMOM: the interval runs on across its moves. When it's up mid-moves, the next interval starts anyway.
  // Not during the part's lead-in countdown: its first interval starts on "go".
  const every = step?.block.format === 'emom' ? Math.max(1, step.block.everySec ?? 60) : null;
  const intervalLive = every !== null && phase === 'running' && step !== undefined;
  const intervalLeft = intervalLive ? Math.max(0, (intervalStartedAt.current + every * 1000 - (paused ? pausedAt.current : now)) / 1000) : null;
  useEffect(() => {
    if (paused || intervalLeft === null || intervalLeft > 0 || step?.kind !== 'work') return;
    const nextInterval = steps.findIndex((s, i) => i > index && s.kind === 'work' && s.intervalStart);
    play('go');
    haptic.firm();
    if (nextInterval >= 0 && steps[nextInterval]?.blockIndex === step.blockIndex) enterStep(nextInterval, false);
    else leaveBlock(step.blockIndex);
  }, [intervalLeft, paused, step, steps, index, enterStep, leaveBlock]);

  // The part's own clock (see PartClock), once its first move has started.
  const clockNow = paused ? pausedAt.current : now;
  const partStarted = !!step && blockStart.current.index === step.blockIndex && (phase === 'running' || phase === 'countdown');
  const partElapsed = partStarted ? Math.max(0, clockNow - blockStart.current.at) / 1000 : 0;
  const partTotal = useMemo(() => {
    // Tabata: every step is timed, so the part lasts exactly its steps. EMOM: its intervals.
    const b = step?.block;
    if (!b || !step) return null;
    if (b.format === 'tabata') return steps.reduce((t, s) => t + (s.blockIndex === step.blockIndex ? s.durationSec : 0), 0);
    if (b.format === 'emom') return emomRounds(b) * Math.max(1, b.everySec ?? 60);
    return blockCapSec(b);
  }, [step, steps]);
  const format = step?.block.format ?? null;
  const partClock: PartClock | null =
    !partStarted || !format
      ? null
      : format === 'for_time'
        ? { format, sec: partElapsed, countsUp: true, capSec: blockCapSec(step.block) }
        : partTotal
          ? { format, sec: Math.max(0, partTotal - partElapsed), countsUp: false, capSec: null }
          : // An AMRAP with no time given just runs its rounds: show how long it's been going.
            { format, sec: partElapsed, countsUp: true, capSec: null };

  // The last 3 seconds of an AMRAP or For time cap, or of an EMOM interval, beep (as a gym clock does)
  // while a rep move is up: a timed move or a rest counts down on its own timer already.
  const capLeft = partClock && !partClock.countsUp && format === 'amrap' ? partClock.sec : partClock?.capSec ? partClock.capSec - partClock.sec : null;
  const endLeft = Math.min(capLeft ?? Infinity, intervalLeft ?? Infinity);
  const endBeep = phase === 'running' && !paused && step?.kind === 'work' && step.mode !== 'time' && endLeft > 0 && endLeft <= 3 ? Math.ceil(endLeft) : null;
  useEffect(() => {
    if (endBeep === null) return;
    play('tick');
    haptic.tap();
  }, [endBeep]);

  // AMRAP: the round being done, counting on through each time its rounds start over (a rest counts with the move before it).
  const lap = useMemo(() => {
    if (!step || step.block.format !== 'amrap') return 1;
    for (let i = index; i >= 0; i--) {
      const s = steps[i];
      if (!s || s.blockIndex !== step.blockIndex) break;
      if (s.kind === 'work') return replays * s.rounds + s.round;
    }
    return replays * Math.max(1, step.block.rounds) + 1;
  }, [step, steps, index, replays]);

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
    intervalLeft,
    partClock,
    lap,
    elapsed: activeMs.current / 1000,
    workDone: doneSteps.size,
    workSkipped: skippedSteps.size,
    doneSteps,
    extraLaps,
  };

  return { ...state, start, next, skip, prev, togglePause, addTime, goNow, jump: (i: number) => enterStep(i, true) };
}
