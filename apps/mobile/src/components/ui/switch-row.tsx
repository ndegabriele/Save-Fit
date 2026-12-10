import { Switch } from 'heroui-native';
import type { AppIcon } from './icons';
import { SettingsRow } from './settings-list';

/**
 * A settings row with a switch: icon tile, title (+ optional short subtitle), switch on the right.
 * The whole row toggles. `disabled` greys it out (a feature this build can't run); say why in the group's footer.
 */
export function SwitchRow({
  icon,
  title,
  description,
  value,
  onChange,
  disabled,
}: {
  icon: AppIcon;
  title: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <SettingsRow
      icon={icon}
      title={title}
      subtitle={description}
      disabled={disabled}
      onPress={disabled ? undefined : () => onChange(!value)}
      accessibilityLabel={title}
      right={<Switch isSelected={!disabled && value} isDisabled={disabled} onSelectedChange={onChange} />}
    />
  );
}
