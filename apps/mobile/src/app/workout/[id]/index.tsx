import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { cn, useToast } from 'heroui-native';
import { Sheet } from '@/components/ui/sheet';
import { BulletList, InfoButton } from '@/components/ui/info-button';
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
import { ExerciseCarousel, exKey } from '@/components/workout/exercise-carousel';
import { ExerciseInfoSheet } from '@/components/workout/exercise-info-sheet';
import { WorkoutHistory } from '@/components/workout/history';
import { CreatorAvatar, CreatorRow } from '@/components/ui/avatar';
import { Thumb, workoutThumbnail } from '@/components/workout/thumb';
import { EquipmentTags } from '@/components/workout/equipment-tag';
import { BLOCK_LABEL, CATEGORY_LABEL, DIFFICULTY_LABEL, plural, shortDuration } from '@/lib/format';
import { exerciseCount, workoutMinutes } from '@/lib/sequence';
import { useStore, useWorkout } from '@/lib/store';
import { CATEGORY_BG } from '@/lib/theme';
import { clipVideo, isStreamed } from '@/lib/stream';
import { useResolvedWorkout } from '@/lib/stream-video';
import type { Block } from '@/lib/types';
import { StreamNotice } from '@/components/workout/stream-resolver';

export default function WorkoutDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Streamed parts play from the original post: the video found on this phone fills them in.
  const workout = useResolvedWorkout(useWorkout(id));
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
  // A carousel's clip is trimmed in the one of its videos it comes from.
  const trimVideo = trimming ? clipVideo(trimming.ex, trimming.b.source ?? workout.source) : null;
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
                {isStreamed(workout) ? <Pill label="Stream" /> : null}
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
            <InfoRow label="Equipment">
              <EquipmentTags items={workout.equipment} size="md" />
            </InfoRow>
            {workout.targetMuscles.length ? (
              <InfoRow label="Targets">
                <View className="flex-row flex-wrap gap-2">
                  {workout.targetMuscles.map((t) => (
                    <View key={t} className="h-10 justify-center rounded-full bg-surface-secondary px-4">
                      <AppText variant="label">{t}</AppText>
                    </View>
                  ))}
                </View>
              </InfoRow>
            ) : null}
          </View>

          <StreamNotice workout={workout} />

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
          <BulletList items={tray === 'check' ? workout.assumptions : workout.tips} tone={tray === 'check' ? 'warning' : 'violet'} />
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
              // The clip stays in the video it was trimmed in.
              blocks: w.blocks.map((bl) =>
                bl.id !== b.id ? bl : { ...bl, exercises: bl.exercises.map((e) => (e.id === ex.id ? { ...e, clip: ex.clip?.item != null ? { ...clip, item: ex.clip.item } : clip } : e)) },
              ),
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

/** One part of the Equipment / Targets tile: a title in the same style as the part titles ("Circuit"), then its tags. */
function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <AppText variant="title">{label}</AppText>
      {children}
    </View>
  );
}
