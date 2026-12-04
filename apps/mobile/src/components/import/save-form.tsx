import { useVideoPlayer, VideoView } from 'expo-video';
import { cn, Input, TextArea, TextField } from 'heroui-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import Animated, { FadeInDown, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming, ZoomIn } from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { Check, ClipboardPaste, Info, Images, Lightbulb, Sparkles, Video, X } from '@/components/ui/icons';
import { InfoButton } from '@/components/ui/info-button';
import { RoundButton } from '@/components/ui/round-button';
import { Section } from '@/components/ui/section';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import type { ImportStage, LocalVideo } from '@/lib/api';
import { haptic } from '@/lib/feedback';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { useColor } from '@/lib/theme';

// The title already says when it's ready, so 'done' isn't a row of its own.
export const STAGES: ImportStage[] = ['fetching', 'reading', 'watching', 'structuring'];

/**
 * The Save a workout form: the link tile, your own video, notes and the tips button.
 * Shared by the screen and the intro, so both show exactly the same thing.
 */
export function SaveWorkoutForm({
  url,
  onUrl,
  onPaste,
  linkError = false,
  notes,
  onNotes,
  video,
  onRecord,
  onUpload,
  onRemoveVideo,
  onTips,
}: {
  url: string;
  onUrl: (v: string) => void;
  onPaste: () => void;
  linkError?: boolean;
  notes: string;
  onNotes: (v: string) => void;
  video: LocalVideo | null;
  onRecord: () => void;
  onUpload: () => void;
  onRemoveVideo: () => void;
  onTips: () => void;
}) {
  return (
    <>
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
                    onChangeText={onUrl}
                    placeholder="Paste link here"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    accessibilityLabel="Link"
                  />
                </View>
                <RoundButton icon={ClipboardPaste} label="Paste from clipboard" tone="accent" size={48} feedback="none" onPress={onPaste} />
              </View>
            </TextField>
          </View>

          <Section title="Your own video" heading="title">
            {video ? (
              <PickedVideo video={video} onRemove={onRemoveVideo} />
            ) : (
              <View className="flex-row gap-3">
                <SourceTile icon={Video} label="Record" onPress={onRecord} />
                <SourceTile icon={Images} label="Upload" onPress={onUpload} />
              </View>
            )}
          </Section>

          <Section title="Notes" heading="title">
            <TextField>
              <TextArea
                value={notes}
                onChangeText={onNotes}
                placeholder="Equipment, exercises, reps, sets, timings, rest… The more you add, the better."
                numberOfLines={4}
                accessibilityLabel="Notes"
              />
            </TextField>
          </Section>

          <InfoButton icon={Lightbulb} tone="violet" label="Tips for a better workout" onPress={onTips} />
    </>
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

/** While an import works: a short note that it's safe to leave. */
export function WorkingNote() {
  return (
    <View className="flex-row items-center gap-3 rounded-[22px] bg-surface px-4 py-4 shadow-surface">
      <Icon icon={Info} size={20} color="muted" />
      <AppText variant="body" className="min-w-0 flex-1 text-muted">
        You can close this. It’ll be in your library in about a minute.
      </AppText>
    </View>
  );
}

const TILE_RISE = 16;

/** One import step: rises in softly when it starts, pops slightly when it's done. */
export function StepTile({ index, label, state, quiet = false }: { index: number; label: string; state: 'active' | 'done' | 'stopped'; /** No haptic (the intro plays it, nobody pressed anything). */ quiet?: boolean }) {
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
    if (!quiet) haptic.tap();
    if (reduceMotion) return;
    const delay = arrivedDone.current ? DURATION.slow - 80 + index * 60 : 0;
    scale.value = withDelay(
      delay,
      withSequence(withTiming(1.03, { duration: DURATION.press, easing: EASE_OUT }), withSpring(1, { duration: 380, dampingRatio: 0.6 })),
    );
  }, [done, index, reduceMotion, scale, quiet]);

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

