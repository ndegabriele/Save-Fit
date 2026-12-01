import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { cn, useToast } from 'heroui-native';
import { Sheet } from '@/components/ui/sheet';
import { ActionRow } from '@/components/ui/action-row';
import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Dumbbell,
  ExternalLink,
  Lightbulb,
  ListOrdered,
  MoreHorizontal,
  Pencil,
  Play,
  Repeat,
  Target,
  Timer,
  Trash2,
} from '@/components/ui/icons';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { RoundButton } from '@/components/ui/round-button';
import { FavoriteButton } from '@/components/workout/favorite-button';
import { Stat } from '@/components/ui/stat';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { Pill } from '@/components/workout/category-pill';
import { ClipTrimmer } from '@/components/workout/clip-trimmer';
import { blockVideo, ExerciseCarousel, exKey } from '@/components/workout/exercise-carousel';
import { ExerciseInfoSheet } from '@/components/workout/exercise-info-sheet';
import { WorkoutHistory } from '@/components/workout/history';
import { CreatorAvatar, CreatorRow } from '@/components/ui/avatar';
import { Thumb, workoutThumbnail } from '@/components/workout/thumb';
import { EquipmentTags } from '@/components/workout/equipment-tag';
import { BLOCK_LABEL, CATEGORY_LABEL, DIFFICULTY_LABEL, plural, shortDuration } from '@/lib/format';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { useStore, useWorkout } from '@/lib/store';
import { CATEGORY_BG } from '@/lib/theme';
import type { Block } from '@/lib/types';

export default function WorkoutDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const workout = useWorkout(id);
  const { toast } = useToast();
  const [actionsOpen, setActionsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tray, setTray] = useState<'tips' | 'check' | null>(null);
  // Carousel: which clip plays, which how-to card is open, which clip is being trimmed.
  const [playing, setPlaying] = useState<string | null>(null);
  const [infoKey, setInfoKey] = useState<string | null>(null);
  const [trimKey, setTrimKey] = useState<string | null>(null);
  const openInfo = (key: string) => {
    setPlaying(null);
    setInfoKey(key);
  };

  if (!workout) return <View className="flex-1 bg-background" />;

  const moves = exerciseCount(workout);
  const thumb = workoutThumbnail(workout);
  const trimming = trimKey ? workout.blocks.flatMap((b) => b.exercises.map((ex) => ({ b, ex }))).find(({ b, ex }) => exKey(b, ex) === trimKey) : undefined;
  const trimVideo = trimming ? blockVideo(trimming.b, workout) : null;
  const multiSource = new Set(workout.blocks.map((b) => b.source?.creator?.name).filter(Boolean)).size > 1;

  return (
    <View className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View className={cn('rounded-b-[36px] px-5 pb-6', CATEGORY_BG[workout.category])} style={{ paddingTop: insets.top + 8 }}>
          <View className="flex-row items-center justify-between">
            <RoundButton icon={ChevronLeft} label="Back" onPress={() => router.back()} />
            <View className="flex-row gap-3">
              <FavoriteButton workoutId={workout.id} favorite={Boolean(workout.favorite)} />
              <RoundButton icon={MoreHorizontal} label="More actions" onPress={() => setActionsOpen(true)} />
            </View>
          </View>

          <View className="mt-5 flex-row items-end gap-4">
            <View className="flex-1 gap-2">
              <View className="flex-row gap-2">
                <Pill label={CATEGORY_LABEL[workout.category]} />
                <Pill label={DIFFICULTY_LABEL[workout.difficulty]} />
              </View>
              <AppText variant="hero">{workout.title}</AppText>
              <CreatorRow creators={workout.creators} size={36} className="mt-1" />
            </View>
            {/* Only a real thumbnail earns this spot; the category glyph said nothing the pills don't. */}
            {thumb ? <Thumb uri={thumb} category={workout.category} size={84} /> : null}
          </View>
        </View>

        <View className="gap-6 px-5 pt-5">
          <View className="flex-row gap-3">
            <Stat icon={Timer} value={`${workoutMinutes(workout)} min`} label="Duration" />
            <Stat icon={Dumbbell} value={String(moves)} label={moves === 1 ? 'Exercise' : 'Exercises'} />
            <Stat icon={ListOrdered} value={String(workout.blocks.length)} label={workout.blocks.length === 1 ? 'Part' : 'Parts'} />
          </View>

          {/* Equipment and targets share one tile; the AI summary is gone, it went stale once a workout was edited (Nick, 2026-12-01). */}
          <View className="gap-5 rounded-[22px] bg-surface p-4 shadow-surface">
            <InfoRow icon={Dumbbell} label="Equipment">
              <EquipmentTags items={workout.equipment} />
            </InfoRow>
            {workout.targetMuscles.length ? (
              <InfoRow icon={Target} label="Targets">
                <View className="flex-row flex-wrap gap-2">
                  {workout.targetMuscles.map((t) => (
                    <View key={t} className="h-7 justify-center rounded-full bg-surface-secondary px-3">
                      <AppText variant="label" className="text-[12px] leading-[16px]">
                        {t}
                      </AppText>
                    </View>
                  ))}
                </View>
              </InfoRow>
            ) : null}
          </View>

          {workout.blocks.map((block) => (
            <View key={block.id} className="gap-3">
              <BlockHeader block={block} showSource={multiSource || Boolean(workout.mergedFrom)} />
              <ExerciseCarousel workout={workout} block={block} playing={playing} onPlaying={setPlaying} onInfo={openInfo} onTrim={setTrimKey} />
            </View>
          ))}

          {workout.tips.length || workout.assumptions.length ? (
            <View className="gap-3">
              {workout.tips.length ? (
                <InfoButton icon={Lightbulb} tone="violet" label="Coach tips" count={workout.tips.length} onPress={() => setTray('tips')} />
              ) : null}
              {workout.assumptions.length ? (
                <InfoButton icon={AlertTriangle} tone="warning" label="Worth a quick check" count={workout.assumptions.length} onPress={() => setTray('check')} />
              ) : null}
            </View>
          ) : null}

          {/* History sits last, under the coach's notes (Nick, 2026-12-01). */}
          <WorkoutHistory workoutId={workout.id} />
        </View>
      </ScrollView>

      <BottomBar className="flex-row items-center">
        <RoundButton icon={Pencil} label="Edit workout" size={64} onPress={() => router.push({ pathname: '/workout/[id]/edit', params: { id: workout.id } })} />
        <ActionButton
          icon={Play}
          label="Start workout"
          className="flex-1"
          isDisabled={workout.status !== 'ready' || moves === 0}
          onPress={() => router.push({ pathname: '/workout/[id]/play', params: { id: workout.id } })}
        />
      </BottomBar>

      <Sheet isOpen={tray !== null} onClose={() => setTray(null)} title={tray === 'check' ? 'Worth a quick check' : 'Coach tips'} heightRatio={0.56}>
        <View className="gap-3">
          {(tray === 'check' ? workout.assumptions : workout.tips).map((t) => (
            <View key={t} className="flex-row gap-3">
              <View className={cn('mt-2 size-2 rounded-full', tray === 'check' ? 'bg-warning' : 'bg-violet')} />
              <AppText variant="body" className="flex-1">
                {t}
              </AppText>
            </View>
          ))}
          {tray === 'check' ? (
            <AppText variant="caption" className="mt-1">
              Tap Edit to adjust timings or reps.
            </AppText>
          ) : null}
        </View>
      </Sheet>

      <Sheet isOpen={actionsOpen} onClose={() => setActionsOpen(false)} title={workout.title} heightRatio={0.48}>
            <View className="gap-2">
              <ActionRow icon={Pencil} label="Edit" onPress={() => { setActionsOpen(false); router.push({ pathname: '/workout/[id]/edit', params: { id: workout.id } }); }} />
              <ActionRow
                icon={Copy}
                label="Duplicate"
                onPress={() => {
                  setActionsOpen(false);
                  if (useStore.getState().duplicate(workout.id)) toast.show({ variant: 'success', label: 'Copy saved to your library' });
                }}
              />
              {workout.source?.url ? (
                <ActionRow icon={ExternalLink} label="Open original post" onPress={() => { setActionsOpen(false); void Linking.openURL(workout.source?.url as string); }} />
              ) : null}
              <ActionRow
                icon={Trash2}
                label="Delete"
                danger
                onPress={() => {
                  setActionsOpen(false);
                  setConfirmDelete(true);
                }}
              />
            </View>
      </Sheet>

      <ExerciseInfoSheet workout={workout} openKey={infoKey} onClose={() => setInfoKey(null)} />

      {trimming && trimVideo ? (
        <ClipTrimmer
          uri={trimVideo}
          clip={trimming.ex.clip}
          visible
          onClose={() => setTrimKey(null)}
          onSave={(clip) => {
            const { b, ex } = trimming;
            useStore.getState().update(workout.id, (w) => ({
              ...w,
              updatedAt: Date.now(),
              blocks: w.blocks.map((bl) => (bl.id !== b.id ? bl : { ...bl, exercises: bl.exercises.map((e) => (e.id === ex.id ? { ...e, clip } : e)) })),
            }));
            setTrimKey(null);
          }}
        />
      ) : null}

      {/* Deleting can't be undone, so it asks first (HIG: confirm destructive actions). */}
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this workout?"
        body="It’s also taken off your calendar. This can’t be undone."
        confirmLabel="Delete workout"
        onConfirm={() => {
          setConfirmDelete(false);
          router.back();
          useStore.getState().remove(workout.id);
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </View>
  );
}

function BlockHeader({ block, showSource }: { block: Block; showSource: boolean }) {
  return (
    <View className="flex-row items-end justify-between px-1">
      <View className="flex-1">
        {/* Skip the overline when the title already says it ("CIRCUIT / Circuit"). */}
        {block.title.trim().toLowerCase() !== BLOCK_LABEL[block.kind].toLowerCase() ? <AppText variant="overline">{BLOCK_LABEL[block.kind]}</AppText> : null}
        <AppText variant="title">{block.title}</AppText>
        {showSource && block.source?.creator ? (
          <View className="mt-1 flex-row items-center gap-2">
            <CreatorAvatar creator={block.source.creator} size={24} className="border-0" />
            <AppText variant="caption" className="flex-1" numberOfLines={1}>
              from {block.source.creator.name}{block.source.workoutTitle ? ` · ${block.source.workoutTitle}` : ''}
            </AppText>
          </View>
        ) : null}
      </View>
      {block.rounds > 1 ? (
        <View className="flex-row items-center gap-2 rounded-full bg-foreground px-3 py-2">
          <Icon icon={Repeat} size={16} color="background" />
          <AppText variant="label" className="text-[12px] leading-[16px] text-background">
            {plural(block.rounds, 'round')}
            {block.restBetweenRoundsSec ? ` · ${shortDuration(block.restBetweenRoundsSec)} rest` : ''}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

/** A full-width row that opens a tray (coach tips, things to check). */
function InfoButton({ icon, tone, label, count, onPress }: { icon: typeof Timer; tone: 'violet' | 'warning'; label: string; count: number; onPress: () => void }) {
  return (
    <Tappable onPress={onPress} accessibilityLabel={label}>
      <View className={cn('h-16 flex-row items-center gap-3 rounded-[22px] px-4', tone === 'violet' ? 'bg-violet-soft' : 'bg-warning-soft')}>
        <Icon icon={icon} size={20} color={tone} />
        <AppText variant="headline" className="flex-1">
          {label}
        </AppText>
        <AppText variant="label" className="text-muted">
          {count}
        </AppText>
        <Icon icon={ChevronRight} size={20} color="muted" />
      </View>
    </Tappable>
  );
}

/** One line of the Equipment / Targets tile: the same lime icon bubble as the stats above, a label, then its tags. */
function InfoRow({ icon, label, children }: { icon: typeof Timer; label: string; children: ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <View className="size-9 items-center justify-center rounded-full bg-accent">
        <Icon icon={icon} size={20} color="accent-foreground" />
      </View>
      <View className="flex-1 gap-2 pt-2">
        <AppText variant="label">{label}</AppText>
        {children}
      </View>
    </View>
  );
}
