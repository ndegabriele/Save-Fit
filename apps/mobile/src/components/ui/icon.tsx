import type { AppIcon } from '@/components/ui/icons';
import { useColor } from '@/lib/theme';

export interface IconProps {
  icon: AppIcon;
  size?: number;
  /** Design token ("foreground", "muted", "accent-foreground") or a literal "#hex". */
  color?: string;
  /** Line weight for the outline glyphs (default 2, Tabler's own). Filled glyphs ignore it. */
  strokeWidth?: number;
}

/** Tabler icon (filled where Tabler has one) colored from the HeroUI token set. */
export function Icon({ icon: Glyph, size = 24, color = 'foreground', strokeWidth = 2 }: IconProps) {
  const token = useColor(color.startsWith('#') ? 'foreground' : color);
  return <Glyph size={size} color={color.startsWith('#') ? color : token} strokeWidth={strokeWidth} />;
}
