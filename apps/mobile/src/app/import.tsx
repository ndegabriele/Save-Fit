import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, cn, Input, Label, TextArea, TextField, Description } from 'heroui-native';
import { Check, ClipboardPaste, Info, Link2, Sparkles, X } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, View } from 'react-native';
import Animated, {
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { AppText } from '@/components/ui/text';
import { hasServer, STAGE_COPY, type ImportStage } from '@/lib/api';
import { haptic } from '@/lib/feedback';
import { beginImport } from '@/lib/import-runner';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { useStore, useWorkout } from '@/lib/store';
import { useColor } from '@/lib/theme';

// iOS builds from a free Apple ID leave out the share extension (see app.config.ts).
const SHARE_SHEET = Platform.OS !== 'ios' || Constants.expoConfig?.extra?.iosShare === true;

// The title already says when it's ready, so 'done' isn't a row of its own.
const STAGES: ImportStage[] = ['fetching', 'reading', 'watching', 'structuring'];

export default function ImportScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ url?: string; text?: string; auto?: string }>();
  const [url, setUrl] = useState(params.url ?? extractUrl(params.text) ?? '');
  const [notes, setNotes] = useState(params.text && params.text !== params.url ? params.text : '');
  const [error, setError] = useState<string | null>(null);
  // Only a problem with the link itself marks the field red, not a server that can't be reached.
  const [linkError, setLinkError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [workoutId, setWorkoutId] = useState<string | null>(null);
  const started = useRef(false);

  const submit = async () => {
    if (busy) return;
    const link = url.trim() || null;
    const text = notes.trim() || null;
    if (!link && !text) {
      setLinkError(true);
      return setError('Paste a link or the workout text.');
    }
    setBusy(true);
    setError(null);
    setLinkError(false);
    try {
      const id = await beginImport({ url: link, text });
      haptic.success();
      setWorkoutId(id);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not start the import.';
      setError(
        /fetch failed|could not connect|network request failed|failed to fetch/i.test(message)
          ? "Can't reach the Save Fit server. Check that it's running and that your phone is on the same Wi-Fi."
          : message,
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (params.auto === '1' && !started.current && (url || notes) && hasServer()) {
      started.current = true;
      void submit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const paste = async () => {
    const value = await Clipboard.getStringAsync();
    const found = extractUrl(value);
    if (found) setUrl(found);
    else if (value) setNotes(value);
    haptic.select();
  };

  return (
    <Screen top={false} className="pt-8">
      <View className="flex-row items-center justify-between px-5 pb-2">
        <AppText variant="title">Save a workout</AppText>
        <RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />
      </View>

      {workoutId ? (
        <Progress
          workoutId={workoutId}
          onDone={() => router.replace({ pathname: '/workout/[id]/review', params: { id: workoutId } })}
          onLibrary={() => router.back()}
        />
      ) : (
        <ScrollView
          contentContainerClassName="gap-5 px-5 pb-10 pt-3"
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
        >
          <View className="gap-3 rounded-[28px] bg-cat-mixed p-5">
            <View className="size-11 items-center justify-center rounded-full bg-foreground">
              <Icon icon={Sparkles} size={20} color="background" />
            </View>
            <AppText variant="display">Drop a reel,{'\n'}get a workout.</AppText>
            <AppText variant="body" className="text-foreground/80">
              {SHARE_SHEET
                ? 'Tip: in Instagram or TikTok tap Share → Save Fit and it lands here on its own.'
                : 'Tip: in Instagram or TikTok tap Share → Copy link, then tap the paste button below.'}
            </AppText>
          </View>

          <TextField isInvalid={linkError}>
            <Label>Link</Label>
            <View className="flex-row items-center gap-2">
              <View className="flex-1">
                <Input
                  value={url}
                  onChangeText={setUrl}
                  placeholder="https://www.instagram.com/reel/…"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
              </View>
              <RoundButton icon={ClipboardPaste} label="Paste from clipboard" size={48} tone="ghost" onPress={paste} />
            </View>
            <Description>Instagram, TikTok, YouTube Shorts and most video links work.</Description>
          </TextField>

          <TextField>
            <Label>Caption or notes (optional)</Label>
            <TextArea
              value={notes}
              onChangeText={setNotes}
              placeholder="Paste the caption if the post lists the exercises, or write your own workout."
              numberOfLines={5}
            />
          </TextField>

          {error ? (
            <AppText variant="label" className="text-danger">
              {error}
            </AppText>
          ) : null}
          {!hasServer() ? <AppText variant="caption">No server is set up yet. Add its address in Settings first.</AppText> : null}

          <Button size="lg" onPress={submit} isDisabled={busy || !hasServer()} className="h-16">
            <Icon icon={Link2} size={20} color="accent-foreground" />
            <Button.Label className="text-[16px] leading-[24px]">{busy ? 'Sending…' : 'Save workout'}</Button.Label>
          </Button>
        </ScrollView>
      )}
    </Screen>
  );
}

function Progress({ workoutId, onDone, onLibrary }: { workoutId: string; onDone: () => void; onLibrary: () => void }) {
  const workout = useWorkout(workoutId);
  const stage: ImportStage = workout?.status === 'ready' ? 'done' : workout?.status === 'failed' ? 'failed' : ((workout?.jobStage as ImportStage) ?? 'queued');
  const current = STAGES.indexOf(stage);
  // Steps reached so far (the server can skip one between polls; a failure keeps what was reached).
  const reached = useRef(1);
  reached.current = stage === 'done' ? STAGES.length : Math.max(reached.current, current + 1);
  const shownCount = reached.current;

  // Ready: go straight to the review screen instead of showing four ticks.
  useEffect(() => {
    if (stage !== 'done') return;
    // Long enough to see the last tile pop.
    const t = setTimeout(onDone, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  return (
    // Scrolls rather than squeezing, so the title keeps its space when the buttons appear.
    <ScrollView contentContainerClassName="grow gap-6 px-5 pt-3" contentContainerStyle={{ paddingBottom: 40 }}>
      {stage === 'done' || stage === 'failed' ? (
        <View className="gap-2">
          <AppText variant="display">{stage === 'done' ? 'Your workout is ready' : 'That didn’t work'}</AppText>
          <AppText variant="body" className="text-muted">
            {stage === 'failed' ? (workout?.error ?? 'Something went wrong.') : 'It’s in your library too.'}
          </AppText>
        </View>
      ) : (
        // While it works: no heading, just a short note that it's safe to leave.
        <View className="flex-row items-center gap-3 rounded-[22px] bg-surface px-4 py-4 shadow-surface">
          <Icon icon={Info} size={20} color="muted" />
          <AppText variant="body" className="min-w-0 flex-1 text-muted">
            You can close this. It’ll be in your library in about a minute.
          </AppText>
        </View>
      )}
      <View className="gap-2">
        {/* A step's tile rises in when that step starts, and pops once it's done. */}
        {STAGES.slice(0, shownCount).map((s, i) => (
          <StepTile key={s} index={i} label={STAGE_COPY[s]} state={stage === 'done' || current > i ? 'done' : stage === 'failed' ? 'stopped' : 'active'} />
        ))}
      </View>
      <View className="mt-auto gap-3 pt-4">
        {stage === 'done' ? (
          <Button size="lg" className="h-16" onPress={onDone}>
            <Button.Label className="text-[16px] leading-[24px]">Open workout</Button.Label>
          </Button>
        ) : null}
        <Button size="lg" variant="tertiary" className="h-14" onPress={onLibrary}>
          <Button.Label className="text-foreground">Back to library</Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}

const TILE_RISE = 16;

/** One import step: rises in softly when it starts, pops slightly when it's done. */
function StepTile({ index, label, state }: { index: number; label: string; state: 'active' | 'done' | 'stopped' }) {
  const foreground = useColor('foreground');
  const reduceMotion = useReducedMotion();
  const done = state === 'done';
  const scale = useSharedValue(1);
  // Tiles that arrive already done (a step finished between polls) pop after they've risen in.
  const arrivedDone = useRef(done);
  const wasDone = useRef(false);

  useEffect(() => {
    if (!done || wasDone.current) return;
    wasDone.current = true;
    haptic.tap();
    if (reduceMotion) return;
    const delay = arrivedDone.current ? DURATION.slow - 80 + index * 60 : 0;
    scale.value = withDelay(
      delay,
      withSequence(withTiming(1.03, { duration: DURATION.press, easing: EASE_OUT }), withSpring(1, { duration: 380, dampingRatio: 0.6 })),
    );
  }, [done, index, reduceMotion, scale]);

  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    // Reanimated's web entering animation lifts the tile out of the layout, so the web preview skips it.
    <Animated.View
      entering={
        Platform.OS === 'web'
          ? undefined
          : FadeInDown.duration(DURATION.slow)
              .easing(EASE_OUT)
              .withInitialValues({ transform: [{ translateY: TILE_RISE }] })
              .reduceMotion(ReduceMotion.System)
      }
    >
      <Animated.View style={pop} className="h-16 flex-row items-center gap-4 rounded-[22px] bg-surface px-4 shadow-surface">
        <View className={cn('size-8 items-center justify-center rounded-full', done ? 'bg-accent' : 'bg-default')}>
          {done ? (
            <Animated.View
              entering={ZoomIn.duration(DURATION.fast)
                .easing(EASE_OUT)
                .withInitialValues({ transform: [{ scale: 0.6 }] })
                .reduceMotion(ReduceMotion.System)}
            >
              <Icon icon={Check} size={16} color="accent-foreground" />
            </Animated.View>
          ) : state === 'active' ? (
            <ActivityIndicator size="small" color={foreground} accessibilityLabel="Working on it" />
          ) : (
            <AppText variant="label" className="text-muted">
              {index + 1}
            </AppText>
          )}
        </View>
        <AppText variant="headline" className={state === 'stopped' ? 'text-muted' : undefined}>
          {label}
        </AppText>
      </Animated.View>
    </Animated.View>
  );
}

function extractUrl(text?: string | null): string | null {
  if (!text) return null;
  return text.match(/https?:\/\/\S+/)?.[0] ?? null;
}
