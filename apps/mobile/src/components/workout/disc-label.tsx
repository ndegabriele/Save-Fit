import { View } from 'react-native';
import { AppText } from '@/components/ui/text';
import { grid } from '@/lib/grid';

/**
 * The word under the big number ("reps", "Rest"), sized with the disc and tucked up close to it.
 */
export function DiscLabel({ size, text, tight = true }: { size: number; text: string; tight?: boolean }) {
  const compact = size < 160;
  const fontSize = compact ? 12 : grid(size * 0.086);
  return (
    <View
      // Pull the label up into the number's line box (its bottom is empty space under the digits).
      style={{ marginTop: tight ? -grid(size * (compact ? 0.08 : 0.06)) : -grid(size * 0.02) }}
    >
      <AppText variant="headline" className="text-white" style={{ fontSize, lineHeight: grid(fontSize * 1.2) }}>
        {text}
      </AppText>
    </View>
  );
}
