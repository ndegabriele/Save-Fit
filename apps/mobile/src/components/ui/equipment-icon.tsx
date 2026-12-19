import { SvgXml } from 'react-native-svg';
import { standardEquipment } from '@/lib/equipment';
import { EQUIPMENT_ICONS } from '@/lib/equipment-icons';
import { useColor } from '@/lib/theme';

const xml = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor">${inner}</svg>`;
const CACHE = new Map<string, string>();

/** The icon for one piece of equipment: its own drawing when it's on the standard list, else the generic weight. */
export function EquipmentIcon({ name, size = 16, color = 'violet' }: { name: string; size?: number; color?: string }) {
  const tint = useColor(color.startsWith('#') ? 'violet' : color);
  const label = standardEquipment(name);
  const key = EQUIPMENT_ICONS[label] ? label : 'Other';
  let svg = CACHE.get(key);
  if (!svg) CACHE.set(key, (svg = xml(EQUIPMENT_ICONS[key]!)));
  return <SvgXml xml={svg} width={size} height={size} color={color.startsWith('#') ? color : tint} />;
}
