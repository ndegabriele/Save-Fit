import { cn } from 'heroui-native';
import { View } from 'react-native';
import { EquipmentReel } from '@/components/ui/equipment-reel';
import { AppText } from '@/components/ui/text';
import type { Workout } from '@/lib/types';

export type WorkoutState = 'preparing' | 'ready';

/** Preparing while the import runs; Ready once it's in but not looked over and saved yet. Null for a saved workout. */
export function workoutState(w: Pick<Workout, 'status' | 'needsReview'>): WorkoutState | null {
  if (w.status === 'processing') return 'preparing';
  if (w.status === 'ready' && w.needsReview) return 'ready';
  return null;
}

const LABEL: Record<WorkoutState, string> = { preparing: 'Preparing', ready: 'Ready' };
const SPOKEN: Record<WorkoutState, string> = { preparing: 'Preparing your workout', ready: 'Ready to look over and save' };

/**
 * The tag beside the category tag on Home for a workout that isn't saved yet: the small circle from
 * "Preparing your workout" (equipment icons sliding through, then the Done tick) and the word, on the
 * same pill as the category tag. `iconOnly` (the list view) shows just the circle. `inverted` sits on
 * a tile's video, like the category tag there.
 */
export function StatusTag({ state, iconOnly, inverted }: { state: WorkoutState; iconOnly?: boolean; inverted?: boolean }) {
  const done = state === 'ready';
  if (iconOnly)
    return (
      <View accessible accessibilityLabel={SPOKEN[state]}>
        <EquipmentReel size={24} iconSize={12} done={done} settled />
      </View>
    );
  return (
    <View
      className={cn('h-7 flex-row items-center gap-1 self-start rounded-full pl-1 pr-3', inverted ? 'bg-white/15' : 'bg-violet-soft')}
      accessible
      accessibilityLabel={SPOKEN[state]}
    >
      <EquipmentReel size={20} iconSize={12} done={done} settled />
      <AppText variant="label" className={cn('text-[12px]', inverted ? 'text-white' : 'text-foreground/80')}>
        {LABEL[state]}
      </AppText>
    </View>
  );
}
