import { ListGroup } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from './icon';
import { ChevronRight, ExternalLink } from './icons';
import type { AppIcon } from './icons';

/**
 * A Settings-style row that goes somewhere (another screen, the store, a web page): icon and title,
 * optional description, a chevron (or an outward arrow for links that leave the app).
 * Sits in a HeroUI ListGroup, like SwitchRow.
 */
export function NavRow({ icon, title, description, onPress, external, danger }: { icon: AppIcon; title: string; description?: string; onPress: () => void; external?: boolean; danger?: boolean }) {
  return (
    <ListGroup.Item className="px-0 py-4" onPress={onPress} accessibilityRole={external ? 'link' : 'button'}>
      <ListGroup.ItemContent>
        <View className="flex-row items-center gap-2">
          <Icon icon={icon} size={20} color={danger ? 'danger' : 'foreground'} />
          <ListGroup.ItemTitle className={danger ? 'text-danger' : undefined}>{title}</ListGroup.ItemTitle>
        </View>
        {description ? <ListGroup.ItemDescription>{description}</ListGroup.ItemDescription> : null}
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>
        <Icon icon={external ? ExternalLink : ChevronRight} size={20} color="muted" />
      </ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}
