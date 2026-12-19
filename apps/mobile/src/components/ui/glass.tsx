import { BlurView } from 'expo-blur';
import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Frosted glass for small things sitting on a picture or video (tags, icon chips, the coach circle):
 * blurs what's behind, a dark wash so white or coloured text reads, and a hairline edge. Round shapes only (pills, chips, circles); give it the size and padding in `className`.
 */
const LIFT = { zIndex: 0 } as const;
const BACK = { zIndex: -1 } as const;
// Every glass shape here is round; the blur takes the radius itself so it can't poke out of the corners.
const BEHIND = [StyleSheet.absoluteFill, BACK, { borderRadius: 999 }];

export function Glass({ className, style, children }: { className?: string; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return (
    // The glass layers sit behind the content (zIndex -1 inside the chip's own stack), so text and icons stay on top on web too.
    <View className={cn('overflow-hidden rounded-full border border-white/20', className)} style={[LIFT, style]}>
      <BlurView intensity={30} tint="dark" style={BEHIND} />
      <View className="absolute inset-0 rounded-full bg-black/30" style={BACK} />
      {children}
    </View>
  );
}
