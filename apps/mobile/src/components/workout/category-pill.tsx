import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/ui/text';

/**
 * Small frosted label on top of pastel cards ("Strength", "Cardio"). `icon` sits at its left edge
 * (the Preparing / Ready circle), inside the same height, so every tag in a row is one size.
 */
export function Pill({
  label,
  className,
  labelClassName,
  inverted,
  icon,
}: {
  label: string;
  className?: string;
  labelClassName?: string;
  inverted?: boolean;
  icon?: ReactNode;
}) {
  return (
    <View className={cn('flex-row items-center gap-1 self-start rounded-full px-3 py-1', icon && 'pl-1', inverted ? 'bg-white/15' : 'bg-veil-soft', className)}>
      {icon}
      <AppText variant="label" className={cn('text-[12px]', inverted ? 'text-white' : 'text-foreground/80', labelClassName)}>
        {label}
      </AppText>
    </View>
  );
}
