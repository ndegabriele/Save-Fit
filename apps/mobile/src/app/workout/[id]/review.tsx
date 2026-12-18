import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { Info, Play, Trash2, X } from '@/components/ui/icons';
import { BulletList } from '@/components/ui/info-button';
import { Section } from '@/components/ui/section';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ModalHeader } from '@/components/ui/modal-header';
import { Stepper } from '@/components/ui/stepper';
import { RoundButton } from '@/components/ui/round-button';
import { ExerciseCard } from '@/components/workout/exercise-card';
import { AppText } from '@/components/ui/text';
import { BLOCK_LABEL, creatorLine, plural, roundsLabel } from '@/lib/format';
import { haptic } from '@/lib/feedback';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { useStore, useWorkout } from '@/lib/store';
import { useShareEdits } from '@/lib/share-edits';
import { useResolvedWorkout } from '@/lib/stream-video';
import type { Block, Exercise } from '@/lib/types';
import { MAX_ROUNDS } from '@/lib/normalize';
import { Column } from '@/components/ui/column';

/**
 * Shown right after an import finishes: every exercise with its numbers, its clip and a clear
 * "Each side" switch, so the user can fix what the AI got wrong before the workout is saved.
 * Imported workouts open here until the user picks "Save" or "Start workout".
 */
export default function ReviewWorkout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Streamed parts play from the original post: the video found on this phone fills them in.
  const workout = useResolvedWorkout(useWorkout(id));
  const update = useStore((s) => s.update);
  const remove = useStore((s) => s.remove);
  const [open, setOpen] = useState<string | null>(workout?.blocks[0]?.exercises[0]?.id ?? null);
  const [discarding, setDiscarding] = useState(false);
  // With "Help improve imports" on, the user's fixes are sent anonymously on the way out.
  useShareEdits(id);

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
    // To the library, also when the import started in Settings (the streaming test).
    router.navigate('/');
    if (then === 'play') router.push({ pathname: '/workout/[id]/play', params: { id: workout.id } });
  };

  const discard = () => {
    setDiscarding(false);
    router.dismissAll();
    router.navigate('/');
    remove(workout.id);
  };

  const creator = workout.creators.length ? creatorLine(workout.creators) : null;
  let index = 0;

  return (
    <View className="flex-1 bg-background pt-8">
      <Column>
      <ModalHeader
        overline="Preview"
        title={workout.title}
        caption={[creator, plural(exerciseCount(workout), 'exercise'), `about ${workoutMinutes(workout)} min`].filter(Boolean).join(' · ')}
        action={<RoundButton icon={X} label="Close, review later" tone="ghost" size={40} onPress={() => router.back()} />}
      />

      <ScrollView contentContainerClassName="gap-5 px-5 pt-1" contentContainerStyle={{ paddingBottom: insets.bottom + 200 }} showsVerticalScrollIndicator={false}>
        <View className="flex-row gap-3 rounded-[22px] bg-surface-secondary p-4">
          <Icon icon={Info} size={20} />
          <AppText variant="label" className="flex-1 text-foreground/80">
            Tap an exercise to watch its clip and change the numbers. Turn on Each side only for moves done fully on one side, then the other.
          </AppText>
        </View>

        {/* What the AI had to guess, before anyone starts the timer on it (the workout page shows the same list). */}
        {workout.assumptions.length ? (
          <Section title="Worth a quick check">
            <BulletList items={workout.assumptions} tone="warning" />
          </Section>
        ) : null}

        {workout.blocks.map((block) => (
          <View key={block.id} className="gap-3">
            <View className="flex-row items-center justify-between gap-3">
              <View className="min-w-0 flex-1">
                <AppText variant="headline">{block.title || BLOCK_LABEL[block.kind]}</AppText>
                {/* A timed part says how it runs (AMRAP 20 min, EMOM 12 min…): the player follows it. */}
                {block.format ? <AppText variant="caption">{roundsLabel(block)}</AppText> : null}
              </View>
              <Stepper compact label="rounds" value={block.rounds} min={1} max={MAX_ROUNDS} format={(n) => plural(n, 'round')} onChange={(rounds) => patchBlock(block.id, { rounds })} />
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

        <ActionButton variant="danger-soft" size="lg" icon={Trash2} label="Discard this workout" onPress={() => setDiscarding(true)} className="mt-2" />
      </ScrollView>

      <BottomBar>
        <ActionButton icon={Play} label="Save and start workout" onPress={() => finish('play')} />
        <ActionButton variant="tertiary" size="lg" label="Save to library" onPress={() => finish('library')} />
      </BottomBar>

      <ConfirmDialog
        open={discarding}
        title="Discard this workout?"
        body="It comes out of your library. You can import the link again later."
        confirmLabel="Discard"
        cancelLabel="Keep it"
        onConfirm={discard}
        onCancel={() => setDiscarding(false)}
      />
      </Column>
    </View>
  );
}
