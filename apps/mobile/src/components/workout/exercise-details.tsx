import { cn } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Check, X } from '@/components/ui/icons';
import { AppText } from '@/components/ui/text';
import type { Exercise } from '@/lib/types';
import { IndexBadge } from '@/components/ui/index-badge';
import { Section } from '@/components/ui/section';

/**
 * How to do an exercise, kept short and always in the same order:
 *   1. How to do it   three short numbered steps
 *   2. Form           focus on (✓) and avoid (✕), one card
 * A section with nothing in it is left out. Load, tempo, breathing, muscles and easier/harder
 * were dropped (Nick, 2026-12-01): too much to read mid-workout.
 * Used in the workout page's how-to card and the player's "how to".
 */
export function ExerciseDetails({ exercise }: { exercise: Exercise }) {
  const hasForm = exercise.cues.length > 0 || exercise.commonMistakes.length > 0;

  return (
    <View className="gap-6">
      {exercise.steps.length ? (
        <Section title="How to do it">
          <View className="gap-3">
            {exercise.steps.map((step, i) => (
              <View key={i} className="flex-row gap-3">
                <IndexBadge n={i + 1} size={24} inverse />
                <AppText variant="body" className="flex-1">
                  {step}
                </AppText>
              </View>
            ))}
          </View>
        </Section>
      ) : null}

      {hasForm ? (
        <Section title="Form">
          <View className="gap-4 rounded-2xl bg-surface-secondary p-4">
            {exercise.cues.length ? <Checklist label="Focus on" items={exercise.cues} good /> : null}
            {exercise.cues.length && exercise.commonMistakes.length ? <View className="h-px bg-border" /> : null}
            {exercise.commonMistakes.length ? <Checklist label="Avoid" items={exercise.commonMistakes} /> : null}
          </View>
        </Section>
      ) : null}
    </View>
  );
}

/** A labelled list with a ✓ (good) or ✕ (avoid) badge on every line. */
function Checklist({ label, items, good }: { label: string; items: string[]; good?: boolean }) {
  return (
    <View className="gap-2">
      <AppText variant="label">{label}</AppText>
      {items.map((t, i) => (
        <View key={i} className="flex-row gap-3">
          <View className={cn('size-6 items-center justify-center rounded-full', good ? 'bg-accent' : 'bg-danger/15')}>
            <Icon icon={good ? Check : X} size={12} color={good ? 'accent-foreground' : 'danger'} />
          </View>
          <AppText variant="body" className="flex-1">
            {t}
          </AppText>
        </View>
      ))}
    </View>
  );
}
