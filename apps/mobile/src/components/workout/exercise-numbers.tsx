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
export function ExerciseNumbers({ ex, video, onChange }: { ex: Exercise; video: string | null; onChange: (p: Partial<Exercise>) => void }) {
  const [trimming, setTrimming] = useState(false);
  const official = officialOf(video);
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
            <VideoClip uri={video} clip={ex.clip} paused={trimming} width={CLIP_W} height={CLIP_H} className="rounded-[20px]" />
            <Tappable onPress={() => setTrimming(true)} accessibilityLabel={`Trim the clip for ${ex.name}`} className="absolute bottom-2 right-2" hitSlop={4}>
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
            {official ? `No clip yet: ${officialName(official)} doesn’t let the app see its video, so pick this move’s clip.` : 'No clip for this one: the video didn’t show it on its own.'}
          </AppText>
          {video ? (
            <Tappable onPress={() => setTrimming(true)} accessibilityLabel={`Pick a clip for ${ex.name} from the video`}>
              <View className="h-9 flex-row items-center gap-2 rounded-full bg-surface-secondary px-3">
                <Icon icon={Scissors} size={16} color="foreground" />
                <AppText variant="label">Pick clip</AppText>
              </View>
            </Tappable>
          ) : null}
        </View>
      ) : null}
      {video ? (
        <ClipTrimmer
          uri={video}
          clip={ex.clip}
          visible={trimming}
          onClose={() => setTrimming(false)}
          onSave={(clip) => {
            onChange({ clip });
            setTrimming(false);
          }}
        />
      ) : null}
    </View>
  );
}
