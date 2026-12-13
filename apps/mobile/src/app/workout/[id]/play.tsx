import { grid } from '@/lib/grid';
import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronsRight, Pause, Play, X } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { Appearance, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Keyframe, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Uniwind } from 'uniwind';
import { ActionButton } from '@/components/ui/action-button';
import { Icon } from '@/components/ui/icon';
import { ProgressRing } from '@/components/ui/progress-ring';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { ExerciseDetails } from '@/components/workout/exercise-details';
import { Sheet } from '@/components/ui/sheet';
import { StreamResolver } from '@/components/workout/stream-resolver';
import { EndWorkoutSheet } from '@/components/workout/end-workout-sheet';
import { PlayerView } from '@/components/workout/player-view';
import { FinishSummary, type TimeSplit } from '@/components/workout/finish-summary';
import { clock, workLabel } from '@/lib/format';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { playerTheme, resolveTheme } from '@/lib/palettes';
import { useStore, useWorkout } from '@/lib/store';
import { useResolvedWorkout } from '@/lib/stream-video';
import { useVoiceCommands, type VoiceCommand } from '@/lib/voice-commands';
import { saveToHealth } from '@/lib/health';
import { usePlayer } from '@/lib/use-player';
import { keepAlive } from '@/lib/feedback';
import { useWorkoutLiveActivity, type LiveActivityAction } from '@/lib/live-activity';
import type { Workout } from '@/lib/types';
import { ExerciseTile } from '@/components/workout/exercise-tile';
import { Column } from '@/components/ui/column';

/** A paused workout keeps running in the background this long before iOS may freeze it. */
const PAUSE_KEEP_ALIVE_MS = 15 * 60 * 1000;

export default function PlayScreen() {
  // The player is always dark: high contrast, calm, readable from the floor.
  // It's a full-screen modal, so switching the app theme while it's open is invisible elsewhere.
  useEffect(() => {
    const { palette = 'default', theme } = useStore.getState().settings;
    Uniwind.setTheme(playerTheme(palette) as Parameters<typeof Uniwind.setTheme>[0]);
    return () => Uniwind.setTheme(resolveTheme(palette, theme, Appearance.getColorScheme()).name as Parameters<typeof Uniwind.setTheme>[0]);
  }, []);
  return (
    <>
      <StatusBar style="light" />
      {/* Finds a streamed post's video while the player is open: iOS stops the one under the screens meanwhile. */}
      <StreamResolver host="player" />
      <Player />
    </>
  );
}

function Player() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { height, width } = useWindowDimensions();
  // Streamed parts play from the original post: the video found on this phone fills them in.
  const workout = useResolvedWorkout(useWorkout(id));
  const settings = useStore((s) => s.settings);
  const p = usePlayer(workout, settings.countdownSec);
  const [howTo, setHowTo] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  // The clock holds while "End this workout?" is up; Keep going restarts it only if we stopped it.
  const pausedForExit = useRef(false);
  const askToEnd = () => {
    pausedForExit.current = !p.paused && p.phase !== 'done';
    if (pausedForExit.current) p.togglePause();
    setConfirmExit(true);
  };
  const keepGoing = () => {
    setConfirmExit(false);
    if (pausedForExit.current) p.togglePause();
    pausedForExit.current = false;
  };
  // Every workout opens with the start countdown.
  useEffect(() => {
    if (p.phase === 'ready' && p.steps.length) p.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.steps.length]);

  // The session starts with the first exercise (the get-ready countdown doesn't count).
  const startedAt = useRef<number | null>(null);
  useEffect(() => {
    if (startedAt.current === null && p.phase !== 'ready' && p.phase !== 'intro') startedAt.current = Date.now();
  }, [p.phase]);

  // Where the active time goes, for the finish screen: each stretch of the clock is added to work
  // or rest when the step (or its get-ready countdown) ends. Countdowns count as rest.
  const split = useRef<TimeSplit>({ work: 0, rest: 0 });
  const segment = useRef<{ kind: keyof TimeSplit | null; from: number }>({ kind: null, from: 0 });
  useEffect(() => {
    const seg = segment.current;
    if (seg.kind) split.current[seg.kind] += Math.max(0, p.elapsed - seg.from);
    const running = p.phase === 'running';
    segment.current = {
      kind: running && p.step?.kind === 'work' ? 'work' : running || p.phase === 'countdown' ? 'rest' : null,
      from: p.elapsed,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.index, p.phase]);

  // Record the session once (markPlayed changes `workout`, so guard against re-running).
  const recorded = useRef(false);
  const record = (completed: boolean) => {
    if (recorded.current || !workout) return;
    recorded.current = true;
    useStore.getState().markPlayed(workout.id, completed);
    // An early exit is only worth logging once some work was done.
    if (startedAt.current === null || (!completed && p.workDone === 0 && p.elapsed < 60)) return;
    const session = {
      workoutId: workout.id,
      title: workout.title,
      category: workout.category,
      startedAt: startedAt.current,
      endedAt: Date.now(),
      activeSec: Math.round(p.elapsed),
      movesDone: p.workDone,
      movesTotal: p.steps.filter((s) => s.kind === 'work').length,
      completed,
    };
    const id = useStore.getState().logSession(session);
    if (useStore.getState().settings.health) void saveToHealth({ ...session, id });
  };
  useEffect(() => {
    if (p.phase === 'done') record(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.phase]);

  // Hands-free and off-screen controls share one meaning for play / pause / next / previous.
  const control = (cmd: VoiceCommand | LiveActivityAction) => {
    if (p.phase === 'done' || p.phase === 'ready') return;
    const starting = p.phase === 'intro' || p.phase === 'countdown';
    if (cmd === 'toggle') p.togglePause();
    else if (cmd === 'play') {
      if (p.paused) p.togglePause();
      else if (starting) p.goNow();
    } else if (cmd === 'pause') {
      if (!p.paused) p.togglePause();
    } else if (cmd === 'next') {
      if (starting) p.goNow();
      else p.next();
    } else p.prev();
  };

  // Hands-free: "play", "pause", "next", "previous" (Settings → Voice commands; app build only).
  useVoiceCommands(settings.voiceCommands && p.phase !== 'done' && p.phase !== 'ready', control);

  // Lock Screen / Dynamic Island, with previous, play-pause and next buttons (iOS app build only).
  useWorkoutLiveActivity(workout, p, control);

  // Keep the clock running when the app goes to the background or the phone locks (iOS freezes
  // silent apps). Stops when the workout ends, and after a long pause so a forgotten workout
  // doesn't keep the phone awake; resuming (on screen or from the Lock Screen) starts it again.
  const live = p.phase !== 'ready' && p.phase !== 'done';
  useEffect(() => {
    if (Platform.OS !== 'ios' || !live) return;
    if (!p.paused) {
      keepAlive.start();
      return;
    }
    const id = setTimeout(keepAlive.stop, PAUSE_KEEP_ALIVE_MS);
    return () => clearTimeout(id);
  }, [live, p.paused]);
  useEffect(() => () => keepAlive.stop(), []);
  useEffect(() => {
    if (!live) keepAlive.stop();
  }, [live]);

  if (!workout) return <View className="flex-1 bg-background" />;

  // A workout whose parts were all emptied in the editor has nothing to play.
  if (!p.steps.length) {
    return (
      <View className="flex-1 items-center justify-center gap-6 bg-background px-6">
        <AppText variant="title" className="text-center">
          This workout has no exercises yet
        </AppText>
        <AppText variant="body" className="text-center text-muted">
          Add some in Edit workout, then start again.
        </AppText>
        <ActionButton label="Back" onPress={() => router.back()} className="w-full" />
      </View>
    );
  }

  if (p.phase === 'done') {
    // On a tablet the summary and the countdown sit in a centred column; the player itself uses the whole screen
    // (video beside the controls in landscape, see PlayerView).
    return (
      <Column backdrop>
      <FinishSummary
        workout={workout}
        steps={p.steps}
        elapsed={p.elapsed}
        movesDone={p.workDone}
        split={split.current}
        startedAt={startedAt.current}
        onClose={() => router.back()}
      />
      </Column>
    );
  }

  const step = p.step;
  const exercise = step?.kind === 'work' ? step.exercise : (step?.next ?? null);
  // The start countdown covers the player, which is already drawn underneath so the first clips load
  // meanwhile (Nick, Dec 13): the same player carries on when the countdown ends, so its clip shows at once.
  const intro = p.phase === 'intro';

  return (
    <>
      <View className="flex-1" pointerEvents={intro ? 'none' : 'auto'} accessibilityElementsHidden={intro} importantForAccessibility={intro ? 'no-hide-descendants' : 'auto'}>
        <PlayerView workout={workout} p={p} width={width} height={height} showVideo={settings.showVideo} onEnd={askToEnd} onHowTo={() => setHowTo(true)} warming={intro} />
      </View>
      {intro ? (
        <View style={StyleSheet.absoluteFill} className="bg-background">
          <Column backdrop>
            <StartCountdown workout={workout} p={p} onExit={() => router.back()} />
          </Column>
        </View>
      ) : null}
      <Sheet isOpen={howTo} onClose={() => setHowTo(false)} title={exercise?.name}>
        {exercise ? <ExerciseDetails exercise={exercise} /> : null}
      </Sheet>

      <EndWorkoutSheet
        open={confirmExit}
        onEnd={() => {
          setConfirmExit(false);
          record(false);
          router.back();
        }}
        onKeepGoing={keepGoing}
      />
    </>
  );
}

// Each number lands with a short fade and settle (never from scale 0).
const countIn = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.9 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT },
})
  .duration(DURATION.base)
  .reduceMotion(ReduceMotion.System);

/** The big "get ready" countdown that opens every workout. Tap the number or "Start now" to skip it. */
function StartCountdown({ workout, p, onExit }: { workout: Workout; p: ReturnType<typeof usePlayer>; onExit: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = grid(Math.min(width - 96, 280));
  const first = p.steps.find((s) => s.kind === 'work');
  const n = Math.max(1, Math.ceil(p.remaining));
  const firstMeta = first?.kind === 'work' ? (first.mode === 'time' ? clock(first.durationSec) : workLabel(first)) : '';

  return (
    <View className="flex-1 bg-background px-5" style={{ paddingTop: insets.top + 6, paddingBottom: Math.max(insets.bottom, 16) }}>
      <View className="flex-row items-center justify-between">
        <RoundButton icon={X} label="Close" tone="ghost" size={48} onPress={onExit} />
        <AppText variant="overline">Get ready</AppText>
        <View className="size-12" />
      </View>

      <View className="flex-1 items-center justify-evenly">
        <AppText variant="display" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} className="text-center text-[32px] leading-[36px]">
          {workout.title}
        </AppText>

        <Tappable onPress={p.goNow} feedback="firm" accessibilityLabel={`Starting in ${n}. Tap to start now`} scale={0.98}>
          <ProgressRing
            size={size}
            stroke={24}
            progress={p.phaseTotal ? 1 - p.remaining / p.phaseTotal : 0}
            color="accent"
            stepMs={120}
            endsAt={p.timerEndsAt}
            timerKey={`timer-${p.timerRev}`}
          >
            <Animated.View key={n} entering={countIn}>
              <AppText
                variant="number"
                className="text-white"
                style={{ fontSize: grid(size * 0.4), lineHeight: grid(size * 0.44), fontVariant: ['tabular-nums'] }}
              >
                {n}
              </AppText>
            </Animated.View>
            {p.paused ? (
              <AppText variant="label" className="-mt-4 text-muted">
                Paused
              </AppText>
            ) : null}
          </ProgressRing>
        </Tappable>

        {first?.kind === 'work' ? (
          <ExerciseTile
            title={first.exercise.name}
            meta={
              <>
                <AppText variant="caption" className="text-accent">
                  First up
                </AppText>
                {firstMeta ? ` · ${firstMeta}` : ''}
              </>
            }
            equipment={first.exercise.equipment}
          />
        ) : null}
      </View>

      <View className="flex-row items-center justify-center gap-4 pt-2">
        <Tappable onPress={p.togglePause} feedback="firm" accessibilityLabel={p.paused ? 'Resume countdown' : 'Pause countdown'}>
          <View className="size-18 items-center justify-center rounded-full bg-default">
            <Icon icon={p.paused ? Play : Pause} size={32} strokeWidth={2.6} />
          </View>
        </Tappable>
        <Tappable onPress={p.goNow} feedback="firm" accessibilityLabel="Start now">
          <View className="h-18 flex-row items-center gap-2 rounded-full bg-accent px-8">
            <Icon icon={ChevronsRight} size={24} color="accent-foreground" />
            <AppText variant="headline" className="text-[18px] leading-[24px] text-accent-foreground">
              Start now
            </AppText>
          </View>
        </Tappable>
      </View>
    </View>
  );
}
