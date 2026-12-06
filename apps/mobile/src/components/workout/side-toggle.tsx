import { cn, Switch } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { ArrowLeftRight } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';

/**
 * The one "Each side" control used everywhere: a single 48px row, the same height as a list row.
 * The row stays grey; only the switch turns yellow. On, it says "left, then right" inline, so the state reads at a glance without a
 * second line of text.
 */
export function SideToggle({ value, onChange, className }: { value: boolean; onChange: (v: boolean) => void; className?: string }) {
  return (
    <Tappable onPress={() => onChange(!value)} feedback="select" accessibilityLabel="Each side, left then right" accessibilityState={{ checked: value }} scale={0.99}>
      <View className={cn('h-12 flex-row items-center gap-3 rounded-2xl bg-surface-secondary pl-3 pr-2', className)}>
        <Icon icon={ArrowLeftRight} size={20} color={value ? 'foreground' : 'muted'} />
        <AppText variant="label" numberOfLines={1} className="min-w-0 flex-1">
          Each side
          <AppText variant="label" className={value ? 'text-foreground/70' : 'text-muted'}>
            {value ? '  ·  left, then right' : '  ·  off'}
          </AppText>
        </AppText>
        <Switch isSelected={value} onSelectedChange={onChange} />
      </View>
    </Tappable>
  );
}
