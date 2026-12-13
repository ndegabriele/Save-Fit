import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Animated, { interpolate, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { ActionButton } from '@/components/ui/action-button';
import { Volume2, VolumeOff } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { setIntroMuted } from '@/components/intro/beats';
import { useDemo } from '@/components/intro/demo';
import { KeynoteStage } from '@/components/intro/parts';
import { FindSlide, FollowSlide, MergeSlide, PlayerSlide, ShareSlide, VoiceSlide, WorkoutSlide, type SlideProps } from '@/components/intro/slides';
import { introSound } from '@/lib/feedback';
import { useStore } from '@/lib/store';
import { Column } from '@/components/ui/column';
import { useColumnWidth } from '@/lib/layout';

/**
 * The intro: how a post becomes a workout, in seven short slides. Shown once on first launch and
 * again from Settings → Play intro. Each slide plays its own short scene (motion and sound in step,
 * see components/intro/beats.ts) on the same still stage (KeynoteStage) when it comes on screen,
 * and replays when you come back to it.
 */
const SLIDES: { title: string; body: string; Scene: (p: SlideProps) => React.ReactNode }[] = [
  { title: 'Find a workout you love', body: 'Spot one on Instagram, TikTok, Facebook or YouTube Shorts.', Scene: FindSlide },
  { title: 'Share it to wodstash', body: 'Tap Share on the post and pick wodstash. Or paste the link in Save workout.', Scene: ShareSlide },
  { title: 'It becomes a workout', body: 'Timers, reps, rounds and a clip of every move. All editable.', Scene: WorkoutSlide },
  { title: 'Press play, follow along', body: 'Watch the move, or swipe to the big timer. Your coach counts you in.', Scene: PlayerSlide },
  { title: 'Just say next', body: 'Turn on Voice commands in Settings, then say play, pause, next or previous mid-workout.', Scene: VoiceSlide },
  { title: 'Mix and match coaches', body: 'Merge a warm-up, a circuit and a stretch into one session.', Scene: MergeSlide },
  { title: 'Support the creators', body: 'Every workout keeps its coach. Tap their name to follow them.', Scene: FollowSlide },
];

export default function Intro() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // A page is the screen's width on a phone; on a tablet the slides sit in a centred column.
  const W = useColumnWidth();
  const setIntroSeen = useStore((s) => s.setIntroSeen);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const x = useSharedValue(0);
  const [index, setIndex] = useState(0);
  const shown = useSharedValue(0);
  const demo = useDemo();
  const [stage, setStage] = useState<{ w: number; h: number } | null>(null);
  // Pages are as tall as the pager (a horizontal scroll view doesn't stretch its pages on every platform).
  const [pageH, setPageH] = useState(0);
  // Every caption gets the height of the tallest one, so the stage (and the phone in it) is the same
  // size on every slide, whatever the text size setting.
  const [capH, setCapH] = useState(0);
  const onCaption = useCallback((hh: number) => setCapH((m) => Math.max(m, Math.ceil(hh))), []);
  const [muted, setMuted] = useState(false);
  // Hold the first scene a moment so the screen's own entrance finishes and the sounds are loaded.
  const [ready, setReady] = useState(false);
  const last = index === SLIDES.length - 1;

  useEffect(() => {
    introSound.preload();
    setIntroMuted(false);
    const t = setTimeout(() => setReady(true), 450);
    return () => {
      clearTimeout(t);
      introSound.stop();
    };
  }, []);

  const onScroll = useAnimatedScrollHandler((e) => {
    x.value = e.contentOffset.x;
    // A slide starts as soon as it is more than half on screen, while the page is still settling.
    // Only cross to the JS thread when the page actually changes, not on every frame.
    const i = Math.max(0, Math.min(SLIDES.length - 1, Math.round(e.contentOffset.x / W)));
    if (i !== shown.value) {
      shown.value = i;
      scheduleOnRN(setIndex, i);
    }
  });

  const close = useCallback(() => {
    introSound.stop();
    setIntroSeen();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router, setIntroSeen]);

  const next = () => {
    if (last) return close();
    scrollRef.current?.scrollTo({ x: (index + 1) * W, animated: true });
  };

  const measure = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (!stage || stage.w !== width || stage.h !== height) setStage({ w: width, h: height });
  };

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <Column>
      <View className="h-12 flex-row items-center justify-between px-5">
        <RoundButton
          icon={muted ? VolumeOff : Volume2}
          tone="ghost"
          label={muted ? 'Sound on' : 'Sound off'}
          onPress={() => {
            setIntroMuted(!muted);
            setMuted(!muted);
          }}
        />
        <SkipButton x={x} W={W} onPress={close} />
      </View>

      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        className="flex-1"
        onLayout={(e) => setPageH(e.nativeEvent.layout.height)}
      >
        {SLIDES.map((s, i) => (
          <View key={s.title} style={{ width: W, height: pageH }}>
            <View className="mx-5 flex-1 overflow-hidden rounded-[32px] border border-border" onLayout={i === 0 ? measure : undefined}>
              {stage ? <KeynoteStage w={stage.w} h={stage.h} /> : null}
              {stage && demo && capH ? <s.Scene active={ready && index === i} w={stage.w} h={stage.h} demo={demo} /> : null}
            </View>
            <Caption title={s.title} body={s.body} i={i} x={x} W={W} minHeight={capH} onHeight={onCaption} />
          </View>
        ))}
      </Animated.ScrollView>

      <View className="gap-4 px-5 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }}>
        <Dots x={x} W={W} />
        <ActionButton label={last ? 'Get started' : 'Next'} onPress={next} />
      </View>
      </Column>
    </View>
  );
}

/**
 * Title and line under each stage, kept short so the phone above gets the room (Nick, 2026-12-04).
 * They trail the page a little as it slides (depth), and fade at the edges.
 */
function Caption({
  title,
  body,
  i,
  x,
  W,
  minHeight,
  onHeight,
}: {
  title: string;
  body: string;
  i: number;
  x: SharedValue<number>;
  W: number;
  minHeight: number;
  onHeight: (h: number) => void;
}) {
  const a = useAnimatedStyle(() => {
    const d = (x.value - i * W) / W; // -1..1 around this page
    return {
      opacity: interpolate(Math.abs(d), [0, 0.6], [1, 0], 'clamp'),
      transform: [{ translateX: d * W * 0.35 }],
    };
  });
  return (
    <Animated.View style={[{ minHeight }, a]}>
      <View className="gap-2 px-5 pt-5" onLayout={(e) => onHeight(e.nativeEvent.layout.height)}>
        <AppText variant="display" className="text-[28px] leading-[32px]" numberOfLines={2}>
          {title}
        </AppText>
        <AppText variant="body" className="text-muted">
          {body}
        </AppText>
      </View>
    </Animated.View>
  );
}

/** Where you are: the current dot stretches into a lime bar, following your finger. */
function Dots({ x, W }: { x: SharedValue<number>; W: number }) {
  return (
    <View className="flex-row items-center justify-center gap-2" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {SLIDES.map((s, i) => (
        <Dot key={s.title} i={i} x={x} W={W} />
      ))}
    </View>
  );
}

function Dot({ i, x, W }: { i: number; x: SharedValue<number>; W: number }) {
  const a = useAnimatedStyle(() => {
    const near = interpolate(Math.abs(x.value / W - i), [0, 1], [1, 0], 'clamp');
    return { width: 8 + 24 * near, opacity: 0.35 + 0.65 * near };
  });
  const fill = useAnimatedStyle(() => ({ opacity: interpolate(Math.abs(x.value / W - i), [0, 1], [1, 0], 'clamp') }));
  return (
    <Animated.View className="h-2 overflow-hidden rounded-full bg-foreground" style={a}>
      <Animated.View className="absolute inset-0 rounded-full bg-accent" style={fill} />
    </Animated.View>
  );
}

/** Skip, which steps aside on the last slide (its button already says Get started). */
function SkipButton({ x, W, onPress }: { x: SharedValue<number>; W: number; onPress: () => void }) {
  const lastX = (SLIDES.length - 1) * W;
  const a = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [lastX - W * 0.5, lastX], [1, 0], 'clamp') }));
  return (
    <Animated.View style={a}>
      <Tappable onPress={onPress} accessibilityLabel="Skip the intro" hitSlop={8}>
        <View className="h-11 justify-center px-4">
          <AppText variant="headline">Skip</AppText>
        </View>
      </Tappable>
    </Animated.View>
  );
}
