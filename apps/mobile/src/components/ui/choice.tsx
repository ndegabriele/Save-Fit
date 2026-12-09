import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Tappable } from './tappable';
import { AppText } from './text';

/** One pick-one pill: the Library filters, Type, Level, Part and rest choices all use it. Selected is lime. */
export function ChoicePill({
  label,
  selected,
  onPress,
  className,
  accessibilityLabel,
  dense,
  leading,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  className?: string;
  accessibilityLabel?: string;
  /** Less side padding, for equal columns on one line. */
  dense?: boolean;
  /** Drawn before the label, e.g. an equipment icon. */
  leading?: ReactNode;
}) {
  return (
    <Tappable onPress={onPress} feedback="select" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ selected }} className={className}>
      <View className={cn('h-10 flex-row items-center justify-center gap-2 rounded-full', dense ? 'px-2' : 'px-4', selected ? 'bg-accent' : 'border border-border bg-surface')}>
        {leading}
        <AppText variant="label" numberOfLines={1} className={selected ? 'text-accent-foreground' : 'text-foreground'}>
          {label}
        </AppText>
      </View>
    </Tappable>
  );
}

/**
 * Single-choice pill group (HeroUI has Tabs for 2-3 options; this handles many).
 * Wraps by default; `fill` lays the options out as equal columns on one line.
 */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  format,
  onChange,
  fill,
}: {
  label?: string;
  /** null when nothing matches (e.g. exercises with different rests). */
  value: T | null;
  options: readonly T[];
  format: (v: T) => string;
  onChange: (v: T) => void;
  fill?: boolean;
}) {
  return (
    <View className="gap-2">
      {label ? <AppText variant="label">{label}</AppText> : null}
      <View className={cn('flex-row gap-2', !fill && 'flex-wrap')}>
        {options.map((o) => (
          <ChoicePill key={String(o)} label={format(o)} selected={o === value} onPress={() => onChange(o)} className={fill ? 'flex-1' : undefined} dense={fill} />
        ))}
      </View>
    </View>
  );
}
