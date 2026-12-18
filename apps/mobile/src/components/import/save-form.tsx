import { useVideoPlayer, VideoView } from 'expo-video';
import { Input, TextArea, TextField } from 'heroui-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { ClipboardPaste, Images, Lightbulb, Video, X } from '@/components/ui/icons';
import { InfoButton } from '@/components/ui/info-button';
import { RoundButton } from '@/components/ui/round-button';
import { Section } from '@/components/ui/section';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import type { ImportStage, LocalVideo } from '@/lib/api';

// The import steps the server reports, in order ('done' and 'failed' end it).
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
  linkMessage = null,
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
  /** Why the link was refused, shown right under it (and read out by screen readers). */
  linkMessage?: string | null;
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
          {/* No coloured tile (Nick, 2026-12-17): plain text and one surface card, so the screen reads like Settings and looks the same on every theme. */}
          <View className="gap-4">
            <View className="gap-2 px-1">
              <AppText variant="display">Drop a reel,{'\n'}get a workout.</AppText>
              <AppText variant="body" className="text-muted">
                Instagram, TikTok, YouTube and Facebook links work.
              </AppText>
            </View>
            <View className="rounded-[22px] bg-surface p-3 shadow-surface" style={{ borderCurve: 'continuous' }}>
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
            {linkMessage ? (
              <AppText variant="label" className="px-1 text-danger" accessibilityLiveRegion="polite" accessibilityRole="alert">
                {linkMessage}
              </AppText>
            ) : null}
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

