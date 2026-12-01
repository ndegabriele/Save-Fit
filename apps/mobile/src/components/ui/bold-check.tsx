import Svg, { Polyline } from 'react-native-svg';
import { useColor } from '@/lib/theme';

/**
 * The player's "Done" tick, drawn as thick as the bars of the filled Pause icon so the two main
 * buttons carry the same weight. Phosphor's heaviest outline tick ("bold") is too thin at this size,
 * and its "fill" tick sits inside a square, so this one is drawn here on the same 256 grid.
 */
export function BoldCheck({ size = 24, color = 'foreground' }: { size?: number; color?: string }) {
  const token = useColor(color.startsWith('#') ? 'foreground' : color);
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Polyline
        points="34,138 98,202 222,62"
        fill="none"
        stroke={color.startsWith('#') ? color : token}
        strokeWidth={60}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
