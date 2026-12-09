import { View } from 'react-native';
import { EquipmentReel } from '@/components/ui/equipment-reel';
import type { Workout } from '@/lib/types';
import { Pill } from './category-pill';

export type WorkoutState = 'preparing' | 'ready';

/** Preparing while the import runs; Ready once it's in but not looked over and saved yet. Null for a saved workout. */
export function workoutState(w: Pick<Workout, 'status' | 'needsReview'>): WorkoutState | null {
  if (w.status === 'processing') return 'preparing';
  if (w.status === 'ready' && w.needsReview) return 'ready';
  return null;
}

const LABEL: Record<WorkoutState, string> = { preparing: 'Preparing', ready: 'Ready' };
const SPOKEN: Record<WorkoutState, string> = { preparing: 'Preparing your workout', ready: 'Ready to look over and save' };

/** The category tag's line height: the circle is as tall as its word, so both tags are one size. */
const LINE = 20;

/**
 * The tag beside the category tag on Home for a workout that isn't saved yet: the small circle from
 * "Preparing your workout" (equipment icons sliding through, then the Done tick) and the word. It is
 * the category tag itself (`Pill`) with the circle in front, so the two are always the same height
 * and line up. `iconOnly` (the list view, where the category tag has no padding) is just the circle,
 * at that tag's height. `inverted` sits on a tile's video, like the category tag there.
 */
export function StatusTag({ state, iconOnly, inverted }: { state: WorkoutState; iconOnly?: boolean; inverted?: boolean }) {
  const circle = <EquipmentReel size={LINE} iconSize={12} done={state === 'ready'} settled />;
  return (
    <View accessible accessibilityLabel={SPOKEN[state]}>
      {iconOnly ? circle : <Pill label={LABEL[state]} icon={circle} inverted={inverted} className={inverted ? undefined : 'bg-violet-soft'} />}
    </View>
  );
}
