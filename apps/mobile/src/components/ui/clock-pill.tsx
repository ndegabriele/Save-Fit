import { cn } from 'heroui-native';
import { View } from 'react-native';
import { AppText } from './text';

/**
 * A running clock on a pill: the workout's elapsed time in the player header, and the time spent on
 * a rep move inside its disc. `md` is the header size; `lg` is bigger, black on lime, in the same semibold as the Left / Right side tags under it, so it
 * reads against the rep disc.
 */
export function ClockPill({ text, size = 'md', className }: { text: string; size?: 'md' | 'lg'; className?: string }) {
  const lg = size === 'lg';
  return (
    <View className={cn('items-center justify-center rounded-full', lg ? 'h-12 px-5 bg-accent' : 'h-12 min-w-12 px-4 bg-default', className)}>
      <AppText
        variant="label"
        className={lg ? 'font-semibold text-accent-foreground' : 'text-accent'}
        style={[{ fontVariant: ['tabular-nums'] }, lg ? { fontSize: 22, lineHeight: 28 } : null]}
      >
        {text}
      </AppText>
    </View>
  );
}
