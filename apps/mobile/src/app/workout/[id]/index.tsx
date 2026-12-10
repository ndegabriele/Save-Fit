import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useToast } from 'heroui-native';
import { Sheet } from '@/components/ui/sheet';
import { BulletList } from '@/components/ui/info-button';
import { ActionRow } from '@/components/ui/action-row';
import { useState } from 'react';
import { Copy, ExternalLink, Pencil, Trash2 } from '@/components/ui/icons';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AppText } from '@/components/ui/text';
import { ClipTrimmer } from '@/components/workout/clip-trimmer';
import { exKey } from '@/components/workout/exercise-carousel';
import { ExerciseInfoSheet } from '@/components/workout/exercise-info-sheet';
import { useStore, useWorkout } from '@/lib/store';
import { clipVideo } from '@/lib/stream';
import { useResolvedWorkout } from '@/lib/stream-video';
import { WorkoutPageBar, WorkoutPageContent } from '@/components/workout/workout-page';
import { useGutter } from '@/lib/layout';
import { ScheduleSheet } from '@/components/plan/schedule-sheet';
import { formatTime } from '@/lib/plan';

export default function WorkoutDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Tablet: content in a centred column, the exercise carousels edge to edge (0 on a phone).
  const gutter = useGutter();
  // Streamed parts play from the original post: the video found on this phone fills them in.
  const workout = useResolvedWorkout(useWorkout(id));
  const { toast } = useToast();
  const [actionsOpen, setActionsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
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

  const trimming = trimKey ? workout.blocks.flatMap((b) => b.exercises.map((ex) => ({ b, ex }))).find(({ b, ex }) => exKey(b, ex) === trimKey) : undefined;
  // A carousel's clip is trimmed in the one of its videos it comes from.
  const trimVideo = trimming ? clipVideo(trimming.ex, trimming.b.source ?? workout.source) : null;

  return (
    <View className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
        <WorkoutPageContent
          workout={workout}
          top={insets.top}
          playing={playing}
          onPlaying={setPlaying}
          onInfo={openInfo}
          onTrim={setTrimKey}
          onBack={() => router.back()}
          onMore={() => setActionsOpen(true)}
          onOpenPost={(url) => void Linking.openURL(url)}
          onTray={setTray}
          gutter={gutter}
        />
      </ScrollView>

      <WorkoutPageBar
        workout={workout}
        onEdit={() => router.push({ pathname: '/workout/[id]/edit', params: { id: workout.id } })}
        onStart={() => router.push({ pathname: '/workout/[id]/play', params: { id: workout.id } })}
        onSchedule={() => setScheduleOpen(true)}
        gutter={gutter}
      />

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

      <ScheduleSheet
        workout={workout}
        isOpen={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        onAdded={(day, minutes) => {
          setScheduleOpen(false);
          toast.show({ variant: 'success', label: 'Added to your calendar', description: `${day} at ${formatTime(minutes)}` });
        }}
      />

      <ExerciseInfoSheet workout={workout} openKey={infoKey} onClose={() => setInfoKey(null)} />

      {trimming && trimVideo ? (
        <ClipTrimmer
          uri={trimVideo}
          clip={trimming.ex.clip}
          title={trimming.ex.name}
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
