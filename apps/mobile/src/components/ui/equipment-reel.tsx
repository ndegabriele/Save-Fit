import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { BoldCheck } from '@/components/ui/bold-check';
import { EquipmentIcon } from '@/components/ui/equipment-icon';
import { EQUIPMENT_ICONS } from '@/lib/equipment-icons';
import { EASE_IN_OUT } from '@/lib/motion';

/** Every drawn piece of equipment (not the generic one), in the app's own order. */
const ICONS = Object.keys(EQUIPMENT_ICONS).filter((k) => k !== 'Other');
const ICON_HOLD = 850;
const ICON_SLIDE = 550;

export interface EquipmentReelProps {
  /** The circle's width and height. */
  size: number;
  /** Each equipment icon, and the tick, at this size. */
  iconSize: number;
  /** Ready: the icons fade out and the player's Done tick is drawn on. */
  done: boolean;
  /** One soft ring breathes out behind the circle when it turns ready (the big "Preparing your workout" circle). */
  halo?: boolean;
  /** Already ready when it first shows (a tag on Home): the tick is there at once, no draw-on. */
  settled?: boolean;
}

/**
 * The import at work: a theme-coloured circle with the equipment icons sliding through it, one at a
 * time, that turns into the Done tick when the workout is ready. The one used on "Preparing your
 * workout" and, small, in the Preparing / Ready tags on Home, so both move the same way.
 */
export function EquipmentReel({ size, iconSize, done, halo = false, settled = false }: EquipmentReelProps) {
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const x = useSharedValue(0);
  const tick = useSharedValue(done && settled ? 1 : 0);
  const ring = useSharedValue(0);

  // One icon at a time: it holds, then the strip slides on to the next.
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setIndex((i) => i + 1), ICON_HOLD + ICON_SLIDE);
    return () => clearInterval(t);
  }, [done]);

  useEffect(() => {
    const at = index % ICONS.length;
    if (reduceMotion) {
      x.value = -at * size;
      return;
    }
    // The strip ends with the first icon again, so the loop jumps back to the start unseen.
    const target = at === 0 && index > 0 ? ICONS.length : at;
    x.value = withTiming(-target * size, { duration: ICON_SLIDE, easing: EASE_IN_OUT }, (finished) => {
      if (finished && target === ICONS.length) x.value = 0;
    });
  }, [index, reduceMotion, x, size]);

  // Ready: the icons fade out and the tick is drawn on, left to right, as the done chime plays
  // (the import runner plays it the moment the workout arrives, which is this render), while one
  // soft ring breathes out behind the circle, as on the finish screen.
  useEffect(() => {
    if (!done || tick.value === 1) return;
    if (reduceMotion) {
      tick.value = withTiming(1, { duration: 300, easing: EASE_IN_OUT });
      return;
    }
    tick.value = withTiming(1, { duration: 420, easing: EASE_IN_OUT });
    if (halo) ring.value = withTiming(1, { duration: 1000, easing: EASE_IN_OUT });
  }, [done, reduceMotion, tick, ring, halo]);

  const stripA = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], opacity: 1 - Math.min(1, tick.value * 2) }));
  const wipeA = useAnimatedStyle(() => ({ width: iconSize * (reduceMotion ? 1 : tick.value), opacity: reduceMotion ? tick.value : 1 }));
  const settleA = useAnimatedStyle(() => ({ transform: [{ scale: 0.9 + 0.1 * tick.value }] }));
  const haloA = useAnimatedStyle(() => ({ opacity: 0.35 * 4 * ring.value * (1 - ring.value), transform: [{ scale: 1 + 0.4 * ring.value }] }));

  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      {halo ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2 }, haloA]} className="bg-violet" />
      ) : null}
      <View className="items-center justify-center overflow-hidden rounded-full bg-violet" style={{ width: size, height: size }}>
        {/* Once it's ready the strip has nothing left to show, so a settled tag doesn't draw 30 icons. */}
        {done && settled ? null : (
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0, height: size, flexDirection: 'row' }, stripA]}>
            {[...ICONS, ICONS[0]!].map((name, i) => (
              <View key={`${name}-${i}`} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
                <EquipmentIcon name={name} size={iconSize} color="violet-foreground" />
              </View>
            ))}
          </Animated.View>
        )}
        <Animated.View pointerEvents="none" style={[{ width: iconSize, height: iconSize }, settleA]}>
          <Animated.View style={[{ height: iconSize, overflow: 'hidden' }, wipeA]}>
            <BoldCheck size={iconSize} color="violet-foreground" />
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}
