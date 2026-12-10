import { cn } from 'heroui-native';
import { Children, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { ChevronRight, ExternalLink } from './icons';
import type { AppIcon } from './icons';
import { Tappable } from './tappable';
import { AppText } from './text';

/** Where a row's text starts (16 padding + 30 icon tile + 12 gap): dividers start here, like iOS. */
const TEXT_INSET = 58;

/**
 * One iOS-style group of settings: rows on a single rounded surface, hairlines between them
 * inset to the text, and an optional footnote under the group for anything that needs explaining.
 */
export function SettingsList({ children, footer, className }: { children: ReactNode; /** Small print under the group (what a setting does, why it's off). */ footer?: string | null; className?: string }) {
  const rows = Children.toArray(children);
  return (
    <View className={cn('gap-2', className)}>
      <View className="overflow-hidden rounded-[22px] bg-surface" style={{ borderCurve: 'continuous' }}>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 ? <View className="bg-separator" style={{ height: StyleSheet.hairlineWidth, marginLeft: TEXT_INSET }} /> : null}
            {row}
          </View>
        ))}
      </View>
      {footer ? (
        <AppText variant="caption" className="px-4 text-muted">
          {footer}
        </AppText>
      ) : null}
    </View>
  );
}

export type RowTone = 'default' | 'accent' | 'danger';

/** The small rounded tile behind a row's icon: ink on most rows, lime for Upgrade, red for Delete. */
export function RowIcon({ icon, tone = 'default', disabled }: { icon: AppIcon; tone?: RowTone; disabled?: boolean }) {
  const bg = disabled ? 'bg-default' : tone === 'accent' ? 'bg-accent' : tone === 'danger' ? 'bg-danger' : 'bg-foreground';
  const fg = disabled ? 'muted' : tone === 'accent' ? 'accent-foreground' : tone === 'danger' ? 'danger-foreground' : 'background';
  return (
    <View className={cn('size-[30px] items-center justify-center rounded-[8px]', bg)} style={{ borderCurve: 'continuous' }}>
      <Icon icon={icon} size={18} color={fg} />
    </View>
  );
}

/**
 * The one row layout every settings group uses: icon tile, title (+ one short line under it),
 * then a value, a control or a chevron on the right. Tappable rows highlight on press.
 */
export function SettingsRow({
  icon,
  tone,
  leading,
  title,
  subtitle,
  value,
  right,
  onPress,
  disabled,
  accessibilityLabel,
  strong,
}: {
  icon?: AppIcon;
  tone?: RowTone;
  /** Replaces the icon tile (the account row's avatar). */
  leading?: ReactNode;
  title: string;
  subtitle?: string | null;
  /** Muted text before the chevron ("Free", "5 s"). */
  value?: string | null;
  /** A control on the right (switch, stepper) or a chevron / outward arrow. */
  right?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Bolder title (the account row at the top of Settings). */
  strong?: boolean;
}) {
  const body = (
    <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-3">
      {leading ?? (icon ? <RowIcon icon={icon} tone={tone} disabled={disabled} /> : null)}
      <View className="min-w-0 flex-1 gap-0.5">
        <AppText variant={strong ? 'headline' : 'body'} className={cn(disabled ? 'text-muted' : tone === 'danger' ? 'text-danger' : 'text-foreground')} numberOfLines={1}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="label" className="text-muted" numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText variant="body" className="max-w-[45%] text-muted" numberOfLines={1}>
          {value}
        </AppText>
      ) : null}
      {right}
    </View>
  );
  if (!onPress) return body;
  return (
    <Tappable onPress={onPress} disabled={disabled} scale={1} highlight feedback="none" accessibilityLabel={accessibilityLabel ?? title}>
      {body}
    </Tappable>
  );
}

/** The chevron (or outward arrow for links that leave the app) at the end of a row that goes somewhere. */
export function RowChevron({ external }: { external?: boolean }) {
  return <Icon icon={external ? ExternalLink : ChevronRight} size={external ? 18 : 16} color="muted" />;
}
