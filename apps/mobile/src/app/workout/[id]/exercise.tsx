import { useLocalSearchParams, useRouter } from 'expo-router';
import { Input, Label, TextArea, TextField, Description } from 'heroui-native';
import { Check, Trash2 } from '@/components/ui/icons';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ui/action-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ModalHeader } from '@/components/ui/modal-header';
import { RoundButton } from '@/components/ui/round-button';
import { SideToggle } from '@/components/workout/side-toggle';
import { ExerciseNumbers } from '@/components/workout/exercise-numbers';
import { EquipmentPicker } from '@/components/workout/equipment-picker';
import { workoutEquipment } from '@/lib/equipment';
import { useStore, useWorkout } from '@/lib/store';
import type { Exercise } from '@/lib/types';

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
  const [confirmRemove, setConfirmRemove] = useState(false);
  const block = workout?.blocks.find((b) => b.id === blockId);
  const ex = block?.exercises.find((e) => e.id === exId);
  if (!workout || !block || !ex) return <View className="flex-1 bg-background" />;
  const video = (block.source ?? workout.source)?.videoUrl ?? null;

  const patch = (p: Partial<Exercise>) =>
    update(workout.id, (w) => {
      const blocks = w.blocks.map((b) => (b.id !== blockId ? b : { ...b, exercises: b.exercises.map((e) => (e.id === exId ? { ...e, ...p } : e)) }));
      // The workout's "You'll need" follows its moves.
      return { ...w, updatedAt: Date.now(), blocks, ...(p.equipment ? { equipment: workoutEquipment(blocks) } : null) };
    });

  const remove = () => {
    router.back();
    update(workout.id, (w) => ({
      ...w,
      blocks: w.blocks.map((b) => (b.id !== blockId ? b : { ...b, exercises: b.exercises.filter((e) => e.id !== exId) })),
    }));
  };

  return (
    <View className="flex-1 bg-background pt-8">
      <ModalHeader title="Exercise" action={<RoundButton icon={Check} label="Done" tone="accent" size={40} onPress={() => router.back()} />} />
      <ScrollView contentContainerClassName="gap-5 px-5 pt-2" contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive">
        <TextField>
          <Label>Name</Label>
          <Input value={ex.name} onChangeText={(name) => patch({ name })} onBlur={() => !ex.name.trim() && patch({ name: 'Exercise' })} />
        </TextField>

        {/* Same numbers block as the review and Edit workout cards. */}
        <View className="gap-3 rounded-[24px] bg-surface p-4 shadow-surface">
          <SideToggle value={ex.perSide} onChange={(perSide) => patch({ perSide })} />
          <ExerciseNumbers ex={ex} video={video} onChange={patch} />
        </View>

        <EquipmentPicker value={ex.equipment} onChange={(equipment) => patch({ equipment })} />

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

        <ActionButton variant="danger-soft" size="lg" icon={Trash2} label="Remove exercise" onPress={() => setConfirmRemove(true)} />
      </ScrollView>

      <ConfirmDialog
        open={confirmRemove}
        title="Remove this exercise?"
        body={`${ex.name} comes out of this workout.`}
        confirmLabel="Remove exercise"
        onConfirm={() => {
          setConfirmRemove(false);
          remove();
        }}
        onCancel={() => setConfirmRemove(false)}
      />
    </View>
  );
}

