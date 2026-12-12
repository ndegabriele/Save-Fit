import { ScrollView, View } from 'react-native';
import { BuildingProgress, type BuildKind } from '@/components/import/building-progress';
import { ActionButton } from '@/components/ui/action-button';
import { AppText } from '@/components/ui/text';
import type { ImportStage } from '@/lib/api';

/**
 * The Save a workout screen while a workout is being made (after Save, or straight from the share
 * sheet): "Preparing your workout" in the middle, a line under it, and the way back to the library.
 * Shared by the import screen and the intro, so both show exactly the same thing.
 */
export function ImportProgress({
  stage,
  kind,
  error,
  onDone,
  onLibrary,
}: {
  stage: ImportStage;
  kind?: BuildKind;
  error?: string | null;
  onDone: () => void;
  onLibrary: () => void;
}) {
  return (
    // Scrolls rather than squeezing; the stack sits in the middle of the space above the buttons.
    <ScrollView contentContainerClassName="grow px-5 pt-3" contentContainerStyle={{ paddingBottom: 40 }}>
      <View className="flex-1 justify-center py-6">
        {stage === 'failed' ? (
          <View className="items-center gap-2">
            <AppText variant="display" className="text-center">
              That didn’t work
            </AppText>
            <AppText variant="body" className="text-center text-muted">
              {error ?? 'Something went wrong.'}
            </AppText>
          </View>
        ) : (
          <BuildingProgress stage={stage} kind={kind} />
        )}
      </View>
      <View className="gap-3 pt-4">
        {/* Small and plain, like the allowance line over Save workout. */}
        {stage === 'failed' ? null : (
          <AppText variant="label" className="text-center text-muted">
            {stage === 'done' ? 'It’s in your library too.' : 'You can close this while your workout saves.'}
          </AppText>
        )}
        {stage === 'done' ? <ActionButton label="Open workout" onPress={onDone} /> : null}
        <ActionButton variant="tertiary" size="lg" label="Back to library" onPress={onLibrary} />
      </View>
    </ScrollView>
  );
}
