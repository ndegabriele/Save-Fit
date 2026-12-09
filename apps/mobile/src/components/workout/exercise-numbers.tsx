import { Tabs } from 'heroui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Scissors } from '@/components/ui/icons';
import { Stepper } from '@/components/ui/stepper';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { ClipTrimmer } from '@/components/workout/clip-trimmer';
import { VideoClip } from '@/components/workout/video-clip';
import { WorkStepper } from '@/components/workout/work-stepper';
import { shortDuration } from '@/lib/format';
import { officialName, officialOf } from '@/lib/stream';
import type { Exercise } from '@/lib/types';

const CLIP_W = 120;
const CLIP_H = 212; // 9:16, the shape of a reel

/**
 * An exercise's numbers, the same block wherever they're edited (the review and Edit workout
 * cards, and the Exercise screen): Timed / Reps / Distance, the clip (with its trim button)
 * beside the work, sets and rest steppers, and "Pick clip" when the move has none yet.
 */
export function ExerciseNumbers({
  ex,
  video,
  slides = [],
  onChange,
}: {
  ex: Exercise;
  video: string | null;
  /** A carousel's videos: picking a clip starts by picking which slide it comes from. */
  slides?: { item: number; uri: string }[];
  onChange: (p: Partial<Exercise>) => void;
}) {
  const [trimming, setTrimming] = useState(false);
  // The slide being trimmed, when it isn't the one the clip already comes from.
  const [slide, setSlide] = useState<number | null>(null);
  const official = officialOf(video);
  const carousel = slides.length > 1;
  const trimUri = slide != null ? (slides.find((v) => v.item === slide)?.uri ?? video) : video;
  const pickSlide = (item: number) => {
    setSlide(item);
    setTrimming(true);
  };
  return (
    <View className="gap-3">
      <Tabs value={ex.mode} onValueChange={(v) => onChange({ mode: v as Exercise['mode'] })}>
        <Tabs.List className="w-full">
          <Tabs.Indicator />
          <Tabs.Trigger value="time" className="flex-1">
            <Tabs.Label>Timed</Tabs.Label>
          </Tabs.Trigger>
          <Tabs.Trigger value="reps" className="flex-1">
            <Tabs.Label>Reps</Tabs.Label>
          </Tabs.Trigger>
          <Tabs.Trigger value="distance" className="flex-1">
            <Tabs.Label>Distance</Tabs.Label>
          </Tabs.Trigger>
        </Tabs.List>
      </Tabs>
      <View className="flex-row gap-3">
        {video && ex.clip ? (
          <View>
            <VideoClip uri={video} clip={ex.clip} paused={trimming} width={CLIP_W} height={CLIP_H} className="rounded-[20px]" poster={ex.still} />
            <Tappable
              onPress={() => {
                setSlide(null);
                setTrimming(true);
              }}
              accessibilityLabel={`Trim the clip for ${ex.name}`}
              className="absolute bottom-2 right-2"
              hitSlop={4}
            >
              <View className="size-9 items-center justify-center rounded-full bg-black/55">
                <Icon icon={Scissors} size={16} color="#FFFFFF" />
              </View>
            </Tappable>
          </View>
        ) : null}
        <View className="min-w-0 flex-1 justify-between gap-2">
          <WorkStepper ex={ex} onChange={onChange} />
          <Stepper label="sets" value={ex.sets} min={1} max={20} onChange={(sets) => onChange({ sets })} />
          <Stepper label="rest" value={ex.restSec} step={5} min={0} max={600} format={shortDuration} onChange={(restSec) => onChange({ restSec })} />
        </View>
      </View>
      {!ex.clip ? (
        <View className="flex-row items-center gap-3">
          <AppText variant="caption" className="flex-1">
            {official ? `Clip not available. Pick one in ${officialName(official)}’s player.` : 'Clip not available.'}
          </AppText>
          {video && !carousel ? (
            <Tappable onPress={() => setTrimming(true)} accessibilityLabel={`Pick a clip for ${ex.name} from the video`}>
              <View className="h-9 flex-row items-center gap-2 rounded-full bg-surface-secondary px-3">
                <Icon icon={Scissors} size={16} color="foreground" />
                <AppText variant="label">Pick clip</AppText>
              </View>
            </Tappable>
          ) : null}
        </View>
      ) : null}
      {carousel ? (
        <View className="gap-2">
          <AppText variant="caption">{ex.clip ? 'Pick another slide' : 'Pick the slide that shows it'}</AppText>
          <View className="flex-row flex-wrap gap-2">
            {slides.map((v) => (
              <Tappable key={v.item} onPress={() => pickSlide(v.item)} accessibilityLabel={`Pick a clip for ${ex.name} from slide ${v.item + 1}`}>
                <View className={`h-9 flex-row items-center rounded-full px-4 ${ex.clip?.item === v.item ? 'bg-accent' : 'bg-surface-secondary'}`}>
                  <AppText variant="label" className={ex.clip?.item === v.item ? 'text-accent-foreground' : undefined}>{`Slide ${v.item + 1}`}</AppText>
                </View>
              </Tappable>
            ))}
          </View>
        </View>
      ) : null}
      {trimUri ? (
        <ClipTrimmer
          uri={trimUri}
          title={ex.name}
          clip={slide != null && slide !== ex.clip?.item ? null : ex.clip}
          visible={trimming}
          onClose={() => {
            setTrimming(false);
            setSlide(null);
          }}
          onSave={(clip) => {
            // A carousel's clip remembers its slide: the one picked, else the one it came from.
            const item = slide ?? ex.clip?.item;
            onChange({ clip: item != null && carousel ? { ...clip, item } : clip });
            setTrimming(false);
            setSlide(null);
          }}
        />
      ) : null}
    </View>
  );
}
