import { Play, X } from '@/components/ui/icons';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoundButton } from '@/components/ui/round-button';
import { Sheet } from '@/components/ui/sheet';
import { AppText } from '@/components/ui/text';

/** One of the two big choices: a round button the size of the player's Done button, its word underneath. */
function BigChoice({ icon, label, tone, onPress }: { icon: typeof X; label: string; tone: 'danger' | 'accent'; onPress: () => void }) {
  return (
    <View className="items-center gap-3">
      <RoundButton icon={icon} label={label} tone={tone} size={104} feedback="firm" onPress={onPress} />
      <AppText variant="headline">{label}</AppText>
    </View>
  );
}

/**
 * The player's "End this workout?" choice: a bottom sheet with two big round buttons,
 * red X to end, lime play to keep going. Big targets because hands are sweaty mid-set.
 */
export function EndWorkoutSheet({
  open,
  summary,
  onEnd,
  onKeepGoing,
}: {
  open: boolean;
  /** e.g. "You've done 4 moves in 12:30." */
  summary: string;
  onEnd: () => void;
  onKeepGoing: () => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Sized to its content: handle + title, one line, the buttons and their labels.
  const ratio = Math.min(0.6, (318 + insets.bottom) / height);
  return (
    <Sheet isOpen={open} onClose={onKeepGoing} title="End this workout?" heightRatio={ratio} showClose={false}>
      <AppText variant="body" className="text-muted">
        {summary}
      </AppText>
      <View className="mt-7 flex-row justify-center gap-14">
        <BigChoice icon={X} label="End" tone="danger" onPress={onEnd} />
        <BigChoice icon={Play} label="Keep going" tone="accent" onPress={onKeepGoing} />
      </View>
    </Sheet>
  );
}
