import { Button } from 'heroui-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { StreamPlayer, type StreamPlayerHandle } from '@/components/workout/stream-player';
import { postFromTexts } from '@/lib/post-data';
import { OLD_SAFARI, readFacebook, readInstagramEmbed } from '@/lib/post-info';
import { instagramCode, instagramPageUrl, postPlatform, streamSource, type StreamMessage } from '@/lib/stream';
import { shortPost, streamLog, useResolverHost, useStreamAddresses, useStreamFinding } from '@/lib/stream-video';
import type { Workout } from '@/lib/types';

/** Longest wait for one load of a post's page to give up its video (it's loaded twice before giving up). */
const GIVE_UP_MS = 30_000;

/**
 * Finds the video of each streamed post a screen or tile asks for (see lib/stream-video): the post's
 * own page loads in the background and our driver hands over the address its video plays from, for
 * our own player. One post at a time, what a screen needs before what a tile wants. Nothing pops up by
 * itself: when the site wants the person (a tap, a login), the workout page offers to open the post,
 * and only then does it come up in a sheet. A carousel's page is read for every video's address instead
 * of waiting on the first one it plays. Mounted at the root under the screens, and again inside the
 * player (`host`): iOS takes the screens under a full-screen modal out of the window, and a page's
 * video stops there.
 */
export function StreamResolver({ host = 'root' }: { host?: string }) {
  const inUse = useResolverHost((s) => s.hosts[s.hosts.length - 1] === host);
  useEffect(() => {
    const { push, pop } = useResolverHost.getState();
    push(host);
    return () => pop(host);
  }, [host]);
  const posts = useStreamAddresses((s) => s.posts);
  if (!inUse) return null;
  const entries = Object.entries(posts);
  const current =
    entries.find(([, f]) => f.state === 'ask' && f.show) ??
    entries.find(([, f]) => f.state === 'finding' && !f.quiet) ??
    entries.find(([, f]) => f.state === 'finding');
  if (!current) return null;
  const [post, finding] = current;
  // A new key for each try loads the page afresh.
  return (
    <Finder
      key={`${post}#${finding.tries ?? 1}${finding.carousel ? '#carousel' : ''}${finding.pageOnly ? '#page' : ''}`}
      post={post}
      asking={finding.state === 'ask'}
      carousel={!!finding.carousel}
      tries={finding.tries ?? 1}
      pageOnly={!!finding.pageOnly}
    />
  );
}

/**
 * An Instagram post is found the way Instagram lets other sites show it, before its own page is ever
 * loaded: its public embed page, read by the phone (no page at all), then that embed page in the
 * background, and only on the last try the post's own page, which shows a login form to people who
 * aren't signed in once Instagram has seen many views from their connection.
 */
function Finder({ post, asking, carousel, tries, pageOnly }: { post: string; asking: boolean; carousel: boolean; tries: number; pageOnly: boolean }) {
  const insets = useSafeAreaInsets();
  const code = instagramCode(post);
  const embedFirst = !!code && tries === 1 && !asking;
  // A Facebook post's pages name its video's address when the phone reads them: no page needs to load.
  const facebookFirst = !code && postPlatform(post) === 'facebook' && tries === 1 && !asking && !pageOnly;
  /** The phone's read of the embed page came back with no video: now a page loads. */
  const [loadPage, setLoadPage] = useState(!embedFirst && !facebookFirst);
  const source = useMemo(() => {
    const s = streamSource(post);
    // Before the last try, Instagram's embed page plays the video: no "Continue on web", no login form.
    // A carousel's videos are read from the post's own page data, which the embed page doesn't carry.
    if (code && s?.platform === 'instagram' && tries < 2 && !carousel) return { ...s, url: instagramPageUrl(code, 'embed') };
    return s;
  }, [post, code, tries, carousel]);
  const page = useRef<StreamPlayerHandle>(null);
  /** A carousel's first video, should its page play one before its data comes. */
  const first = useRef<string | null>(null);
  const triedEmbed = useRef(false);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  /**
   * The post's page asks for a login (Instagram stops showing posts to people who aren't signed in after
   * a number of views). Its embed page, which Instagram serves to other sites without a login, may still
   * name the video, or a carousel's videos. Only when it doesn't is the person asked.
   */
  const fromEmbed = async () => {
    // Already read before any page loaded: a login form on the embed page means the post's page is next.
    if (triedEmbed.current) {
      if (tries < 2) useStreamAddresses.getState().again(post, 'Instagram showed a login form.');
      else useStreamAddresses.getState().ask(post);
      return;
    }
    triedEmbed.current = true;
    const code = instagramCode(post)?.code;
    const { data, line } = code ? await readInstagramEmbed(code) : { data: null, line: 'not an Instagram post' };
    if (!live.current) return;
    streamLog(`${shortPost(post)}: the page asks for a login; its embed page, read by the phone: ${line}`);
    const { found, ask } = useStreamAddresses.getState();
    const items = data?.items?.map((i) => (i.kind === 'video' ? (i.video ?? null) : null));
    const video = items ? items.find((a): a is string => !!a) : data?.video;
    if (video) return found(post, video, items);
    ask(post);
  };

  useEffect(() => {
    if (!embedFirst) return;
    triedEmbed.current = true;
    // A carousel asks as an older iPhone: Instagram then names its videos in H.264, which our player opens.
    void readInstagramEmbed(code!.code, carousel ? OLD_SAFARI : undefined).then(({ data, line }) => {
      if (!live.current) return;
      streamLog(`${shortPost(post)}: its embed page, read by the phone before loading any page: ${line}`);
      const items = data?.items?.map((i) => (i.kind === 'video' ? (i.video ?? null) : null));
      const video = items ? items.find((a): a is string => !!a) : data?.video;
      if (video) return useStreamAddresses.getState().found(post, video, items);
      setLoadPage(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!facebookFirst) return;
    void readFacebook(post).then(({ data, line }) => {
      if (!live.current) return;
      streamLog(`${shortPost(post)}: Facebook, read by the phone before loading any page: ${line}`);
      if (data?.video) return useStreamAddresses.getState().found(post, data.video);
      setLoadPage(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (asking || !loadPage) return;
    const timer = setTimeout(() => {
      const { found, again } = useStreamAddresses.getState();
      // A carousel whose data never came still plays its first video.
      if (carousel && first.current) {
        streamLog(`${shortPost(post)}: the page didn’t say where its other videos are; playing its first one`);
        found(post, first.current);
      } else again(post, 'The post’s page didn’t show its video in time.');
    }, GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [post, asking, carousel, loadPage]);

  useEffect(() => {
    if (!source || source.driver !== 'generic') useStreamAddresses.getState().fail(post, 'This link has no page to stream from.');
  }, [post, source]);

  const onMessage = (m: StreamMessage) => {
    const { found, ask, again } = useStreamAddresses.getState();
    if (carousel) {
      // Every video's address is in the page's data: the page itself needn't play anything.
      if (m.type === 'data') {
        const items = postFromTexts(m.texts, instagramCode(post)?.code ?? null)?.items?.map((i) => (i.kind === 'video' ? (i.video ?? null) : null));
        const video = items?.find((a): a is string => !!a);
        if (!items || !video) return;
        page.current?.send({ type: 'hold' });
        return found(post, video, items);
      }
      if (m.type === 'ready' && m.src === 'url' && m.url) {
        first.current ??= m.url;
        return;
      }
      if (m.type === 'needs-tap') return;
    }
    // What the page did, for the log on the Dev save workout screen.
    if (m.type === 'log' || m.type === 'error') streamLog(`${shortPost(post)}: ${m.message}`);
    else if (m.type === 'page') streamLog(`${shortPost(post)}: the page went to ${shortPost(m.url).slice(0, 80)}`);
    else if (m.type === 'login') streamLog(`${shortPost(post)}: the page shows a login form`);
    else if (m.type === 'consent' && m.showing) streamLog(`${shortPost(post)}: the site is asking about cookies`);
    else if (m.type === 'needs-tap') streamLog(`${shortPost(post)}: the video won’t start without a tap`);
    else if (m.type === 'ready' && m.src !== 'url') streamLog(`${shortPost(post)}: the video plays from ${m.src === 'blob' ? 'inside the page only' : 'nowhere we can use'}`);

    if (m.type === 'ready' && m.src === 'url' && m.url) found(post, m.url);
    else if (m.type === 'ready' && m.src === 'blob') again(post, 'This site only plays the video inside its own page.');
    // Instagram's embed page wouldn't start by itself: its post page, which usually does, before asking the person.
    else if (m.type === 'needs-tap' && code && tries < 2 && !asking) again(post, 'Its embed page wouldn’t start the video by itself.');
    else if ((m.type === 'consent' && m.showing) || m.type === 'needs-tap') ask(post);
    else if (m.type === 'login' || (m.type === 'page' && /\/(accounts\/login|challenge)/.test(m.url))) void fromEmbed();
  };

  if (!source || source.driver !== 'generic' || !loadPage) return null;
  const player = <StreamPlayer ref={page} source={source} onMessage={onMessage} read={carousel} />;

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

  // Under the screens, laid out like a phone screen so the page plays as usual.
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
        ? finding.show
          ? 'Tap the video in the post to start it.'
          : 'The original post wants a tap from you before its video plays.'
        : (finding.tries ?? 1) > 1
          ? 'Still finding the video: loading the original post again…'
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
      ) : finding.state === 'ask' && !finding.show ? (
        <Button size="sm" variant="secondary" onPress={() => useStreamAddresses.getState().show(post)}>
          <Button.Label>Open the post</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
