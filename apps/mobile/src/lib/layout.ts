import { useWindowDimensions } from 'react-native';

/**
 * iPad layout rules. Everything here is tablet-only: on a phone every helper returns exactly what the
 * screens used before (Nick, 2026-12-06: the phone layout must not change at all).
 *
 * A window counts as a tablet when its short side is at least 600 pt. An iPad app shown narrow in
 * Split View or Slide Over falls under that and gets the phone layout, which is what it should get.
 */
export const TABLET_MIN = 600;
/** Widest a single column of content (settings, forms, the workout page) grows on a tablet. */
export const COLUMN_MAX = 680;
/** Widest a bottom sheet grows on a tablet. */
export const SHEET_MAX = 640;

export function useLayout() {
  const { width, height } = useWindowDimensions();
  const tablet = Math.min(width, height) >= TABLET_MIN;
  return { width, height, tablet, landscape: width > height };
}

/** How many workouts sit side by side on Home: 1 on a phone; on a tablet 2 upright and 3 sideways (tiles), 2 for list rows. */
export function useHomeColumns(layout: 'cards' | 'list' | undefined): number {
  const { tablet, landscape } = useLayout();
  if (!tablet) return 1;
  if (layout === 'list') return 2;
  return landscape ? 3 : 2;
}

/**
 * Tablet only: the extra side space either side of the centred column, for screens that keep a few things
 * full width (the workout page's carousels) and centre the rest. 0 on a phone.
 */
export function useGutter(max = COLUMN_MAX): number {
  const { width, tablet } = useLayout();
  return tablet ? Math.max(0, Math.round((width - max) / 2)) : 0;
}

/** The width a column screen's content gets: the window on a phone, capped at COLUMN_MAX on a tablet. */
export function useColumnWidth(max = COLUMN_MAX): number {
  const { width, tablet } = useLayout();
  return tablet ? Math.min(width, max) : width;
}
