import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import { useRouter } from 'expo-router';
import { cn } from 'heroui-native';
import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ui/action-button';
import { CameraRotate, Pause, Play, X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { haptic } from '@/lib/feedback';
import { usePickedVideo } from '@/lib/picked-video';

/** Long enough for a full workout filmed move by move; short enough to upload. */
const MAX_SEC = 10 * 60;

type State = 'idle' | 'recording' | 'paused';

/**
 * Films a workout in the app: record, pause between moves, resume, stop. The video goes back to
 * the Save a workout screen, which sends it through the normal import (what the user says is
 * transcribed on our server with our own Whisper model).
 */
export default function RecordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const setVideo = usePickedVideo((s) => s.setVideo);
  const [camPerm, askCam] = useCameraPermissions();
  const [micPerm, askMic] = useMicrophonePermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [facing, setFacing] = useState<CameraType>('back');
  const [state, setState] = useState<State>('idle');
  const [secs, setSecs] = useState(0);
  // Pause needs iOS 18+ (or Android); older iPhones just record and stop.
  const [canPause, setCanPause] = useState(false);

  useEffect(() => {
    if (state !== 'recording') return;
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [state]);

  const granted = camPerm?.granted && micPerm?.granted;

  const start = async () => {
    if (!camera.current || state !== 'idle') return;
    haptic.firm();
    setSecs(0);
    setState('recording');
    try {
      const result = await camera.current.recordAsync({ maxDuration: MAX_SEC });
      setState('idle');
      if (result?.uri) {
        setVideo({ uri: result.uri, duration: null });
        router.back();
      }
    } catch {
      setState('idle');
    }
  };

  const stop = () => {
    haptic.success();
    camera.current?.stopRecording();
  };

  const togglePause = async () => {
    if (!camera.current) return;
    haptic.tap();
    await camera.current.toggleRecordingAsync();
    setState((s) => (s === 'paused' ? 'recording' : 'paused'));
  };

  if (!camPerm || !micPerm) return <View className="flex-1 bg-black" />;

  if (!granted) {
    const blocked = (camPerm && !camPerm.granted && !camPerm.canAskAgain) || (micPerm && !micPerm.granted && !micPerm.canAskAgain);
    return (
      <View className="flex-1 justify-between bg-background px-5" style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}>
        <RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />
        <View className="gap-3">
          <AppText variant="display">Film your workout</AppText>
          <AppText variant="body" className="text-muted">
            Save Fit needs the camera to film you and the microphone to hear what you say about each move.
          </AppText>
        </View>
        <ActionButton
          label={blocked ? 'Open Settings' : 'Allow camera and microphone'}
          onPress={async () => {
            if (blocked) return void Linking.openSettings();
            if (!camPerm.granted) await askCam();
            if (!micPerm.granted) await askMic();
          }}
        />
      </View>
    );
  }

  const busy = state !== 'idle';

  return (
    <View className="flex-1 bg-black">
      <CameraView
        ref={camera}
        style={{ flex: 1 }}
        facing={facing}
        mode="video"
        videoQuality="720p"
        onCameraReady={() => {
          setReady(true);
          setCanPause(camera.current?.getSupportedFeatures().toggleRecordingAsyncAvailable ?? false);
        }}
      />

      {/* Top: close, the running time, flip camera. */}
      <View className="absolute inset-x-0 top-0 flex-row items-center justify-between px-4" style={{ paddingTop: insets.top + 8 }}>
        <RoundButton icon={X} label="Close" tone="glass" size={44} disabled={busy} onPress={() => router.back()} />
        {busy ? (
          <View className="h-10 flex-row items-center gap-2 rounded-full bg-black/35 px-4">
            <View className={cn('size-2 rounded-full', state === 'paused' ? 'bg-white' : 'bg-danger')} />
            <AppText variant="headline" className="text-white" style={{ fontVariant: ['tabular-nums'] }}>
              {state === 'paused' ? 'Paused' : clock(secs)}
            </AppText>
          </View>
        ) : null}
        <RoundButton icon={CameraRotate} label="Flip camera" tone="glass" size={44} disabled={busy} onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))} />
      </View>

      {/* Before recording: the two things that make a video import well. */}
      {!busy ? (
        <View className="absolute inset-x-4 gap-1 rounded-3xl bg-black/35 px-4 py-3" style={{ top: insets.top + 64 }}>
          <AppText variant="label" className="text-white">
            Say the equipment you need out loud.
          </AppText>
          <AppText variant="label" className="text-white">
            Film one exercise at a time, whole body in frame. Pause between moves.
          </AppText>
        </View>
      ) : null}

      {/* Bottom: pause / resume, record / stop. */}
      <View className="absolute inset-x-0 bottom-0 flex-row items-center justify-center" style={{ paddingBottom: insets.bottom + 24 }}>
        <View className="w-24 items-center">
          {busy && canPause ? (
            <RoundButton icon={state === 'paused' ? Play : Pause} label={state === 'paused' ? 'Resume' : 'Pause'} tone="glass" size={56} onPress={togglePause} />
          ) : null}
        </View>
        <Tappable onPress={busy ? stop : start} disabled={!ready} feedback="none" accessibilityLabel={busy ? 'Stop recording' : 'Start recording'}>
          <View className="size-20 items-center justify-center rounded-full border-4 border-white">
            <View className={cn('bg-danger', busy ? 'size-8 rounded-lg' : 'size-16 rounded-full')} />
          </View>
        </Tappable>
        <View className="w-24" />
      </View>
    </View>
  );
}

function clock(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
