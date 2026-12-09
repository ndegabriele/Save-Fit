import { LinearGradient } from 'expo-linear-gradient';
import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toHex, useColor } from '@/lib/theme';

/**
 * The pinned actions at the bottom of a screen (Start workout, Save changes, Merge ...), on a soft
 * fade so the content scrolls away underneath instead of colliding with the buttons.
 * Screens using it leave ~120 pt of bottom padding in their scroll content.
 */
export function BottomBar({ children, className, gutter = 0 }: { children: ReactNode; className?: string; /** Tablet: extra side space so the buttons line up with a centred column (useGutter). 0 on a phone. */ gutter?: number }) {
  const insets = useSafeAreaInsets();
  const bg = toHex(useColor('background'));
  return (
    <View className={cn('absolute inset-x-0 bottom-0 gap-3 px-5 pt-8', className)} style={gutter ? { paddingBottom: Math.max(insets.bottom, 12) + 4, paddingHorizontal: 20 + gutter } : { paddingBottom: Math.max(insets.bottom, 12) + 4 }}>
      <LinearGradient pointerEvents="none" colors={[`${bg}00`, bg, bg]} locations={[0, 0.45, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      {children}
    </View>
  );
}
