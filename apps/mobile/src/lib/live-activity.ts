import { requireOptionalNativeModule, type NativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { mediaUrl } from './api';
import { keepAlive, setWorkoutMuted } from './feedback';
import { distanceLabel, stopwatch } from './format';
import { clipVideo } from './stream';
import type { Step } from './sequence';
import type { Workout } from './types';
import type { usePlayer } from './use-player';

/**
 * The workout on the Lock Screen and in the Dynamic Island (iOS 17+ Live Activity), with
 * previous / play-pause / next buttons. Native side: modules/workout-activity (starts and
 * updates it) and targets/workout-activity (what it looks like). Needs an Xcode build; in
 * Expo Go, on Android and on the web the native module is missing and all of this does nothing.
 */

/** What the player is asked to do: the Live Activity's buttons, or 'pause' when a call comes in. */
export type LiveActivityAction = 'toggle' | 'next' | 'prev' | 'pause';
/** Everything the native side reports: button taps, calls, and iOS handing the audio back. */
type NativeAction = 'toggle' | 'next' | 'prev' | 'mute' | 'callStarted' | 'callEnded' | 'audioBack';

interface Thumb {
  uri: string;
  /** Seconds into the video; missing when `uri` is an image. */
  at?: number;
}

interface Snapshot {
  title: string;
  detail: string;
  phase: 'ready' | 'work' | 'rest' | 'done';
  paused: boolean;
  muted: boolean;
  timerStart?: number;
  timerEnd?: number;
  remaining?: number;
  duration?: number;
  amount?: string;
  unit?: string;
  position: number;
  total: number;
  thumb?: Thumb;
}

type Events = { onAction: (e: { action: NativeAction }) => void };

declare class WorkoutActivityModule extends NativeModule<Events> {
  isSupported(): boolean;
  start(workoutTitle: string, coach: string, state: Snapshot): Promise<void>;
  update(state: Snapshot): Promise<void>;
  end(state: Snapshot | null, dismissAfterSec: number): Promise<void>;
}

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<WorkoutActivityModule>('WorkoutActivity') : null;

/** Ends any Live Activity left from a workout the app didn't get to close (it was quit mid-workout). */
export function endStaleLiveActivity() {
  native?.end(null, 0).catch(() => {});
}

type Player = ReturnType<typeof usePlayer>;

/**
 * Mirrors the player into the Live Activity while the player is open, and hands its button
 * taps to `onAction`. Started as soon as the workout starts (iOS only allows starting one
 * from the foreground); it only shows once the app is in the background or the phone locks.
 */
export function useWorkoutLiveActivity(workout: Workout | undefined, p: Player, onAction: (action: LiveActivityAction) => void) {
  const started = useRef(false);
  const ended = useRef(false);
  const handler = useRef(onAction);
  handler.current = onAction;
  // Sounds off from the Live Activity's speaker button, for the rest of this workout.
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    setWorkoutMuted(muted);
  }, [muted]);
  useEffect(() => () => setWorkoutMuted(false), []);
  const running = useRef(false);
  running.current = !p.paused && p.phase !== 'ready' && p.phase !== 'done';

  useEffect(() => {
    if (!native) return;
    const sub = native.addListener('onAction', ({ action }) => {
      if (action === 'callStarted') return handler.current('pause');
      if (action === 'callEnded' || action === 'audioBack') {
        // The call (or Siri, an alarm ...) stopped the background audio; start it again so a
        // running workout keeps ticking. A paused one waits for play, which starts it too.
        if (running.current) keepAlive.start();
        return;
      }
      if (action === 'mute') {
        setMuted((m) => !m);
        return;
      }
      handler.current(action);
    });
    return () => sub.remove();
  }, []);

  // Close it with the player.
  useEffect(
    () => () => {
      if (started.current && !ended.current) native?.end(null, 0).catch(() => {});
    },
    [],
  );

  useEffect(() => {
    if (!native || !workout || p.phase === 'ready' || ended.current) return;
    const state = { ...snapshot(workout, p), muted };
    if (p.phase === 'done') {
      ended.current = true;
      // The finish stays on the Lock Screen for a couple of minutes, then goes.
      if (started.current) native.end(state, 120).catch(() => {});
      return;
    }
    if (!started.current) {
      let supported = false;
      try {
        supported = native.isSupported();
      } catch {}
      if (!supported) return;
      started.current = true;
      native.start(workout.title, workout.creators[0]?.name ?? '', state).catch(() => {});
    } else {
      native.update(state).catch(() => {});
    }
    // Only real changes: a new step or phase, pause / resume, or the timer's end moving (+time).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workout, p.index, p.phase, p.paused, p.timerRev, p.workDone, muted]);
}

function snapshot(workout: Workout, p: Player): Omit<Snapshot, 'muted'> {
  const workSteps = p.steps.filter((s) => s.kind === 'work');
  const total = workSteps.length;
  const position = p.steps.slice(0, p.index + 1).filter((s) => s.kind === 'work').length;

  if (p.phase === 'done') {
    return {
      title: 'Workout done',
      detail: `${p.workDone} of ${total} moves · ${stopwatch(p.elapsed)}`,
      phase: 'done',
      paused: false,
      position: total,
      total,
      thumb: thumbFor(workout, p.steps.findLast((s) => s.kind === 'work')),
    };
  }

  const step = p.step;
  const next = p.steps.slice(p.index + 1).find((s) => s.kind === 'work');
  const timer = timerFields(p);

  if (p.phase === 'intro') {
    const first = p.steps.find((s) => s.kind === 'work');
    return {
      title: 'Get ready',
      detail: first?.kind === 'work' ? `First: ${first.exercise.name}` : workout.title,
      phase: 'ready',
      paused: p.paused,
      position: 0,
      total,
      thumb: thumbFor(workout, first),
      ...timer,
    };
  }

  if (step?.kind === 'rest') {
    return {
      title: step.label || 'Rest',
      detail: next?.kind === 'work' ? `Next: ${next.exercise.name}` : 'Last one done',
      phase: 'rest',
      paused: p.paused,
      position,
      total,
      thumb: thumbFor(workout, next),
      ...timer,
    };
  }

  if (step?.kind !== 'work') {
    return { title: workout.title, detail: '', phase: 'work', paused: p.paused, position, total };
  }

  const parts = [
    p.phase === 'countdown' ? 'Get ready' : null,
    step.sets > 1 ? `Set ${step.set} of ${step.sets}` : null,
    step.side ? (step.side === 'left' ? 'Left side' : 'Right side') : null,
  ].filter(Boolean);
  const untimed = step.mode !== 'time' && p.phase === 'running';
  let amount: string | undefined;
  let unit: string | undefined;
  if (untimed) {
    if (step.mode === 'distance') {
      const [v, u] = distanceLabel(step.distanceM).split(' ');
      amount = v;
      unit = u;
    } else {
      amount = String(step.reps);
      unit = step.reps === 1 ? 'rep' : 'reps';
    }
  }
  return {
    title: step.exercise.name,
    detail: parts.join(' · '),
    phase: p.phase === 'countdown' ? 'ready' : 'work',
    paused: p.paused,
    position,
    total,
    thumb: thumbFor(workout, step),
    ...(untimed ? { amount, unit } : timer),
  };
}

/** Timer fields: where a running timer starts and ends, or what's left of a paused one. */
function timerFields(p: Player): Pick<Snapshot, 'timerStart' | 'timerEnd' | 'remaining' | 'duration'> {
  if (p.timerEndsAt) return { timerStart: p.timerEndsAt - p.phaseTotal * 1000, timerEnd: p.timerEndsAt };
  return { remaining: p.remaining, duration: p.phaseTotal };
}

/** A still for the move: a frame from the coach's clip, else the post's thumbnail. */
function thumbFor(workout: Workout, step: Step | undefined): Thumb | undefined {
  if (step?.kind !== 'work') return undefined;
  const source = step.block.source ?? workout.source;
  const clip = step.exercise.clip;
  const video = mediaUrl(clipVideo(step.exercise, source));
  if (video && clip) return { uri: video, at: clip.start + Math.min(1, Math.max(0, clip.end - clip.start) / 2) };
  const image = mediaUrl(source?.thumbnailUrl);
  return image ? { uri: image } : undefined;
}
