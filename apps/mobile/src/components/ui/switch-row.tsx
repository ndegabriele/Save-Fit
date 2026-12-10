import { ListGroup, Switch } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from './icon';
import type { AppIcon } from './icons';

/**
 * A Settings row with a switch: icon beside the title, the description under both.
 * The whole row toggles. `disabled` greys it out (a feature this build can't run).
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
  description: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <ListGroup.Item className="px-0 py-4" onPress={disabled ? undefined : () => onChange(!value)}>
      <ListGroup.ItemContent>
        <View className="flex-row items-center gap-2">
          <Icon icon={icon} size={20} color={disabled ? 'muted' : 'foreground'} />
          <ListGroup.ItemTitle className={disabled ? 'text-muted' : undefined}>{title}</ListGroup.ItemTitle>
        </View>
        <ListGroup.ItemDescription>{description}</ListGroup.ItemDescription>
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>
        <Switch isSelected={!disabled && value} isDisabled={disabled} onSelectedChange={onChange} />
      </ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}
