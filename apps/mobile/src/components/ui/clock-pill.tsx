import { cn } from 'heroui-native';
import { View } from 'react-native';
import { AppText } from './text';

/**
 * A running clock on a pill: the workout's elapsed time in the player header, and the time spent on
 * a rep move in the row under its disc. `md` is the header size; `lg` matches the Left / Right side
 * tags it sits between (56 pt tall, headline semibold), in lime on the plain pill so the lit side
 * tag stays the only solid lime.
 */
export function ClockPill({ text, size = 'md', className }: { text: string; size?: 'md' | 'lg'; className?: string }) {
  const lg = size === 'lg';
  return (
    <View className={cn('items-center justify-center rounded-full bg-default', lg ? 'h-14 min-w-24 px-6' : 'h-12 min-w-12 px-4', className)}>
      <AppText variant={lg ? 'headline' : 'label'} className="text-accent" style={{ fontVariant: ['tabular-nums'] }}>
        {text}
      </AppText>
    </View>
  );
}
