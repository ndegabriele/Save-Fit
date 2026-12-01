import Svg, { Path } from 'react-native-svg';
import { useColor } from '@/lib/theme';

/**
 * The player's "Done" tick, drawn to match the bars of the filled Pause icon: as thick, with the same
 * 16-unit corner radius on Phosphor's 256 grid. Phosphor's heaviest outline tick ("bold") is too thin
 * at this size and its "fill" tick sits inside a square, so this outline is drawn here: a 60-wide
 * stroke along 28,132 → 98,202 → 228,56 with every corner rounded.
 */
const TICK =
  'M18.1,141.9 A16,16 0 0 0 18.1,164.5 L87.3,233.7 A16,16 0 0 0 110.5,233.0 L239.8,87.9 A16,16 0 0 0 238.5,65.3 ' +
  'L217.5,46.7 A16,16 0 0 0 195.0,48.0 L108.0,145.6 A16,16 0 0 1 84.7,146.3 L60.5,122.1 A16,16 0 0 0 37.9,122.1 Z';

export function BoldCheck({ size = 24, color = 'foreground' }: { size?: number; color?: string }) {
  const token = useColor(color.startsWith('#') ? 'foreground' : color);
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path d={TICK} fill={color.startsWith('#') ? color : token} />
    </Svg>
  );
}
