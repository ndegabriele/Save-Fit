import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, cn, Switch, Tabs } from 'heroui-native';
import { useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { ArrowLeftRight, ChevronRight, Info, Minus, Play, Plus, Trash2, X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Stepper } from '@/components/ui/stepper';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { VideoClip } from '@/components/workout/video-clip';
import { WorkStepper } from '@/components/workout/work-stepper';
import { BLOCK_LABEL, creatorLine, plural, shortDuration, workLabel } from '@/lib/format';
import { haptic } from '@/lib/feedback';
import { DURATION, EASE_OUT, enterItem } from '@/lib/motion';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { useStore, useWorkout } from '@/lib/store';
import type { Block, Exercise, Workout } from '@/lib/types';

const CLIP_W = 120;
const CLIP_H = 212; // 9:16, the shape of a reel
const expand = FadeIn.duration(DURATION.base).easing(EASE_OUT).reduceMotion(ReduceMotion.System);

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
    if (then === 'play') router.push({ pathname: '/workout/[id]/play', params: { id: workout.id } });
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

function ExerciseCard({
  index,
  ex,
  block,
  workout,
  open,
  onToggle,
  onChange,
  onMore,
}: {
  index: number;
  ex: Exercise;
  block: Block;
  workout: Workout;
  open: boolean;
  onToggle: () => void;
  onChange: (p: Partial<Exercise>) => void;
  onMore: () => void;
}) {
  const video = (block.source ?? workout.source)?.videoUrl ?? null;
  const meta = [ex.sets > 1 ? `${ex.sets} × ${workLabel(ex)}` : workLabel(ex), ex.restSec ? `${shortDuration(ex.restSec)} rest` : null].filter(Boolean).join(' · ');

  return (
    // Reanimated's web entering animation lifts the card out of the layout, so the web preview skips it.
    <Animated.View entering={Platform.OS === 'web' ? undefined : enterItem(index)}>
      <View className="overflow-hidden rounded-[24px] bg-surface shadow-surface">
      <Tappable onPress={onToggle} accessibilityLabel={`${ex.name}, ${open ? 'collapse' : 'expand'}`} accessibilityState={{ expanded: open }} scale={0.99}>
        <View className="flex-row items-center gap-3 px-4 pb-3 pt-4">
          <View className="size-8 items-center justify-center rounded-full bg-default">
            <AppText variant="label">{index + 1}</AppText>
          </View>
          <View className="min-w-0 flex-1">
            <AppText variant="headline" numberOfLines={2}>
              {ex.name}
            </AppText>
            <AppText variant="caption" className="text-[14px] leading-[20px]">
              {meta}
            </AppText>
          </View>
          <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
            <Icon icon={ChevronRight} size={20} color="muted" />
          </View>
        </View>
      </Tappable>

      {/* Always visible: the AI most often gets this one wrong. */}
      <Tappable onPress={() => onChange({ perSide: !ex.perSide })} feedback="select" accessibilityLabel="Each side" accessibilityState={{ checked: ex.perSide }} scale={0.99}>
        <View className={cn('mx-4 mb-4 flex-row items-center gap-3 rounded-2xl px-3 py-3', ex.perSide ? 'bg-accent/15' : 'bg-surface-secondary')}>
          <Icon icon={ArrowLeftRight} size={20} />
          <View className="flex-1">
            <AppText variant="label">Each side</AppText>
            <AppText variant="caption">{ex.perSide ? 'Left, then right: done twice per set' : 'Off: both sides together, or alternating'}</AppText>
          </View>
          <Switch isSelected={ex.perSide} onSelectedChange={(perSide) => onChange({ perSide })} />
        </View>
      </Tappable>

      {open ? (
        <Animated.View entering={expand} className="gap-3 px-4 pb-4">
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
            {video && ex.clip ? <VideoClip uri={video} clip={ex.clip} paused={false} width={CLIP_W} height={CLIP_H} className="rounded-[20px]" /> : null}
            <View className="min-w-0 flex-1 justify-between gap-2">
              <WorkStepper ex={ex} onChange={onChange} />
              <Stepper label="sets" value={ex.sets} min={1} max={20} onChange={(sets) => onChange({ sets })} />
              <Stepper label="rest" value={ex.restSec} step={5} min={0} max={600} format={shortDuration} onChange={(restSec) => onChange({ restSec })} />
            </View>
          </View>
          {!ex.clip ? (
            <AppText variant="caption">No clip for this one: the video didn’t show it on its own.</AppText>
          ) : null}
          <Tappable onPress={onMore} accessibilityLabel="More settings: name, weight, steps">
            <View className="flex-row items-center justify-between rounded-2xl bg-surface-secondary px-4 py-3">
              <AppText variant="label">Name, weight and how-to</AppText>
              <Icon icon={ChevronRight} size={20} color="muted" />
            </View>
          </Tappable>
        </Animated.View>
      ) : null}
      </View>
    </Animated.View>
  );
}

