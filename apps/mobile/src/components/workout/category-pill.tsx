import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Glass } from '@/components/ui/glass';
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
  glass,
}: {
  label: string;
  className?: string;
  labelClassName?: string;
  inverted?: boolean;
  icon?: ReactNode;
  /** On a picture or video: frosted glass instead of a flat wash (implies `inverted` text). */
  glass?: boolean;
}) {
  const light = inverted || glass;
  const content = (
    <>
      {icon}
      <AppText variant="label" className={cn('text-[12px]', light ? 'text-white' : 'text-foreground/80', labelClassName)}>
        {label}
      </AppText>
    </>
  );
  const shape = cn('flex-row items-center gap-1 self-start rounded-full px-3 py-1', icon && 'pl-1');
  if (glass) return <Glass className={cn(shape, className)}>{content}</Glass>;
  return <View className={cn(shape, inverted ? 'bg-white/15' : 'bg-veil-soft', className)}>{content}</View>;
}
