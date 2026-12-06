import { memo } from 'react';
import { Play } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { WorkoutCard, type WorkoutCardProps } from './workout-card';
import { WorkoutListTile } from './workout-list-tile';

/**
 * Home's list view: the same tile as Merge (WorkoutListTile) on the plain surface, with play on the right.
 * Imports in progress or failed keep their full card, since they carry their own status and retry.
 */
export const WorkoutRow = memo(function WorkoutRow(props: WorkoutCardProps) {
  const { workout, onPress, onPlay } = props;
  if (workout.status !== 'ready') return <WorkoutCard {...props} />;

  return (
    <WorkoutListTile
      workout={workout}
      onPress={() => onPress(workout.id)}
      showFavorite
      trailing={<RoundButton icon={Play} label={`Start ${workout.title}`} tone="accent" size={44} onPress={() => onPlay(workout.id)} />}
    />
  );
});
