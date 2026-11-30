import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from 'heroui-native';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { Info, Minus, Play, Plus, Trash2, X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { ExerciseCard } from '@/components/workout/exercise-card';
import { AppText } from '@/components/ui/text';
import { BLOCK_LABEL, creatorLine, plural } from '@/lib/format';
import { haptic } from '@/lib/feedback';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { useStore, useWorkout } from '@/lib/store';
import type { Block, Exercise } from '@/lib/types';

/**
 * Shown right after an import finishes: every exercise with its numbers, its clip and a clear
 * "Each side" switch, so the user can fix what the AI got wrong before the workout is saved.
 * Imported workouts open here until the user picks "Save" or "Start workout".
 */
export default function ReviewWorkout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const workout = useWorkout(id);
  const update = useStore((s) => s.update);
  const remove = useStore((s) => s.remove);
  const [open, setOpen] = useState<string | null>(workout?.blocks[0]?.exercises[0]?.id ?? null);
  const [discarding, setDiscarding] = useState(false);

  if (!workout) return <View className="flex-1 bg-background" />;

  const patchExercise = (blockId: string, exId: string, p: Partial<Exercise>) =>
    update(workout.id, (w) => ({
      ...w,
      updatedAt: Date.now(),
      blocks: w.blocks.map((b) => (b.id !== blockId ? b : { ...b, exercises: b.exercises.map((e) => (e.id === exId ? { ...e, ...p } : e)) })),
    }));
  const patchBlock = (blockId: string, p: Partial<Block>) =>
    update(workout.id, (w) => ({ ...w, updatedAt: Date.now(), blocks: w.blocks.map((b) => (b.id === blockId ? { ...b, ...p } : b)) }));

  const finish = (then: 'library' | 'play') => {
    update(workout.id, (w) => ({ ...w, needsReview: false }));
    haptic.success();
    router.dismissAll();
    if (then === 'play') router.push({ pathname: '/workout/[id]/preview', params: { id: workout.id } });
  };

  const discard = () => {
    if (!discarding) {
      setDiscarding(true);
      haptic.select();
      return;
    }
    router.dismissAll();
    remove(workout.id);
  };

  const creator = workout.creators.length ? creatorLine(workout.creators) : null;
  let index = 0;

  return (
    <View className="flex-1 bg-background pt-8">
      <View className="flex-row items-start justify-between gap-3 px-5 pb-3">
        <View className="min-w-0 flex-1 gap-1">
          <AppText variant="overline">Check before saving</AppText>
          <AppText variant="title" numberOfLines={2}>
            {workout.title}
          </AppText>
          <AppText variant="caption" numberOfLines={1}>
            {[creator, plural(exerciseCount(workout), 'exercise'), `about ${workoutMinutes(workout)} min`].filter(Boolean).join(' · ')}
          </AppText>
        </View>
        <RoundButton icon={X} label="Close, review later" tone="ghost" size={40} onPress={() => router.back()} />
      </View>

      <ScrollView contentContainerClassName="gap-5 px-5 pt-1" contentContainerStyle={{ paddingBottom: insets.bottom + 200 }} showsVerticalScrollIndicator={false}>
        <View className="flex-row gap-3 rounded-[22px] bg-surface-secondary p-4">
          <Icon icon={Info} size={20} />
          <AppText variant="label" className="flex-1 text-foreground/80">
            Tap an exercise to watch its clip and change the numbers. Turn on Each side only for moves done fully on one side, then the other.
          </AppText>
        </View>

        {workout.blocks.map((block) => (
          <View key={block.id} className="gap-3">
            <View className="flex-row items-center justify-between gap-3">
              <AppText variant="headline">{block.title || BLOCK_LABEL[block.kind]}</AppText>
              <RoundsControl block={block} onChange={(rounds) => patchBlock(block.id, { rounds })} />
            </View>
            {block.exercises.map((ex) => {
              const i = index++;
              return (
                <ExerciseCard
                  key={ex.id}
                  index={i}
                  ex={ex}
                  block={block}
                  workout={workout}
                  open={open === ex.id}
                  onToggle={() => {
                    haptic.select();
                    setOpen(open === ex.id ? null : ex.id);
                  }}
                  onChange={(p) => patchExercise(block.id, ex.id, p)}
                  onMore={() => router.push({ pathname: '/workout/[id]/exercise', params: { id: workout.id, blockId: block.id, exId: ex.id } })}
                />
              );
            })}
          </View>
        ))}

        <Button variant="danger-soft" onPress={discard} className="mt-2">
          <Icon icon={Trash2} size={20} color="danger" />
          <Button.Label>{discarding ? 'Tap again to discard' : 'Discard this workout'}</Button.Label>
        </Button>
      </ScrollView>

      <View className="absolute inset-x-0 bottom-0 gap-3 bg-background px-5 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
        <Button size="lg" className="h-16" onPress={() => finish('play')}>
          <Icon icon={Play} size={20} color="accent-foreground" />
          <Button.Label className="text-[16px] leading-[24px]">Save and start workout</Button.Label>
        </Button>
        <Button size="lg" variant="tertiary" className="h-14" onPress={() => finish('library')}>
          <Button.Label className="text-foreground">Save to library</Button.Label>
        </Button>
      </View>
    </View>
  );
}

function RoundsControl({ block, onChange }: { block: Block; onChange: (n: number) => void }) {
  return (
    <View className="flex-row items-center gap-1 rounded-full bg-surface-secondary p-1">
      <RoundButton icon={Minus} label="Fewer rounds" tone="surface" size={32} feedback="select" disabled={block.rounds <= 1} onPress={() => onChange(Math.max(1, block.rounds - 1))} />
      <AppText variant="label" className="min-w-[76px] text-center" style={{ fontVariant: ['tabular-nums'] }}>
        {plural(block.rounds, 'round')}
      </AppText>
      <RoundButton icon={Plus} label="More rounds" tone="surface" size={32} feedback="select" disabled={block.rounds >= 20} onPress={() => onChange(Math.min(20, block.rounds + 1))} />
    </View>
  );
}
