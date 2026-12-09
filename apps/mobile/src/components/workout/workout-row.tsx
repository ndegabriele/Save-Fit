import { memo } from 'react';
import { Play, X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { WorkoutCard, type WorkoutCardProps } from './workout-card';
import { WorkoutListTile } from './workout-list-tile';

/**
 * Home's list view: the same tile as Merge (WorkoutListTile) on the plain surface, with play on the right.
 * An import in progress is the same row with the Preparing circle; a failed one keeps its full card.
 */
export const WorkoutRow = memo(function WorkoutRow(props: WorkoutCardProps) {
  const { workout, onPress, onPlay, onRemove } = props;
  // A failed import keeps its full card, since it carries the reason and Try again.
  if (workout.status === 'failed') return <WorkoutCard {...props} />;
  if (workout.status === 'processing')
    return (
      <WorkoutListTile
        workout={workout}
        trailing={<RoundButton icon={X} label="Stop and remove" tone="ghost" size={44} onPress={() => onRemove(workout.id)} />}
      />
    );

  return (
    <WorkoutListTile
      workout={workout}
      onPress={() => onPress(workout.id)}
      showFavorite
      trailing={<RoundButton icon={Play} label={`Start ${workout.title}`} tone="accent" size={44} onPress={() => onPlay(workout.id)} />}
    />
  );
});
