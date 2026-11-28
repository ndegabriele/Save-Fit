import { cn } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Check, X } from '@/components/ui/icons';
import { AppText } from '@/components/ui/text';
import type { Exercise } from '@/lib/types';
import { exerciseEquipment } from './equipment-tag';

/**
 * How to do an exercise, always in the same order so every exercise reads the same way:
 *   1. How to do it   numbered steps
 *   2. Form           focus on (✓) and avoid (✕), one card
 *   3. Details        load, tempo, breathing, equipment, muscles as label/value rows
 *   4. Easier/harder  two cards side by side
 *   5. Notes          only when the creator said something extra
 * A section (or row) with nothing in it is left out; the rest keep their order.
 * Used in the workout page's accordion and the player's "how to".
 */
export function ExerciseDetails({ exercise }: { exercise: Exercise }) {
  const equipment = exerciseEquipment(exercise);
  const details: [string, string | null | undefined][] = [
    ['Load', exercise.load],
    ['Tempo', exercise.tempo],
    ['Breathing', exercise.breathing],
    ['Equipment', equipment.join(', ')],
    ['Muscles', exercise.muscles.join(', ')],
  ];
  const rows = details.filter((r): r is [string, string] => Boolean(r[1]?.trim()));
  const hasForm = exercise.cues.length > 0 || exercise.commonMistakes.length > 0;

  return (
    <View className="gap-6">
      {exercise.steps.length ? (
        <Section title="How to do it">
          <View className="gap-3">
            {exercise.steps.map((step, i) => (
              <View key={i} className="flex-row gap-3">
                <View className="mt-0.5 size-6 items-center justify-center rounded-full bg-foreground">
                  <AppText variant="label" className="text-[12px] leading-[16px] text-background">
                    {i + 1}
                  </AppText>
                </View>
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

      {rows.length ? (
        <Section title="Details">
          <View className="rounded-2xl bg-surface-secondary px-4">
            {rows.map(([label, value], i) => (
              <View key={label} className={cn('flex-row gap-4 py-3', i > 0 && 'border-t border-border')}>
                <AppText variant="caption" className="w-24 pt-0.5">
                  {label}
                </AppText>
                <AppText variant="body" className="flex-1">
                  {value}
                </AppText>
              </View>
            ))}
          </View>
        </Section>
      ) : null}

      {exercise.easier || exercise.harder ? (
        <Section title="Adjust it">
          <View className="flex-row gap-3">
            {exercise.easier ? <Variation label="Easier" body={exercise.easier} /> : null}
            {exercise.harder ? <Variation label="Harder" body={exercise.harder} /> : null}
          </View>
        </Section>
      ) : null}

      {exercise.notes?.trim() ? (
        <Section title="Notes">
          <AppText variant="body">{exercise.notes}</AppText>
        </Section>
      ) : null}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-3">
      <AppText variant="overline">{title}</AppText>
      {children}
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
          <View className={cn('mt-0.5 size-6 items-center justify-center rounded-full', good ? 'bg-accent' : 'bg-danger/15')}>
            <Icon icon={good ? Check : X} size={12} color={good ? 'accent-foreground' : 'danger'} weight="bold" />
          </View>
          <AppText variant="body" className="flex-1">
            {t}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function Variation({ label, body }: { label: string; body: string }) {
  return (
    <View className="flex-1 gap-1 rounded-2xl bg-surface-secondary p-4">
      <AppText variant="caption">{label}</AppText>
      <AppText variant="label" className="font-normal">
        {body}
      </AppText>
    </View>
  );
}
