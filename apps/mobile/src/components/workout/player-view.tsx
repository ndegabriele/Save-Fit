import { cn } from 'heroui-native';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import Animated, { Keyframe, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BoldCheck } from '@/components/ui/bold-check';
import { ClockPill } from '@/components/ui/clock-pill';
import { Icon } from '@/components/ui/icon';
import { ChevronsRight, Info, Maximize2, Pause, Play, Plus, SkipBack, SkipForward, X } from '@/components/ui/icons';
import { ProgressRing } from '@/components/ui/progress-ring';
import { ProgressSquare } from '@/components/ui/progress-square';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { DiscLabel } from '@/components/workout/disc-label';
import { EXERCISE_TILE_HEIGHT, ExerciseTile } from '@/components/workout/exercise-tile';
import { PhaseGlow } from '@/components/workout/phase-glow';
import { RoundsBar } from '@/components/workout/rounds-bar';
import { workoutThumbnail } from '@/components/workout/thumb';
import { ClipDeck, type DeckClip } from '@/components/workout/video-clip';
import { BLOCK_LABEL, clock, distanceLabel, repClockText, stopwatch } from '@/lib/format';
import { grid } from '@/lib/grid';
import { DURATION, EASE_OUT, EASE_OUT_CSS } from '@/lib/motion';
import { clipVideo } from '@/lib/stream';
import type { PlayerState } from '@/lib/use-player';
import type { Exercise, Workout } from '@/lib/types';
import { COLUMN_MAX } from '@/lib/layout';

/** What the player screen shows and the buttons it calls: usePlayer's state and actions. */
export type PlayerControls = PlayerState & {
  next: () => void;
  /** Next on a move that wasn't done: moves on without counting it as finished. */
  skip: () => void;
  prev: () => void;
  togglePause: () => void;
  addTime: (sec: number) => void;
  goNow: () => void;
};

/**
 * The workout player's screen while a workout runs: the top bar, the rounds, and the two views of
 * the current move (the coach's video, and the big timer with its buttons) you swipe between.
 * The player and the intro both draw it, so the intro shows exactly the app's player.
 */
export function PlayerView({
  workout,
  p,
  width,
  height,
  showVideo,
  onEnd,
  onHowTo,
  view: wantView,
  warming,
}: {
  workout: Workout;
  p: PlayerControls;
  /** The screen's size: the window in the app, the phone's screen in the intro. */
  width: number;
  height: number;
  showVideo: boolean;
  onEnd: () => void;
  onHowTo: () => void;
  /** Swipes to this view (0 video, 1 controls) whenever it changes; the intro uses it. */
  view?: number;
  /** Drawn under the start countdown: the clips load meanwhile, so the first one shows the moment the workout starts. */
  warming?: boolean;
}) {
  const insets = useSafeAreaInsets();
  // 0 = video view, 1 = controls view. Remembered across exercises.
  const [view, setView] = useState(0);
  const [pageH, setPageH] = useState(0);
  const viewRef = useRef(0);
  viewRef.current = view;
  const pager = useRef<ScrollViewInstance>(null);
  const goToView = (i: number) => {
    setView(i);
    pager.current?.scrollTo({ x: i * width, animated: true });
  };
  useEffect(() => {
    if (wantView !== undefined) goToView(wantView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantView]);

  const step = p.step;
  // During a rest, the move coming up (with its own part's video: a merged workout's next part may be another coach's).
  const shown = step?.kind === 'work' ? step : (step?.nextStep ?? null);
  const exercise = shown?.exercise ?? (step?.kind === 'rest' ? step.next : null);
  const source = (shown ?? step)?.block.source ?? workout.source;
  // A carousel's clip plays from the one of its videos it was cut from.
  const video = showVideo && exercise?.clip ? clipVideo(exercise, source) : null;
  // YouTube (and a TikTok our own player doesn't have yet) plays in its own player, one for the whole workout:
  // the move's still or the cover stands in for it while it's paused, and in the small tile, where a second
  // player would load again on every swipe.
  const cover = source?.thumbnailUrl ?? workoutThumbnail(workout);
  // The clip now, and the nearest moves before and after it that play from another video (a carousel's
  // other slides), so those load out of sight and show the moment their move starts.
  const clipOf = (s: PlayerState['steps'][number] | undefined): DeckClip | null => {
    const w = s?.kind === 'work' ? s : (s?.nextStep ?? null);
    const ex = w?.exercise ?? null;
    const uri = showVideo && ex?.clip ? clipVideo(ex, (w ?? s)?.block.source ?? workout.source) : null;
    return uri && ex ? { uri, clip: ex.clip, poster: ex.still ?? cover } : null;
  };
  const deck: DeckClip | null = video ? { uri: video, clip: exercise?.clip, poster: exercise?.still ?? cover } : null;
  const neighbour = (dir: 1 | -1): DeckClip | null => {
    for (let i = p.index + dir; i >= 0 && i < p.steps.length; i += dir) {
      const c = clipOf(p.steps[i]);
      if (c && c.uri !== video) return c;
    }
    return null;
  };
  const around = deck ? [neighbour(1), neighbour(-1)] : [];
  // Sized so the whole controls view fits on one screen, no scrolling.
  // Exercise tile (fixed height) + gap (24) + action buttons (56) + space above the controls (40) come out of the measured page height.
  // Tablet landscape: one screen, video on the left and the controls column on the right (no swiping).
  const wide = width >= 768 && width > height && height >= 600;
  // Without a video, the controls stay a centred column instead of stretching across the whole iPad.
  const paneW = wide && video ? Math.min(560, Math.round(width * 0.45)) : wide ? Math.min(width, COLUMN_MAX) : width;
  const ringSize = grid(Math.max(144, Math.min(paneW - 96, wide ? 360 : 280, (pageH || height * 0.5) - (EXERCISE_TILE_HEIGHT + 120))));
  const workSteps = p.steps.filter((s) => s.kind === 'work').length;

  const isRest = step?.kind === 'rest';
  // Reps and distance both have no timer: the number shows, and a tap moves on when done.
  const isReps = step?.kind === 'work' && (step.mode === 'reps' || step.mode === 'distance');
  const big = step?.kind === 'work' ? discNumber(step) : { value: '', unit: '' };
  const isCountdown = p.phase === 'countdown';

  const meta = step?.kind === 'work' ? [step.sets > 1 ? `Set ${step.set} of ${step.sets}` : null].filter(Boolean).join('  ·  ') : '';

  const gear = exercise?.equipment ?? [];
  const side = step?.kind === 'work' && step.side ? (step.side === 'left' ? 'Left side' : 'Right side') : null;
  const title = isRest ? `Next: ${exercise?.name ?? 'Finish'}` : (exercise?.name ?? '');
  const hasHowTo = Boolean(exercise && (exercise.steps.length > 0 || exercise.cues.length > 0 || exercise.commonMistakes.length > 0));

  // Same timer and buttons in both views, just at different sizes.
  const small = (size: number) => size < 160;
  // Large rings (work and rest): a small "i" in the top-right corner opens How to do it;
  // on rep moves a pause/resume button mirrors it top-left.
  // (Outside the pressable, which clips its overflow.)
  // `controls`: the controls view, which keeps How to and Pause however small the timer gets (iPhone SE).
  const timer = (size: number, controls = false) => (
    <View style={{ width: size, height: size }}>
      {timerBody(size)}
      {hasHowTo && (controls || !small(size)) ? (
        // Same 56 pt height as the old pill; its right edge lines up with the elapsed-time pill in the header (20 pt from the edge).
        <View className="absolute top-0" style={{ right: -((paneW - size) / 2 - 20) }}>
          <RoundButton icon={Info} label={isRest ? 'How to do the next exercise' : 'How to do it'} tone="ghost" size={56} onPress={onHowTo} />
        </View>
      ) : null}
      {!isRest && small(size) && side ? (
        // L and R side by side under the number, half over the tile's bottom edge; the side you're on is lime.
        <View className="absolute left-0 right-0 flex-row justify-center gap-1" style={{ bottom: -SIDE_PILL / 2 }}>
          <SidePill side="Left side" compact on={side.startsWith('Left')} />
          <SidePill side="Right side" compact on={side.startsWith('Right')} />
        </View>
      ) : null}
      {isReps && (controls || !small(size)) ? (
        // Rep moves have no timer to tap, so pause/resume sits opposite the "i", mirrored on the left.
        <View className="absolute top-0" style={{ left: -((paneW - size) / 2 - 20) }}>
          {/* Lit lime while paused, so it's clear what to tap to carry on. */}
          <RoundButton icon={p.paused ? Play : Pause} label={p.paused ? 'Resume' : 'Pause'} tone={p.paused ? 'accent' : 'ghost'} size={56} feedback="none" onPress={p.togglePause} />
        </View>
      ) : null}
    </View>
  );
  const timerBody = (size: number) =>
    isReps && step?.kind === 'work' ? (
      <Tappable onPress={p.next} feedback="firm" accessibilityLabel="Done, next exercise" scale={0.98}>
        {small(size) ? (
          // Compact: a lighter rounded square (the side pills sit on its edges, see timer()).
          <View className="items-center justify-center rounded-3xl bg-default" style={{ width: size, height: size }}>
            <AppText variant="number" className="text-white" style={{ fontSize: grid(size * 0.4), lineHeight: grid(size * 0.44) }}>
              {big.value}
            </AppText>
            <DiscLabel size={size} text={big.unit} />
          </View>
        ) : (
          // Large: a solid disc the size of the timer ring, so a rep move doesn't look like a timed one.
          // Just the number and "reps", centred; the time on the move sits in the row underneath.
          <View className="items-center justify-center rounded-full bg-default" style={{ width: size, height: size }}>
            <AppText variant="number" className="text-white" style={{ fontSize: grid(size * 0.4), lineHeight: grid(size * 0.44) }}>
              {big.value}
            </AppText>
            <DiscLabel size={size} text={big.unit} />
          </View>
        )}
      </Tappable>
    ) : (
      <Tappable
        onPress={isCountdown ? p.goNow : p.togglePause}
        feedback="none"
        accessibilityLabel={isCountdown ? 'Start now' : p.paused ? 'Resume' : 'Pause'}
        scale={0.98}
      >
        {small(size) ? (
          // Compact: the same rounded square as the compact reps, the time running round its edge.
          <ProgressSquare
            size={size}
            radius={36}
            stroke={8}
            progress={p.phaseTotal ? 1 - p.remaining / p.phaseTotal : 0}
            color={isRest || isCountdown ? 'violet' : 'accent'}
            stepMs={120}
            endsAt={p.timerEndsAt}
            timerKey={`timer-${p.timerRev}`}
          >
            {timerText(size)}
          </ProgressSquare>
        ) : (
          <ProgressRing
            size={size}
            stroke={24}
            progress={p.phaseTotal ? 1 - p.remaining / p.phaseTotal : 0}
            color={isRest || isCountdown ? 'violet' : 'accent'}
            stepMs={120}
            endsAt={p.timerEndsAt}
            timerKey={`timer-${p.timerRev}`}
          >
            {timerText(size)}
          </ProgressRing>
        )}
      </Tappable>
    );
  const timerText = (size: number) => (
    <>
      <AppText variant="number" className="text-white" style={{ fontSize: grid(size * 0.3), lineHeight: grid(size * 0.36), fontVariant: ['tabular-nums'] }}>
        {isCountdown ? Math.ceil(p.remaining) : clock(p.remaining)}
      </AppText>
      {/* The small timer on the video page has no room for "Get ready": just the number there. */}
      {isCountdown && small(size) ? null : (
        <DiscLabel size={size} text={p.paused ? 'Paused' : isCountdown ? 'Get ready' : isRest ? 'Rest' : 'Work'} tight={false} />
      )}
    </>
  );

  const mainButton = (size: number, iconSize: number) =>
    isReps ? (
      <Tappable onPress={p.next} feedback="firm" accessibilityLabel="Done, next exercise">
        <View className="items-center justify-center rounded-full bg-accent" style={{ width: size, height: size }}>
          <Animated.View key="check" entering={iconIn}>
            <BoldCheck size={iconSize} color="accent-foreground" />
          </Animated.View>
        </View>
      </Tappable>
    ) : (
      <Tappable onPress={p.togglePause} feedback="firm" accessibilityLabel={p.paused ? 'Resume' : 'Pause'}>
        <View className="items-center justify-center rounded-full bg-accent" style={{ width: size, height: size }}>
          <Animated.View key={p.paused ? 'play' : 'pause'} entering={iconIn}>
            <Icon icon={p.paused ? Play : Pause} size={iconSize} color="accent-foreground" strokeWidth={2.6} />
          </Animated.View>
        </View>
      </Tappable>
    );

  // CONTROLS VIEW: big timer and buttons; the video shrinks to a thumbnail next to the title
  // (on a tablet in landscape the video sits beside it instead).
  const controlsPage = (
    // Clipped so the sliding exercise tile never crosses into the video beside it on a tablet.
    // Wide without a video it must not grow (flex-1) past its width, or the column fills the iPad again.
    <View style={{ width: paneW }} className={wide && !video ? 'overflow-hidden' : 'flex-1 overflow-hidden'}>
      <View className="flex-1 px-5 pt-4" onLayout={(e) => setPageH(e.nativeEvent.layout.height)}>
        {/* Timer / reps with its action row as one group, centred in the space above the exercise tile.
              The row keeps its height even when empty, so the timer never moves. */}
        <View className="flex-1 items-center justify-center gap-6">
          {timer(ringSize, true)}
          <View className="h-14 flex-row justify-center gap-3">
            {isRest ? (
              <>
                <Pillbutton icon={Plus} label="15 s" onPress={() => p.addTime(15)} />
                <Pillbutton icon={ChevronsRight} label="Skip rest" onPress={p.next} />
              </>
            ) : isReps ? (
              // Rep moves: the time on the move, with Left / Right either side of it on each-side moves (the current one lit).
              <>
                {side ? <SideTag label="Left" on={side.startsWith('Left')} compact /> : null}
                {/* EMOM: the time left in the interval, which runs on across its moves. AMRAP: the time left on
                      the part; For time: the part's clock counting up (the score is the time). Else the time on the move. */}
                <ClockPill size="lg" text={repClockText(p)} />
                {side ? <SideTag label="Right" on={side.startsWith('Right')} compact /> : null}
              </>
            ) : side ? (
              // Which side now: both shown, the current one lit.
              <>
                <SideTag label="Left" on={side.startsWith('Left')} />
                <SideTag label="Right" on={side.startsWith('Right')} />
              </>
            ) : null}
          </View>
        </View>
        {/* Exercise tile, just above the big controls: the video page's tile mirrored. Title, set and gear on the left, the clip
              where that page has the timer. Fixed height, so long titles or tags never move the timer. */}
        <ExerciseTile
          className="mt-6"
          stepIndex={p.index}
          title={title}
          meta={meta}
          equipment={gear}
          aside={
            video && !wide ? (
              <Tappable onPress={() => goToView(0)} accessibilityLabel="Show the coach’s video">
                <View>
                  <ClipDeck current={deck!} around={around} paused={p.paused || view !== 1} height={THUMB} width={THUMB} className="rounded-3xl" still />
                  <View className="absolute bottom-1 right-1 size-6 items-center justify-center rounded-full bg-black/60">
                    <Icon icon={Maximize2} size={12} color="#FFFFFF" />
                  </View>
                </View>
              </Tappable>
            ) : null
          }
        />
      </View>

      {/* Big controls: easy to hit mid-set, sweaty hands, from a distance. */}
      <View className="flex-row items-center justify-between px-8 pt-2">
        <RoundButton icon={SkipBack} label="Previous" tone="ghost" size={72} onPress={p.prev} />
        {mainButton(104, 44)}
        <RoundButton icon={SkipForward} label="Next" tone="ghost" size={72} onPress={isRest ? p.next : p.skip} />
      </View>
    </View>
  );

  const glow = <PhaseGlow tone={isRest || isCountdown ? 'rest' : step?.kind === 'work' && p.phase === 'running' ? 'work' : null} paused={p.paused} />;
  const header = (
    <>
      {/* Top bar */}
      <View className="flex-row items-center justify-between px-5">
        <RoundButton icon={X} label="End workout" tone="ghost" size={48} onPress={onEnd} />
        <View className="items-center">
          <AppText variant="overline">{step ? BLOCK_LABEL[step.block.kind] : ''}</AppText>
          <AppText variant="label">
            {Math.min(p.workDone + 1, workSteps)} / {workSteps}
          </AppText>
        </View>
        <ClockPill text={stopwatch(p.elapsed)} />
      </View>

      {/* Rounds of the current part: one segment per round, filling as you go. */}
      <RoundsBar steps={p.steps} index={p.index} partClock={p.partClock} lap={p.lap} />
    </>
  );

  // Tablet in landscape with a video (Nick, 2026-12-07/08): the coach's clip fills the left side, top to bottom
  // in a rounded container; the header, rounds and controls make up the column on the right.
  if (wide && video) {
    return (
      <View className="flex-1 flex-row bg-background">
        {/* The rest/work glow and its breathing run across the whole screen, behind the video and the
              workout alike (Nick, 2026-12-08): first, so everything else sits on top of it. */}
        {glow}
        {/* The video in its own rounded container, inset a little from the screen's edges so it reads as one. */}
        <View className="flex-1 pl-5" style={{ paddingTop: insets.top + 6, paddingBottom: Math.max(insets.bottom, 16) }}>
          <View className="flex-1 overflow-hidden rounded-[32px] bg-surface">
            <ClipDeck current={deck!} around={around} paused={p.paused} className="flex-1 rounded-[32px]" front warming={warming} />
          </View>
        </View>
        <View style={{ width: paneW, paddingTop: insets.top + 6, paddingBottom: Math.max(insets.bottom, 16) }}>
          {header}
          <View className="flex-1 flex-row">{controlsPage}</View>
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top + 6, paddingBottom: Math.max(insets.bottom, 16) }}>
      {/* The countdown before a timed move carries on in the rest colour, so rest → get ready reads as one stretch. */}
      {glow}
      {header}

      {/* Two views of the same exercise, swipe between them. Controls work the same in both. */}

      {wide ? (
        // Wide without a video (with one, see above): the controls as a centred column.
        <View className="flex-1 flex-row justify-center">{controlsPage}</View>
      ) : (
        <ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          scrollEnabled={Boolean(video)}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setView(Math.round(e.nativeEvent.contentOffset.x / width))}
          onScroll={(e) => {
            const next = Math.round(e.nativeEvent.contentOffset.x / width);
            if (next !== viewRef.current) setView(next);
          }}
          scrollEventThrottle={64}
          className="flex-1"
        >
          {video ? (
            // VIDEO VIEW: the coach's clip fills the screen, compact controls in a tile underneath.
            <View style={{ width }} className="flex-1 gap-3 px-4 pt-3">
              <View className="flex-1 overflow-hidden rounded-[32px] bg-surface">
                <ClipDeck current={deck!} around={around} paused={p.paused || view !== 0} className="flex-1 rounded-[32px]" front warming={warming} />
              </View>
              <ExerciseTile
                stepIndex={p.index}
                title={title}
                meta={meta}
                equipment={gear}
                aside={timer(THUMB)}
                footer={
                  <View className="flex-row items-center justify-between px-4">
                    <RoundButton icon={SkipBack} label="Previous" tone="ghost" size={56} onPress={p.prev} />
                    {mainButton(72, 32)}
                    <RoundButton icon={SkipForward} label="Next" tone="ghost" size={56} onPress={isRest ? p.next : p.skip} />
                  </View>
                }
              />
            </View>
          ) : null}

          {controlsPage}
        </ScrollView>
      )}
      {/* View switcher, under the play/pause button. Not needed when both views fit side by side. */}
      {video && !wide ? (
        <View className="flex-row justify-center gap-1 pt-1" accessibilityRole="tablist">
          {(['Video', 'Controls'] as const).map((label, i) => (
            <Tappable key={label} onPress={() => goToView(i)} feedback="select" accessibilityLabel={`${label} view`} className="px-1 py-2">
              <Animated.View
                className={cn('h-2 rounded-full', view === i ? 'bg-foreground' : 'bg-foreground/30')}
                style={{
                  width: view === i ? 32 : 8,
                  transitionProperty: ['width', 'backgroundColor'],
                  transitionDuration: 200,
                  transitionTimingFunction: EASE_OUT_CSS,
                }}
              />
            </Tappable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

// Play/pause/done icon swap: quick fade + settle so the change reads as one button changing state.
const iconIn = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.9 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT },
})
  .duration(DURATION.press)
  .reduceMotion(ReduceMotion.System);

/** Size of the compact L / R pills under the small reps and timer tiles. */
const SIDE_PILL = 24;
/** The square on the right of both header tiles: the clip on the timer page, the timer on the video page. */
const THUMB = 88;

function SidePill({ side, compact, on = true, className, style }: { side: string; compact?: boolean; on?: boolean; className?: string; style?: object }) {
  return (
    <View
      className={cn(
        'items-center justify-center rounded-full',
        on ? 'border-2 border-surface bg-accent' : 'border-2 border-surface bg-default',
        compact ? 'size-6' : 'h-7 px-3',
        className,
      )}
      style={style}
      accessibilityLabel={on ? `${side} now` : side}
    >
      <AppText
        variant="label"
        className={cn('font-semibold uppercase', on ? 'text-accent-foreground' : 'text-muted')}
        style={{ fontSize: compact ? 12 : 12, lineHeight: 16 }}
      >
        {compact ? side[0] : side.replace(' side', '')}
      </AppText>
    </View>
  );
}

/** Left / Right, the same size as the action pills; the side you're on is lime. */
function SideTag({ label, on, compact }: { label: string; on: boolean; compact?: boolean }) {
  // compact: narrower and the same fixed width for both, so Left, the rep clock and Right fit on one row
  // and the clock stays dead centre (LEFT is shorter than RIGHT, which used to push it off).
  return (
    <View
      className={cn('h-14 items-center justify-center rounded-full px-6', compact ? 'w-28' : 'min-w-32', on ? 'bg-accent' : 'bg-default')}
      accessibilityLabel={on ? `${label} side now` : `${label} side`}
    >
      <AppText variant="headline" className={cn('uppercase', on ? 'text-accent-foreground' : 'text-muted')}>
        {label}
      </AppText>
    </View>
  );
}

function Pillbutton({ icon, label, onPress }: { icon: typeof Plus; label: string; onPress: () => void }) {
  return (
    <Tappable onPress={onPress} accessibilityLabel={label}>
      <View className="h-14 flex-row items-center gap-2 rounded-full bg-default px-6">
        <Icon icon={icon} size={20} />
        <AppText variant="headline">{label}</AppText>
      </View>
    </Tappable>
  );
}

/** The big number on the disc and the word under it: "12" reps, "400" m, "1.5" km. */
function discNumber(step: { mode: Exercise['mode']; reps: number; distanceM: number }): { value: string; unit: string } {
  if (step.mode !== 'distance') return { value: String(step.reps), unit: 'reps' };
  const [value, unit] = distanceLabel(step.distanceM).split(' ');
  return { value: value ?? '', unit: unit ?? 'm' };
}
