import { cn } from 'heroui-native';
import { View } from 'react-native';
import Animated, { Keyframe, ReduceMotion } from 'react-native-reanimated';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { Heart } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { grid } from '@/lib/grid';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { useStore } from '@/lib/store';

export interface FavoriteButtonProps {
  workoutId: string;
  favorite: boolean;
  size?: number;
  /** glass: frosted, on a video; surface: the round header buttons on the workout page; ink: solid foreground, matching a Start button beside it. */
  tone?: 'glass' | 'surface' | 'ink';
  className?: string;
}

/** Heart toggle: an outline when off; a filled heart on a lime circle when it's a favourite (reads on any tile or theme). */
export function FavoriteButton({ workoutId, favorite, size = 44, tone = 'surface', className }: FavoriteButtonProps) {
  const toggle = useStore((s) => s.toggleFavorite);
  const off = tone === 'glass' ? '#FFFFFF' : tone === 'ink' ? 'background' : 'foreground';
  const Ring = tone === 'glass' && !favorite ? Glass : View;
  return (
    <Tappable
      onPress={() => toggle(workoutId)}
      feedback="select"
      accessibilityLabel={favorite ? 'Remove from favourites' : 'Add to favourites'}
      accessibilityState={{ selected: favorite }}
      className={className}
    >
      {/* Off on glass it's frosted glass like the tile's other chips; a favourite is always the lime circle. */}
      <Ring className={cn('items-center justify-center rounded-full', favorite ? 'bg-accent' : tone === 'surface' ? 'bg-surface shadow-surface' : tone === 'ink' && 'bg-foreground shadow-surface')} style={{ width: size, height: size }}>
        <Animated.View key={favorite ? 'on' : 'off'} entering={favorite ? pop : undefined}>
          <Icon icon={Heart} size={grid(size * 0.42)} color={favorite ? 'accent-foreground' : off} />
        </Animated.View>
      </Ring>
    </Tappable>
  );
}

// A small settle when it fills (never from scale 0).
const pop = new Keyframe({
  0: { transform: [{ scale: 0.8 }] },
  60: { transform: [{ scale: 1.08 }], easing: EASE_OUT },
  100: { transform: [{ scale: 1 }], easing: EASE_OUT },
})
  .duration(DURATION.base)
  .reduceMotion(ReduceMotion.System);
