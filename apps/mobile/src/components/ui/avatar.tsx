import { grid } from '@/lib/grid';
import { Image } from 'expo-image';
import { cn } from 'heroui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Tappable } from '@/components/ui/tappable';
import type { PostLink } from '@/components/ui/platform';
import { Glass } from '@/components/ui/glass';
import { AppText } from '@/components/ui/text';
import { mediaUrl } from '@/lib/api';
import type { Creator } from '@/lib/types';

// Pastel fills for initials, picked from the name so a coach keeps the same colour everywhere.
const FILLS = ['bg-cat-strength', 'bg-cat-hiit', 'bg-cat-cardio', 'bg-cat-mobility', 'bg-cat-core', 'bg-cat-mixed'];
const INKS = ['text-cat-strength-ink', 'text-cat-hiit-ink', 'text-cat-cardio-ink', 'text-cat-mobility-ink', 'text-cat-core-ink', 'text-cat-mixed-ink'];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** The coach's picture to show, or null for their initials: none saved, or it didn't load (a picture kept on a phone the workout was copied from). */
function usePicture(path: string | null | undefined): [string | null, () => void] {
  const src = mediaUrl(path);
  const [failed, setFailed] = useState<string | null>(null);
  return [src && src !== failed ? src : null, () => setFailed(src)];
}

export function initials(creator: Creator): string {
  const base = (creator.name || creator.handle || '?').replace(/^@/, '').trim();
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[1]?.[0] ?? '') : '')).toUpperCase();
}

/** Round profile picture of a coach; falls back to coloured initials. */
export function CreatorAvatar({ creator, size = 32, className }: { creator: Creator; size?: number; className?: string }) {
  const [src, failed] = usePicture(creator.avatarUrl);
  const i = hash((creator.handle || creator.name || '').toLowerCase()) % FILLS.length;
  return (
    <View
      className={cn('items-center justify-center overflow-hidden rounded-full border-2 border-background', !src && FILLS[i], className)}
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {src ? (
        <Image source={{ uri: src }} style={{ width: size, height: size }} contentFit="cover" transition={160} onError={failed} />
      ) : (
        // Line height follows the size: the body text's fixed 24 pt line cut the tops off big initials.
        <AppText className={cn('font-semibold', INKS[i])} style={{ fontSize: Math.round(size * 0.38), lineHeight: Math.round(size * 0.48) }} numberOfLines={1}>
          {initials(creator)}
        </AppText>
      )}
    </View>
  );
}

/** "@maya.moves" for a coach whose handle says something their name doesn't; null otherwise. */
export function handleOf(c: Creator): string | null {
  const h = c.handle?.trim();
  if (!h || h.replace(/^@/, '') === c.name) return null;
  return h.startsWith('@') ? h : `@${h}`;
}

/** The small logo of the app a post is on, after a coach's handle (or name): where the video comes from. */
export function SiteMark({ site }: { site: PostLink | null | undefined }) {
  if (!site?.name) return null;
  return (
    <View className="opacity-80" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon icon={site.icon} size={12} color="foreground" />
    </View>
  );
}

/**
 * Avatar(s) + name(s): who a workout or a part is from, the same everywhere.
 * Merged workouts show up to three overlapping avatars. `inline` puts the handle beside the
 * name on one line instead of underneath.
 */
export function CreatorRow({
  creators,
  size = 32,
  className,
  inline,
  large,
  site,
  onPress,
}: {
  creators: Creator[];
  size?: number;
  className?: string;
  inline?: boolean;
  /** Inline only: name and handle in the headline size (the finish screen). */
  large?: boolean;
  /** The post's site: its small logo follows the handle (one coach, not inline). */
  site?: PostLink | null;
  /** Not inline: the row opens the coach's profile (one coach with a known handle). */
  onPress?: () => void;
}) {
  if (!creators.length) return null;
  const shown = creators.slice(0, 3);
  const name = creators.length === 1 ? creators[0]!.name || creators[0]!.handle?.replace(/^@/, '') || 'Coach' : creators.map((c) => c.name || c.handle).join(', ');
  const handle = creators.length === 1 ? handleOf(creators[0]!) : null;
  const mark = creators.length === 1 && site?.name ? site : null;
  if (inline)
    return (
      <View className={cn('flex-row items-center', large ? 'gap-3' : 'gap-2', className)} accessible accessibilityLabel={`From ${name}`}>
        <CreatorAvatar creator={shown[0]!} size={size} className="border-0" />
        <AppText variant={large ? 'headline' : 'label'} numberOfLines={1} className="shrink">
          {name}
        </AppText>
        {handle ? (
          <AppText variant={large ? 'headline' : 'label'} numberOfLines={1} className={cn('shrink text-muted', large && 'font-normal')}>
            {handle}
          </AppText>
        ) : null}
      </View>
    );
  const label = mark ? `By ${name}, on ${mark.name}` : `By ${name}`;
  const row = (
    <View className={cn('flex-row items-center gap-3', !onPress && className)} accessible={!onPress} accessibilityLabel={onPress ? undefined : label}>
      <View className="flex-row">
        {shown.map((c, i) => (
          <CreatorAvatar key={(c.handle || c.name) + i} creator={c} size={size} className={i > 0 ? '-ml-3' : undefined} />
        ))}
      </View>
      {/* As a link the row hugs its text, so only the coach is tappable, not the space after them. */}
      <View className={onPress ? 'shrink' : 'flex-1'}>
        <View className="flex-row items-center gap-1">
          <AppText variant="label" numberOfLines={1} className="shrink">
            {name}
          </AppText>
          {handle ? null : <SiteMark site={mark} />}
        </View>
        {handle ? (
          <View className="flex-row items-center gap-1">
            <AppText variant="caption" numberOfLines={1} className="shrink text-foreground/80">
              {handle}
            </AppText>
            <SiteMark site={mark} />
          </View>
        ) : null}
      </View>
    </View>
  );
  if (!onPress) return row;
  // The whole row is the link: picture, name, handle and logo (Nick, 2026-12-09).
  return (
    <Tappable onPress={onPress} className={cn('max-w-full self-start', className)} accessibilityLabel={`${label}. Opens their profile${mark ? ` on ${mark.name}` : ''}`} hitSlop={6}>
      {row}
    </Tappable>
  );
}

/**
 * Coach column at the top-right of a workout tile (same 96px footprint as the old icon tile):
 * a large rounded-square photo, or big initials, with the name underneath.
 */
export function CoachTile({ creators, onMedia, inkClass, size = 96 }: { creators: Creator[]; onMedia?: boolean; inkClass?: string; size?: number }) {
  const first = creators[0];
  const [src, failed] = usePicture(first?.avatarUrl);
  if (!first) return null;
  const i = hash((first.handle || first.name || '').toLowerCase()) % FILLS.length;
  const name = first.name || first.handle?.replace(/^@/, '') || 'Coach';
  const Ring = onMedia && !src ? Glass : View;
  const extra = creators.length - 1;
  return (
    <View className="items-center gap-2" style={{ width: size }} accessible accessibilityLabel={`By ${creators.map((c) => c.name || c.handle).join(', ')}`}>
      {/* Over a picture the initials sit on frosted glass; a photo just gets the light ring. */}
      <Ring
        className={cn('items-center justify-center overflow-hidden rounded-full', onMedia ? 'border-2 border-white/30' : 'bg-veil')}
        style={{ width: size, height: size }}
      >
        {src ? (
          <Image source={{ uri: src }} style={{ width: size, height: size }} contentFit="cover" transition={160} onError={failed} />
        ) : (
          <AppText variant="number" className={onMedia ? 'text-white' : (inkClass ?? INKS[i])} style={{ fontSize: grid(size * 0.36), lineHeight: grid(size * 0.44) }}>
            {initials(first)}
          </AppText>
        )}
      </Ring>
      {extra > 0 ? (
        // Outside the round photo so the circle doesn't clip it.
        <View className="absolute right-0 rounded-full border-2 border-background bg-foreground px-2 py-1" style={{ top: size - 28 }}>
          <AppText variant="label" className="text-[12px] text-background">
            +{extra}
          </AppText>
        </View>
      ) : null}
      <AppText variant="label" numberOfLines={1} className={cn('text-center text-[12px]', onMedia ? 'text-white' : 'text-foreground/80')}>
        {name}
      </AppText>
    </View>
  );
}
