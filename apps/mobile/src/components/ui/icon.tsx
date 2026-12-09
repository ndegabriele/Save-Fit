import { LINE_ICONS, type AppIcon } from '@/components/ui/icons';
import { useColor } from '@/lib/theme';

export interface IconProps {
  icon: AppIcon;
  size?: number;
  /** Design token ("foreground", "muted", "accent-foreground") or a literal "#hex". */
  color?: string;
  /** Kept for call sites written for stroke icons; filled icons ignore it. */
  strokeWidth?: number;
}

/** Phosphor icon, filled (or bold for the LINE_ICONS glyphs), colored from the HeroUI token set. */
export function Icon({ icon: Glyph, size = 24, color = 'foreground' }: IconProps) {
  const token = useColor(color.startsWith('#') ? 'foreground' : color);
  return <Glyph size={size} color={color.startsWith('#') ? color : token} weight={LINE_ICONS.has(Glyph) ? 'bold' : 'fill'} />;
}
