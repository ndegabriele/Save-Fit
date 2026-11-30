import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AppText } from './text';

/** A titled group (small caps heading, then its content), the same on every screen. `right` sits on the heading's line. */
export function Section({ title, right, children, className }: { title: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <View className={cn('gap-3', className)}>
      {right ? (
        <View className="flex-row items-center justify-between">
          <AppText variant="overline">{title}</AppText>
          {right}
        </View>
      ) : (
        <AppText variant="overline">{title}</AppText>
      )}
      {children}
    </View>
  );
}
