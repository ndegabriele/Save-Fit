import { Button, cn } from 'heroui-native';
import { Icon } from './icon';
import type { AppIcon } from './icons';

/**
 * The app's big call-to-action (Start workout, Save changes, Save workout, Merge ...): one height,
 * one radius and one label size everywhere. "xl" is the main action of a screen; "lg" sits under or
 * beside it (Save to library, Back to library) and in sheets.
 */
export function ActionButton({
  label,
  icon,
  onPress,
  isDisabled,
  variant = 'primary',
  size = 'xl',
  className,
}: {
  label: string;
  icon?: AppIcon;
  onPress: () => void;
  isDisabled?: boolean;
  variant?: 'primary' | 'secondary' | 'tertiary' | 'danger-soft';
  size?: 'xl' | 'lg';
  className?: string;
}) {
  const fg = variant === 'primary' ? 'accent-foreground' : variant === 'danger-soft' ? 'danger' : 'foreground';
  return (
    <Button size="lg" variant={variant} className={cn(size === 'xl' ? 'h-16' : 'h-14', 'rounded-full', className)} onPress={onPress} isDisabled={isDisabled}>
      {icon ? <Icon icon={icon} size={size === 'xl' ? 24 : 20} color={fg} /> : null}
      <Button.Label className={cn(size === 'xl' && 'text-[18px] leading-[24px]', variant === 'tertiary' && 'text-foreground')}>{label}</Button.Label>
    </Button>
  );
}
