import { useLocalSearchParams, useRouter } from 'expo-router';
import { Input, Label, TextField, useToast } from 'heroui-native';
import { ArrowDown, ArrowUp, Check, Layers, Plus, Settings2, Trash2, X, Zap } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { RoundButton } from '@/components/ui/round-button';
import { Stepper } from '@/components/ui/stepper';
import { AppText } from '@/components/ui/text';
import { Choice } from '@/components/ui/choice';
import { OptionSheet } from '@/components/ui/option-sheet';
import { RowChevron, SettingsList, SettingsRow } from '@/components/ui/settings-list';
import { ExerciseCard } from '@/components/workout/exercise-card';
import { haptic } from '@/lib/feedback';
import { BLOCK_DETAIL, BLOCK_LABEL, CATEGORY_LABEL, DIFFICULTY_LABEL, FORMAT_DETAIL, FORMAT_LABEL, shortDuration } from '@/lib/format';
import { uid } from '@/lib/id';
import { DURATION, EASE_IN_OUT } from '@/lib/motion';
import { MAX_ROUNDS, normalizeExercise } from '@/lib/normalize';
import { useStore, useWorkout } from '@/lib/store';
import { useShareEdits } from '@/lib/share-edits';
import { useResolvedWorkout } from '@/lib/stream-video';
import type { Block, BlockFormat, BlockKind, Category, Creator, Difficulty, Workout } from '@/lib/types';
import { Column } from '@/components/ui/column';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

/** One-tap rests between exercises, beside the stepper. */
const REST_PRESETS = [0, 10, 15, 20, 30, 45] as const;

const reorder = LinearTransition.duration(DURATION.base).easing(EASE_IN_OUT);

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  if (item !== undefined) copy.splice(to, 0, item);
  return copy;
}

export default function EditWorkout() {
  // fresh: just merged, so it opens ready to name (title focused and selected).
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const isNew = fresh === '1';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Streamed parts play from the original post: the video found on this phone fills them in.
  const workout = useResolvedWorkout(useWorkout(id));
  const update = useStore((s) => s.update);
  const { toast } = useToast();
  // Edits apply as you go (so the exercise editor sees them); Cancel puts this snapshot back.
  const original = useRef(workout);
  const [open, setOpen] = useState<string | null>(null);
  // Which picker sheet is up: 'workout' (type & level) or a part's id (its kind & timing).
  const [picker, setPicker] = useState<string | null>(null);
  // The part waiting on "Delete this part?".
  const [deleting, setDeleting] = useState<string | null>(null);
  // With "Help improve imports" on, a fixed import is sent anonymously on the way out.
  useShareEdits(id);
  // Edits save as you go, so leaving (swipe back, Save) with the title cleared would keep a blank
  // name in the library: put the old one back.
  useEffect(
    () => () => {
      const w = useStore.getState().workouts.find((x) => x.id === id);
      if (w && !w.title.trim()) useStore.getState().update(w.id, (x) => ({ ...x, title: original.current?.title || 'Saved workout' }));
    },
    [id],
  );
  if (!workout) return <View className="flex-1 bg-background" />;

  // A ready workout needs something to play.
  const playable = workout.blocks.some((b) => b.exercises.length > 0);
  const cancel = () => {
    const before = original.current;
    if (before) update(workout.id, () => before);
    router.back();
  };
  const save = () => {
    toast.show({ variant: 'success', label: isNew ? 'Workout saved' : 'Changes saved' });
    router.back();
  };
  // One rest for every exercise in a part: the value shown is the first exercise's.
  const exerciseRest = (b: Block) => b.exercises[0]?.restSec ?? 0;

  const patch = (p: Partial<Workout>) => update(workout.id, (w) => ({ ...w, ...p, updatedAt: Date.now() }));
  const patchBlock = (blockId: string, fn: (b: Block) => Block) => patch({ blocks: workout.blocks.map((b) => (b.id === blockId ? fn(b) : b)) });

  const addExercise = (blockId: string) => {
    const ex = normalizeExercise({ name: 'New exercise', mode: 'time', durationSec: 40, restSec: 20 }, uid);
    patchBlock(blockId, (b) => ({ ...b, exercises: [...b.exercises, ex] }));
    router.push({ pathname: '/workout/[id]/exercise', params: { id: workout.id, blockId, exId: ex.id } });
  };

  const addBlock = () =>
    patch({
      blocks: [...workout.blocks, { id: uid(), title: BLOCK_LABEL.main, kind: 'main', rounds: 1, restBetweenRoundsSec: 0, exercises: [], source: null }],
    });

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top + 8 }}>
      <Column>
      <View className="flex-row items-center justify-between px-5 pb-4">
        <RoundButton icon={X} label="Cancel changes" tone="ghost" onPress={cancel} />
        <AppText variant="headline">{isNew ? 'Name your workout' : 'Edit workout'}</AppText>
        <View className="size-11" />
      </View>

      <ScrollView
        contentContainerClassName="gap-8 px-5 pt-2"
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
      >
        <View className="gap-5">
          <TextField>
            <Label>Title</Label>
            <Input value={workout.title} onChangeText={(title) => patch({ title })} autoFocus={isNew} selectTextOnFocus={isNew} />
          </TextField>
          <TextField>
            <Label>Coach</Label>
            <CoachInput workout={workout} onChange={(creators) => patch({ creators })} />
          </TextField>
          {/* Type and level used to be two rows of pills; they live in one sheet now (Nick, 2026-12-17). */}
          <SettingsList>
            <SettingsRow icon={Settings2} title="Type" value={CATEGORY_LABEL[workout.category]} right={<RowChevron />} onPress={() => setPicker('workout')} />
            <SettingsRow icon={Zap} title="Level" value={DIFFICULTY_LABEL[workout.difficulty]} right={<RowChevron />} onPress={() => setPicker('workout')} />
          </SettingsList>
        </View>

        {workout.blocks.map((block, bi) => (
          <Animated.View key={block.id} layout={reorder} className="gap-3">
            <View className="flex-row items-center gap-2">
              <View className="flex-1 pl-1">
                <AppText variant="caption">Part {bi + 1}</AppText>
                <AppText variant="title">{block.title}</AppText>
              </View>
              <RoundButton
                icon={ArrowUp}
                label="Move part up"
                tone="ghost"
                size={40}
                disabled={bi === 0}
                onPress={() => patch({ blocks: move(workout.blocks, bi, bi - 1) })}
              />
              <RoundButton
                icon={ArrowDown}
                label="Move part down"
                tone="ghost"
                size={40}
                disabled={bi === workout.blocks.length - 1}
                onPress={() => patch({ blocks: move(workout.blocks, bi, bi + 1) })}
              />
              <RoundButton
                icon={Trash2}
                label="Delete part"
                tone="ghost"
                size={40}
                onPress={() => setDeleting(block.id)}
              />
            </View>
            {/* Part kind and timed format (AMRAP, EMOM, For time, Tabata) in one sheet; the format shows on the part's pill and in the player. */}
            <SettingsList>
              <SettingsRow
                icon={Layers}
                title="Part type"
                value={`${BLOCK_LABEL[block.kind]} · ${block.format ? FORMAT_LABEL[block.format] : 'Rounds'}`}
                right={<RowChevron />}
                onPress={() => setPicker(block.id)}
              />
            </SettingsList>
            <OptionSheet<BlockKind, BlockFormat | 'none'>
              isOpen={picker === block.id}
              onClose={() => setPicker(null)}
              title={`Part ${bi + 1}`}
              groups={[
                {
                  title: 'Part',
                  value: block.kind,
                  options: (Object.keys(BLOCK_LABEL) as BlockKind[]).map((k) => ({ value: k, label: BLOCK_LABEL[k], detail: BLOCK_DETAIL[k] })),
                  onChange: (kind: BlockKind) => patchBlock(block.id, (b) => ({ ...b, kind, title: BLOCK_LABEL[kind] })),
                },
                {
                  title: 'Timing',
                  value: block.format ?? 'none',
                  options: [
                    { value: 'none' as const, label: 'Rounds', detail: FORMAT_DETAIL.none },
                    ...(Object.keys(FORMAT_LABEL) as BlockFormat[]).map((f) => ({ value: f, label: FORMAT_LABEL[f], detail: FORMAT_DETAIL[f] })),
                  ],
                  onChange: (f: BlockFormat | 'none') =>
                    patchBlock(block.id, (b) => ({
                      ...b,
                      format: f === 'none' ? null : f,
                      timeCapSec: f === 'none' || f === 'tabata' ? null : (b.timeCapSec ?? 20 * 60),
                      everySec: f === 'emom' ? (b.everySec ?? 60) : null,
                    })),
                },
              ]}
            />
            {block.format && block.format !== 'tabata' ? (
              <Stepper
                label={block.format === 'for_time' ? 'time cap' : 'total time'}
                value={block.timeCapSec ?? 0}
                step={60}
                min={0}
                max={120 * 60}
                format={(v) => (v ? shortDuration(v) : 'None')}
                onChange={(timeCapSec) => patchBlock(block.id, (b) => ({ ...b, timeCapSec: timeCapSec || null }))}
              />
            ) : null}
            {block.format === 'emom' ? (
              <Stepper
                label="new round every"
                value={block.everySec ?? 60}
                step={30}
                min={30}
                max={10 * 60}
                format={shortDuration}
                onChange={(everySec) => patchBlock(block.id, (b) => ({ ...b, everySec }))}
              />
            ) : null}
            <Stepper
              label={block.format === 'amrap' ? 'rounds (estimate)' : 'rounds'}
              value={block.rounds}
              min={1}
              max={MAX_ROUNDS}
              onChange={(rounds) => patchBlock(block.id, (b) => ({ ...b, rounds }))}
            />
            <Stepper
              label="round rest"
              value={block.restBetweenRoundsSec}
              step={15}
              min={0}
              max={600}
              format={shortDuration}
              onChange={(restBetweenRoundsSec) => patchBlock(block.id, (b) => ({ ...b, restBetweenRoundsSec }))}
            />
            {/* Quick rest between exercises: sets every exercise in this part at once. */}
            {block.exercises.length ? (
              <View className="gap-2">
                <Stepper
                  label="rest between exercises"
                  value={exerciseRest(block)}
                  step={5}
                  min={0}
                  max={300}
                  format={(v) => (v ? shortDuration(v) : 'None')}
                  onChange={(restSec) => patchBlock(block.id, (b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, restSec })) }))}
                />
                <Choice<number>
                  fill
                  value={block.exercises.every((e) => e.restSec === exerciseRest(block)) ? exerciseRest(block) : null}
                  options={REST_PRESETS}
                  format={(sec) => (sec ? `${sec}s` : 'None')}
                  onChange={(restSec) => patchBlock(block.id, (b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, restSec })) }))}
                />
              </View>
            ) : null}

            {block.exercises.map((ex, i) => (
              <Animated.View key={ex.id} layout={reorder}>
                <ExerciseCard
                  index={i}
                  ex={ex}
                  block={block}
                  workout={workout}
                  animateIn={false}
                  open={open === ex.id}
                  onToggle={() => {
                    haptic.select();
                    setOpen(open === ex.id ? null : ex.id);
                  }}
                  onChange={(p) => patchBlock(block.id, (b) => ({ ...b, exercises: b.exercises.map((e) => (e.id === ex.id ? { ...e, ...p } : e)) }))}
                  onMore={() => router.push({ pathname: '/workout/[id]/exercise', params: { id: workout.id, blockId: block.id, exId: ex.id } })}
                  actions={
                    <>
                      <RoundButton
                        icon={ArrowUp}
                        label="Move up"
                        tone="ghost"
                        size={48}
                        feedback="select"
                        disabled={i === 0}
                        onPress={() => patchBlock(block.id, (b) => ({ ...b, exercises: move(b.exercises, i, i - 1) }))}
                      />
                      <RoundButton
                        icon={ArrowDown}
                        label="Move down"
                        tone="ghost"
                        size={48}
                        feedback="select"
                        disabled={i === block.exercises.length - 1}
                        onPress={() => patchBlock(block.id, (b) => ({ ...b, exercises: move(b.exercises, i, i + 1) }))}
                      />
                    </>
                  }
                />
              </Animated.View>
            ))}
            <ActionButton variant="tertiary" size="lg" icon={Plus} label="Add exercise" onPress={() => addExercise(block.id)} />
          </Animated.View>
        ))}

        <ActionButton variant="tertiary" size="lg" icon={Plus} label="Add a part" onPress={addBlock} />
      </ScrollView>

      <OptionSheet<Category, Difficulty>
        isOpen={picker === 'workout'}
        onClose={() => setPicker(null)}
        title="Type & level"
        groups={[
          {
            title: 'Type',
            value: workout.category,
            options: (Object.keys(CATEGORY_LABEL) as Category[]).map((c) => ({ value: c, label: CATEGORY_LABEL[c] })),
            onChange: (category: Category) => patch({ category }),
          },
          {
            title: 'Level',
            value: workout.difficulty,
            options: (Object.keys(DIFFICULTY_LABEL) as Difficulty[]).map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] })),
            onChange: (difficulty: Difficulty) => patch({ difficulty }),
          },
        ]}
      />

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this part?"
        body={`Its ${(() => {
          const n = workout.blocks.find((b) => b.id === deleting)?.exercises.length ?? 0;
          return n === 1 ? 'exercise goes' : `${n} exercises go`;
        })()} too.`}
        confirmLabel="Delete part"
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const id = deleting;
          setDeleting(null);
          if (id) patch({ blocks: workout.blocks.filter((b) => b.id !== id) });
        }}
      />

      {/* Save, pinned like Start workout on the workout page. */}
      <BottomBar>
        <ActionButton icon={Check} label={isNew ? 'Save workout' : 'Save changes'} onPress={save} isDisabled={!workout.title.trim() || !playable} />
      </BottomBar>
      </Column>
    </View>
  );
}

/** Comma-separated coach names; keeps raw text while typing so spaces and commas work. */
function CoachInput({ workout, onChange }: { workout: Workout; onChange: (c: Creator[]) => void }) {
  const [text, setText] = useState(workout.creators.map((c) => c.name).join(', '));
  return (
    <Input
      value={text}
      placeholder="Coach or influencer name"
      onChangeText={(v) => {
        setText(v);
        const names = v
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean);
        onChange(names.map((name) => workout.creators.find((c) => c.name === name) ?? { name }));
      }}
    />
  );
}
