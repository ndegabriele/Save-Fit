import { cn } from 'heroui-native';
import { View } from 'react-native';
import { AppText } from './text';

/**
 * A running clock on a pill: the workout's elapsed time in the player header, and the time spent on
 * a rep move inside its disc. `md` is the header size; `lg` is a little bigger and sits on the darker
 * page colour so it reads against the disc.
 */
export function ClockPill({ text, size = 'md', className }: { text: string; size?: 'md' | 'lg'; className?: string }) {
  const lg = size === 'lg';
  return (
    <View className={cn('items-center justify-center rounded-full', lg ? 'h-11 px-5 bg-background' : 'h-12 min-w-12 px-4 bg-default', className)}>
      <AppText
        variant="label"
        className="text-accent"
        style={[{ fontVariant: ['tabular-nums'] }, lg ? { fontSize: 20, lineHeight: 24 } : null]}
      >
        {text}
      </AppText>
    </View>
  );
}
