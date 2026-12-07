import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, Link2, Video, X } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { ModalHeader } from '@/components/ui/modal-header';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { BulletList } from '@/components/ui/info-button';
import { Sheet } from '@/components/ui/sheet';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { SaveWorkoutForm, STAGES, StepTile, WorkingNote } from '@/components/import/save-form';
import { allowanceText, canImport, setAccount, useAccount, type Account } from '@/lib/account';
import { ApiError, hasServer, OWN_VIDEO_STAGE_COPY, STAGE_COPY, STREAM_STAGE_COPY, type ImportStage } from '@/lib/api';
import { haptic } from '@/lib/feedback';
import { beginImport } from '@/lib/import-runner';
import { beginStreamLinkImport, streamsOnPhone } from '@/lib/stream-import';
import { usePickedVideo } from '@/lib/picked-video';
import { useWorkout } from '@/lib/store';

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
      // A post from Instagram, TikTok, YouTube or Facebook is read on this phone and streamed, never downloaded.
      const id = video ? await beginImport({ video, text }) : link && streamsOnPhone(link) ? await beginStreamLinkImport({ url: link, text }) : await beginImport({ url: link, text });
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
          <SaveWorkoutForm
            url={url}
            onUrl={setUrl}
            onPaste={paste}
            linkError={linkError}
            notes={notes}
            onNotes={setNotes}
            video={video}
            onRecord={() => router.push('/record')}
            onUpload={pickVideo}
            onRemoveVideo={() => setVideo(null)}
            onTips={() => setTipsOpen(true)}
          />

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
        <WorkingNote />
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

function extractUrl(text?: string | null): string | null {
  if (!text) return null;
  return text.match(/https?:\/\/\S+/)?.[0] ?? null;
}
