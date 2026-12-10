import type { AppIcon } from './icons';
import { RowChevron, SettingsRow } from './settings-list';

/**
 * A settings row that goes somewhere (another screen, the store, a web page): icon tile, title,
 * optional short subtitle or value, then a chevron (or an outward arrow for links that leave the app).
 * Sits in a SettingsList, like SwitchRow.
 */
export function NavRow({ icon, title, description, value, onPress, external, danger, accent }: { icon: AppIcon; title: string; description?: string; value?: string | null; onPress: () => void; external?: boolean; danger?: boolean; accent?: boolean }) {
  return <SettingsRow icon={icon} tone={danger ? 'danger' : accent ? 'accent' : 'default'} title={title} subtitle={description} value={value} onPress={onPress} right={<RowChevron external={external} />} />;
}
