import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Column } from './column';

/**
 * A screen's background and top inset. On a tablet its content sits in one centred column (see Column);
 * `wide` screens (Home's grid) lay out the full width themselves.
 */
export function Screen({ children, className, top = true, wide = false }: { children: ReactNode; className?: string; top?: boolean; wide?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View className={cn('flex-1 bg-background', className)} style={top ? { paddingTop: insets.top } : undefined}>
      {wide ? children : <Column>{children}</Column>}
    </View>
  );
}
