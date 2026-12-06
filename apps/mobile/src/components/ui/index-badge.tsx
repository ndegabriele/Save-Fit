import { cn } from 'heroui-native';
import { View } from 'react-native';
import { AppText } from './text';

/**
 * A number in a circle: an exercise's place in the list, a how-to step, a merge pick.
 * `inverse` is the dark disc used for steps and picks; the default sits quietly on cards.
 */
export function IndexBadge({ n, size = 32, inverse }: { n: number; size?: 24 | 32; inverse?: boolean }) {
  return (
    <View className={cn('items-center justify-center rounded-full', inverse ? 'bg-foreground' : 'bg-default')} style={{ width: size, height: size }}>
      <AppText variant="label" className={cn(size === 24 && 'text-[12px] leading-[16px]', inverse && 'text-background')}>
        {n}
      </AppText>
    </View>
  );
}
