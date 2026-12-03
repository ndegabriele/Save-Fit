import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { cn, Input, TextArea, TextField } from 'heroui-native';
import { Check, ClipboardPaste, Images, Info, Lightbulb, Link2, Sparkles, Video, X } from '@/components/ui/icons';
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
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { Icon } from '@/components/ui/icon';
import { ModalHeader } from '@/components/ui/modal-header';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { BulletList, InfoButton } from '@/components/ui/info-button';
import { Sheet } from '@/components/ui/sheet';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { allowanceText, canImport, setAccount, useAccount, type Account } from '@/lib/account';
import { ApiError, hasServer, OWN_VIDEO_STAGE_COPY, STAGE_COPY, STREAM_STAGE_COPY, type ImportStage, type LocalVideo } from '@/lib/api';
import { haptic } from '@/lib/feedback';
import { beginImport } from '@/lib/import-runner';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { usePickedVideo } from '@/lib/picked-video';
import { useWorkout } from '@/lib/store';
import { useColor } from '@/lib/theme';

/** The tips tray, one group per way in; nothing said twice. */
const TIPS: { title: string; items: string[] }[] = [
  {
    title: 'Links from social media',
    items: ['Structured videos that show each exercise clearly work best.', 'Only fitness videos are added.'],
  },
  {
    title: 'Your own video',
    items: ['Film the exercises clearly, one section at a time.', 'Keep your whole body in frame and pause between moves.'],
  },
  {
    title: 'Notes',
    items: ['The more you add, the better: equipment, exercises, reps, sets, timings and rest.', 'For a post, paste its caption if it lists the exercises.'],
  },
];

// The title already says when it's ready, so 'done' isn't a row of its own.
const STAGES: ImportStage[] = ['fetching', 'reading', 'watching', 'structuring'];

export default function ImportScreen() {
  const router = useRouter();
  // `workout`: an import already started elsewhere (Settings → Streaming test), shown from its progress.
  const params = useLocalSearchParams<{ url?: string; text?: string; auto?: string; workout?: string }>();
  const [url, setUrl] = useState(params.url ?? extractUrl(params.text) ?? '');
  const [notes, setNotes] = useState(params.text && params.text !== params.url ? params.text : '');
  const video = usePickedVideo((s) => s.video);
  const setVideo = usePickedVideo((s) => s.setVideo);
  const [error, setError] = useState<string | null>(null);
  // Only a problem with the link itself marks the field red, not a server that can't be reached.
  const [linkError, setLinkError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [workoutId, setWorkoutId] = useState<string | null>(params.workout ?? null);
  const [tipsOpen, setTipsOpen] = useState(false);
  const started = useRef(false);
  const account = useAccount((s) => s.account);
  /** Out of conversions: the paywall for a free account, packs for a subscriber. */
  const getMore = (a: Account | null) => router.push(a && a.plan !== 'free' ? '/credits' : { pathname: '/paywall', params: { reason: 'limit' } });

  // A recorded or picked video belongs to this visit of the screen only.
  useEffect(() => () => setVideo(null), [setVideo]);

  const submit = async () => {
    if (busy) return;
    const link = url.trim() || null;
    const text = notes.trim() || null;
    if (!link && !text && !video) {
      setLinkError(true);
      return setError('Paste a link, add a video or write the workout in the notes.');
    }
    if (!canImport(account)) return getMore(account);
    setBusy(true);
    setError(null);
    setLinkError(false);
    try {
      // Your own video wins over a link; the notes go with either.
      const id = await beginImport(video ? { video, text } : { url: link, text });
      haptic.success();
      setVideo(null);
      setWorkoutId(id);
    } catch (e) {
      // Allowance used up (the server has the final say): show where to get more, keep what was typed.
      if (e instanceof ApiError && e.code === 'allowance') {
        const latest = (e.body.account as Account | undefined) ?? account;
        if (e.body.account) setAccount(e.body.account as Account);
        setError(e.message);
        getMore(latest);
        return;
      }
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

  const pickVideo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      // iOS hands back a 720p H.264 copy: quicker to upload and plays everywhere.
      videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    const asset = res.canceled ? null : res.assets[0];
    if (asset) setVideo({ uri: asset.uri, duration: asset.duration ? asset.duration / 1000 : null });
  };

  return (
    <Screen top={false} className="pt-8">
      <ModalHeader
        title="Save a workout"
        action={<RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />}
      />

      {workoutId ? (
        <Progress
          workoutId={workoutId}
          onDone={() => router.replace({ pathname: '/workout/[id]/review', params: { id: workoutId } })}
          onLibrary={() => {
            if (!params.workout) return router.back();
            // Started from Settings: the library is the other tab.
            router.dismissAll();
            router.navigate('/');
          }}
        />
      ) : (
        <ScrollView
          contentContainerClassName="gap-8 px-5 pb-32 pt-3"
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
        >
          {/* The link lives inside the coloured tile: the main way in. */}
          <View className="gap-4 rounded-[28px] bg-cat-mixed p-5">
            <View className="size-11 items-center justify-center rounded-full bg-foreground">
              <Icon icon={Sparkles} size={20} color="background" />
            </View>
            <View className="gap-2">
              <AppText variant="display">Drop a reel,{'\n'}get a workout.</AppText>
              <AppText variant="body" className="text-foreground/80">
                Instagram, Facebook, TikTok, YouTube and most video links work.
              </AppText>
            </View>
            <TextField isInvalid={linkError}>
              <View className="flex-row items-center gap-2">
                <View className="flex-1">
                  <Input
                    value={url}
                    onChangeText={setUrl}
                    placeholder="Paste link here"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    accessibilityLabel="Link"
                  />
                </View>
                <RoundButton icon={ClipboardPaste} label="Paste from clipboard" tone="accent" size={48} feedback="none" onPress={paste} />
              </View>
            </TextField>
          </View>

          <Section title="Your own video" heading="title">
            {video ? (
              <PickedVideo video={video} onRemove={() => setVideo(null)} />
            ) : (
              <View className="flex-row gap-3">
                <SourceTile icon={Video} label="Record" onPress={() => router.push('/record')} />
                <SourceTile icon={Images} label="Upload" onPress={pickVideo} />
              </View>
            )}
          </Section>

          <Section title="Notes" heading="title">
            <TextField>
              <TextArea
                value={notes}
                onChangeText={setNotes}
                placeholder="Equipment, exercises, reps, sets, timings, rest… The more you add, the better."
                numberOfLines={4}
                accessibilityLabel="Notes"
              />
            </TextField>
          </Section>

          <InfoButton icon={Lightbulb} tone="violet" label="Tips for a better workout" onPress={() => setTipsOpen(true)} />

          <View className="gap-3">
            {error ? (
              <AppText variant="label" className="text-danger">
                {error}
              </AppText>
            ) : null}
            {!hasServer() ? <AppText variant="caption">No server is set up yet. Add its address in Settings first.</AppText> : null}
          </View>
        </ScrollView>
      )}

      {/* Pinned to the bottom so Save is always in reach while the sheet scrolls. */}
      {workoutId ? null : (
        <BottomBar>
          {account ? <AllowanceNote account={account} onMore={() => getMore(account)} /> : null}
          <ActionButton
            icon={video ? Video : Link2}
            label={busy ? (video ? 'Uploading…' : 'Sending…') : 'Save workout'}
            onPress={submit}
            isDisabled={busy || !hasServer()}
          />
        </BottomBar>
      )}

      <Sheet isOpen={tipsOpen} onClose={() => setTipsOpen(false)} title="Tips for a better workout" heightRatio={0.72}>
        <View className="gap-6">
          {TIPS.map((g) => (
            <Section key={g.title} title={g.title}>
              <BulletList items={g.items} tone="violet" />
            </Section>
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

/** Above Save workout: what's left, and a way to get more. */
function AllowanceNote({ account, onMore }: { account: Account; onMore: () => void }) {
  const empty = !canImport(account);
  return (
    <View className="flex-row items-center justify-center gap-2">
      <AppText variant="label" className={empty ? 'text-danger' : 'text-muted'}>
        {allowanceText(account)}
      </AppText>
      <Tappable onPress={onMore} accessibilityLabel="Get more workouts" hitSlop={8}>
        <AppText variant="label" className="text-violet">
          Get more
        </AppText>
      </Tappable>
    </View>
  );
}

/** Record or Upload: one half of the row. */
function SourceTile({ icon, label, onPress }: { icon: typeof Video; label: string; onPress: () => void }) {
  return (
    <Tappable onPress={onPress} accessibilityLabel={label} className="flex-1">
      <View className="h-24 items-center justify-center gap-2 rounded-[22px] bg-surface shadow-surface">
        <View className="size-10 items-center justify-center rounded-full bg-default">
          <Icon icon={icon} size={20} color="foreground" />
        </View>
        <AppText variant="headline">{label}</AppText>
      </View>
    </Tappable>
  );
}

/** The recorded or picked video, playing silently, with a way to take it off. */
function PickedVideo({ video, onRemove }: { video: LocalVideo; onRemove: () => void }) {
  const player = useVideoPlayer({ uri: video.uri }, (p) => {
    p.muted = true;
    p.loop = true;
    p.play();
  });
  const [length, setLength] = useState(video.duration ?? null);
  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay' && player.duration) setLength(player.duration);
    });
    return () => sub.remove();
  }, [player]);
  return (
    <View className="flex-row items-center gap-4 rounded-[22px] bg-surface p-3 shadow-surface">
      <View className="h-24 w-16 overflow-hidden rounded-2xl bg-default">
        <VideoView player={player} style={{ width: 64, height: 96 }} contentFit="cover" nativeControls={false} />
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <AppText variant="headline">Your video</AppText>
        <AppText variant="label" className="text-muted">
          {length ? `${clock(length)} · ` : ''}What you say is turned into text too.
        </AppText>
      </View>
      <RoundButton icon={X} label="Remove video" tone="ghost" size={40} onPress={onRemove} />
    </View>
  );
}

function clock(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
          <StepTile key={s} index={i} label={(workout?.uploadJobId ? OWN_VIDEO_STAGE_COPY : workout?.source?.streamed ? STREAM_STAGE_COPY : STAGE_COPY)[s]} state={stage === 'done' || current > i ? 'done' : stage === 'failed' ? 'stopped' : 'active'} />
        ))}
      </View>
      <View className="mt-auto gap-3 pt-4">
        {stage === 'done' ? <ActionButton label="Open workout" onPress={onDone} /> : null}
        <ActionButton variant="tertiary" size="lg" label="Back to library" onPress={onLibrary} />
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
