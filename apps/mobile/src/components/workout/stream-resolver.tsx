import { Button } from 'heroui-native';
import { useEffect, useMemo } from 'react';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { StreamPlayer } from '@/components/workout/stream-player';
import { streamSource, type StreamMessage } from '@/lib/stream';
import { useStreamAddresses, useStreamFinding } from '@/lib/stream-video';
import type { Workout } from '@/lib/types';

/** Longest wait for a post's page to give up its video before the workout page offers to try again. */
const GIVE_UP_MS = 30_000;

/**
 * Finds the video of each streamed post a workout page asks for (see lib/stream-video): the post's
 * own page loads out of sight and our driver hands over the address its video plays from. One post at
 * a time. When the site wants the person (its cookie question, a tap), the page comes up in a sheet
 * so they can answer, and goes away as soon as the video is found. Mounted once, behind the screens.
 */
export function StreamResolver() {
  const posts = useStreamAddresses((s) => s.posts);
  const entries = Object.entries(posts);
  const current = entries.find(([, f]) => f.state === 'ask') ?? entries.find(([, f]) => f.state === 'finding');
  if (!current) return null;
  const [post, finding] = current;
  return <Finder key={post} post={post} asking={finding.state === 'ask'} />;
}

function Finder({ post, asking }: { post: string; asking: boolean }) {
  const insets = useSafeAreaInsets();
  const source = useMemo(() => streamSource(post), [post]);

  useEffect(() => {
    if (asking) return;
    const timer = setTimeout(() => useStreamAddresses.getState().fail(post, 'The post’s page didn’t show its video in time.'), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [post, asking]);

  useEffect(() => {
    if (!source || source.driver !== 'generic') useStreamAddresses.getState().fail(post, 'This link has no page to stream from.');
  }, [post, source]);

  const onMessage = (m: StreamMessage) => {
    const { found, ask, fail } = useStreamAddresses.getState();
    if (m.type === 'ready' && m.src === 'url' && m.url) found(post, m.url);
    else if (m.type === 'ready' && m.src === 'blob') fail(post, 'This site only plays the video inside its own page.');
    else if ((m.type === 'consent' && m.showing) || m.type === 'needs-tap') ask(post);
    else if (m.type === 'page' && /\/(accounts\/login|challenge)/.test(m.url)) ask(post);
  };

  if (!source || source.driver !== 'generic') return null;
  const player = <StreamPlayer source={source} onMessage={onMessage} />;

  if (asking) {
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => useStreamAddresses.getState().fail(post, 'Closed before the video was found.')}>
        <View className="flex-1 bg-background" style={{ paddingBottom: insets.bottom }}>
          <View className="flex-row items-center gap-3 px-5 pb-3 pt-5">
            <View className="flex-1 gap-1">
              <AppText variant="headline">The post needs you once</AppText>
              <AppText variant="caption">Answer its question or tap its video. This closes by itself when the video starts.</AppText>
            </View>
            <RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => useStreamAddresses.getState().fail(post, 'Closed before the video was found.')} />
          </View>
          <View className="flex-1 overflow-hidden">{player}</View>
        </View>
      </Modal>
    );
  }

  // Out of sight behind the screens, but laid out like a phone screen so the page plays as usual.
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: 360, height: 640, opacity: 0.01 }}>
      {player}
    </View>
  );
}

/**
 * One line on a streamed workout's page while its video is being found, or when it couldn't be,
 * with a way to try again. Nothing once the video plays.
 */
export function StreamNotice({ workout }: { workout: Workout | undefined }) {
  const state = useStreamFinding(workout);
  if (!state) return null;
  const { post, finding } = state;
  const text =
    finding.state === 'failed'
      ? `Couldn’t find the video in the original post. ${finding.error ?? ''}`.trim()
      : finding.state === 'ask'
        ? 'The original post needs you once: answer it in the sheet.'
        : 'Finding the video in the original post…';
  return (
    <View className="flex-row items-center gap-3 rounded-[22px] bg-surface p-4 shadow-surface">
      <AppText variant="caption" className="flex-1">
        {text}
      </AppText>
      {finding.state === 'failed' ? (
        <Button size="sm" variant="secondary" onPress={() => useStreamAddresses.getState().retry(post)}>
          <Button.Label>Try again</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
