import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Input, Label, Tabs, TextArea, TextField, Description } from 'heroui-native';
import { Check, Trash2 } from '@/components/ui/icons';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { RoundButton } from '@/components/ui/round-button';
import { Stepper } from '@/components/ui/stepper';
import { AppText } from '@/components/ui/text';
import { SideToggle } from '@/components/workout/side-toggle';
import { VideoClip } from '@/components/workout/video-clip';
import { WorkStepper } from '@/components/workout/work-stepper';
import { shortDuration } from '@/lib/format';
import { useStore, useWorkout } from '@/lib/store';
import type { Exercise } from '@/lib/types';

const CLIP_W = 120;
const CLIP_H = 212; // 9:16, the shape of a reel, as on the review screen

const lines = (v: string) => v.split('\n').map((s) => s.trim()).filter(Boolean);

/** Multi-line list editor: keeps the raw text while typing, stores clean lines. */
function LinesField({ value, onChange, rows }: { value: string[]; onChange: (v: string[]) => void; rows: number }) {
  const [text, setText] = useState(value.join('\n'));
  return (
    <TextArea
      value={text}
      numberOfLines={rows}
      onChangeText={(v) => {
        setText(v);
        onChange(lines(v));
      }}
    />
  );
}

export default function EditExercise() {
  const { id, blockId, exId } = useLocalSearchParams<{ id: string; blockId: string; exId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const workout = useWorkout(id);
  const update = useStore((s) => s.update);
  const block = workout?.blocks.find((b) => b.id === blockId);
  const ex = block?.exercises.find((e) => e.id === exId);
  if (!workout || !block || !ex) return <View className="flex-1 bg-background" />;
  const video = (block.source ?? workout.source)?.videoUrl ?? null;

  const patch = (p: Partial<Exercise>) =>
    update(workout.id, (w) => ({
      ...w,
      updatedAt: Date.now(),
      blocks: w.blocks.map((b) => (b.id !== blockId ? b : { ...b, exercises: b.exercises.map((e) => (e.id === exId ? { ...e, ...p } : e)) })),
    }));

  const remove = () => {
    router.back();
    update(workout.id, (w) => ({
      ...w,
      blocks: w.blocks.map((b) => (b.id !== blockId ? b : { ...b, exercises: b.exercises.filter((e) => e.id !== exId) })),
    }));
  };

  return (
    <View className="flex-1 bg-background pt-8">
      <View className="flex-row items-center justify-between px-5 pb-2">
        <AppText variant="title">Exercise</AppText>
        <RoundButton icon={Check} label="Done" tone="accent" size={40} onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerClassName="gap-5 px-5 pt-2" contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive">
        <TextField>
          <Label>Name</Label>
          <Input value={ex.name} onChangeText={(name) => patch({ name })} />
        </TextField>

        {/* Same card as the review screen: each side, type, then the clip beside its numbers. */}
        <View className="gap-3 rounded-[24px] bg-surface p-4 shadow-surface">
          <SideToggle value={ex.perSide} onChange={(perSide) => patch({ perSide })} />
          <Tabs value={ex.mode} onValueChange={(v) => patch({ mode: v as Exercise['mode'] })}>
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
            {video && ex.clip ? <VideoClip uri={video} clip={ex.clip} paused={false} width={CLIP_W} height={CLIP_H} className="rounded-[20px]" /> : null}
            <View className="min-w-0 flex-1 justify-between gap-2">
              <WorkStepper ex={ex} onChange={patch} />
              <Stepper label="sets" value={ex.sets} min={1} max={20} onChange={(sets) => patch({ sets })} />
              <Stepper label="rest" value={ex.restSec} step={5} min={0} max={600} format={shortDuration} onChange={(restSec) => patch({ restSec })} />
            </View>
          </View>
        </View>

        <TextField>
          <Label>Weight / load</Label>
          <Input value={ex.load ?? ''} onChangeText={(load) => patch({ load })} placeholder="e.g. 2 × 8 kg dumbbells" />
        </TextField>
        <TextField>
          <Label>Steps</Label>
          <LinesField value={ex.steps} onChange={(steps) => patch({ steps })} rows={6} />
          <Description>One step per line.</Description>
        </TextField>
        <TextField>
          <Label>Form cues</Label>
          <LinesField value={ex.cues} onChange={(cues) => patch({ cues })} rows={3} />
          <Description>Short reminders shown during the workout. One per line.</Description>
        </TextField>
        <TextField>
          <Label>Notes</Label>
          <TextArea value={ex.notes ?? ''} onChangeText={(notes) => patch({ notes })} numberOfLines={3} />
        </TextField>

        <Button variant="danger-soft" onPress={remove}>
          <Icon icon={Trash2} size={20} color="danger" />
          <Button.Label>Remove exercise</Button.Label>
        </Button>
      </ScrollView>
    </View>
  );
}

