import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AppText } from './text';

/**
 * A titled group (small caps heading, then its content), the same on every screen. `right` sits on the heading's line.
 * `heading="title"` uses the Bricolage title instead (Save a workout's "Your own video" and "Notes").
 */
export function Section({ title, right, children, className, heading = 'overline' }: { title: string; right?: ReactNode; children: ReactNode; className?: string; heading?: 'overline' | 'title' }) {
  return (
    <View className={cn('gap-3', className)}>
      {right ? (
        <View className="flex-row items-center justify-between">
          <AppText variant={heading}>{title}</AppText>
          {right}
        </View>
      ) : (
        <AppText variant={heading}>{title}</AppText>
      )}
      {children}
    </View>
  );
}
