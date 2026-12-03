import { useEventListener } from 'expo';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoThumbnail } from 'expo-video';
import { Button, Input, TextField } from 'heroui-native';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { X } from '@/components/ui/icons';
import { ModalHeader } from '@/components/ui/modal-header';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { AppText } from '@/components/ui/text';
import { StreamPlayer, type StreamPlayerHandle } from '@/components/workout/stream-player';
import { streamSource, type StreamClip, type StreamCommand, type StreamMessage, type StreamSource } from '@/lib/stream';

/** "0:07.4" */
const fmt = (t: number) => {
  const tenths = Math.round(Math.max(0, t) * 10);
  const m = Math.floor(tenths / 600);
  return `${m}:${((tenths - m * 600) / 10).toFixed(1).padStart(4, '0')}`;
};

const HOW: Record<string, string> = {
  url: 'plain video address (our own player can stream it too)',
  blob: 'the page streams it itself (only the page can play it)',
  none: 'no video address yet',
  official: 'official player',
};

type Status = { ready: boolean; how: string | null; url: string | null; t: number; d: number; paused: boolean };
const EMPTY: Status = { ready: false, how: null, url: null, t: 0, d: 0, paused: true };

/**
 * Test bench for streaming a post from its own page instead of our server (plan: "Stream, don't store").
 * Paste a link, play it, set a clip and loop it with our own buttons, try taking stills, then copy the
 * results. Temporary: reached from Settings → Testing.
 */
export default function StreamTestScreen() {
  const router = useRouter();
  const player = useRef<StreamPlayerHandle>(null);
  const [text, setText] = useState('');
  const [source, setSource] = useState<StreamSource | null>(null);
  const [status, setStatus] = useState<Status>(EMPTY);
  const [clip, setClip] = useState<StreamClip | null>(null);
  const [loop, setLoop] = useState(false);
  const [muted, setMuted] = useState(true);
  const [fill, setFill] = useState(false);
  const [fast, setFast] = useState(false);
  const [still, setStill] = useState<string | null>(null);
  const [native, setNative] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const played = useRef(false);
  const add = (line: string) => setLog((l) => [`${new Date().toLocaleTimeString([], { hour12: false })}  ${line}`, ...l].slice(0, 60));
  const send = (c: StreamCommand) => player.current?.send(c);

  const load = (value: string) => {
    const s = streamSource(value);
    if (!s) return add('No link found in that text');
    setSource(s);
    played.current = false;
    setStatus(EMPTY);
    setClip(null);
    setLoop(false);
    setMuted(true);
    setFill(false);
    setFast(false);
    setStill(null);
    setNative(false);
    add(`Loading ${s.platform} through ${s.driver === 'generic' ? 'its own page' : 'its official player'}`);
  };

  const onMessage = (m: StreamMessage) => {
    if (m.type === 'time') return setStatus((s) => ({ ...s, t: m.t, d: m.d || s.d, paused: m.paused }));
    if (m.type === 'ready') {
      setStatus((s) => ({ ...s, ready: true, how: m.src, url: m.url ?? s.url, d: m.d || s.d }));
      return add(`Ready: ${HOW[m.src] ?? m.src}${m.d ? `, ${fmt(m.d)} long` : ''}${m.w ? `, ${m.w}×${m.h}` : ''}`);
    }
    if (m.type === 'event') {
      // Every loop seeks, waits and plays again: only the first 'playing' is news.
      if (m.name === 'seeked' || m.name === 'waiting' || (m.name === 'playing' && played.current)) return;
      if (m.name === 'playing') played.current = true;
      return add(`Video: ${m.name}${m.t != null ? ` at ${fmt(m.t)}` : ''}`);
    }
    if (m.type === 'still') {
      setStill(m.data);
      return add(`Still taken from the page at ${fmt(m.t)}`);
    }
    add(m.type === 'error' ? `Problem: ${m.message}` : m.message);
  };

  const setStart = () => {
    const next = { start: status.t, end: clip && clip.end > status.t + 0.5 ? clip.end : Math.min(status.d || status.t + 3, status.t + 3) };
    setClip(next);
    if (loop) send({ type: 'clip', clip: next, loop: true });
  };
  const setEnd = () => {
    if (!clip || status.t <= clip.start + 0.5) return add('Set the start first, then play past it');
    const next = { ...clip, end: status.t };
    setClip(next);
    if (loop) send({ type: 'clip', clip: next, loop: true });
  };
  const toggleLoop = () => {
    const on = !loop;
    setLoop(on);
    send({ type: 'clip', clip: on ? clip : null, loop: on });
    if (on) send({ type: 'play' });
  };

  const copy = async () => {
    const summary = [
      `Link: ${text.trim()}`,
      `Played as: ${source ? `${source.platform}, ${source.driver}` : 'nothing loaded'}`,
      `State: ${status.ready ? 'ready' : 'not ready'}, ${HOW[status.how ?? 'none']}, ${fmt(status.t)} of ${status.d ? fmt(status.d) : 'unknown'}`,
      `Clip: ${clip ? `${fmt(clip.start)} to ${fmt(clip.end)}` : 'none'}`,
      `Still from page: ${still ? 'yes' : 'no'}`,
      '',
      ...[...log].reverse(),
    ].join('\n');
    await Clipboard.setStringAsync(summary);
    add('Results copied');
  };

  const generic = source?.driver === 'generic';

  return (
    <Screen top={false} className="pt-8">
      <ModalHeader title="Streaming test" caption="Plays the post from its own page. Nothing is downloaded." action={<RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />} />
      <ScrollView contentContainerClassName="gap-6 px-5 pt-3" contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <View className="gap-3">
          <TextField>
            <Input value={text} onChangeText={setText} placeholder="Paste a reel, TikTok or YouTube link" autoCapitalize="none" autoCorrect={false} keyboardType="url" onSubmitEditing={() => load(text)} />
          </TextField>
          <View className="flex-row gap-2">
            <Button
              className="flex-1"
              variant="secondary"
              onPress={async () => {
                const pasted = await Clipboard.getStringAsync();
                setText(pasted);
                load(pasted);
              }}
            >
              <Button.Label>Paste and load</Button.Label>
            </Button>
            <Button className="flex-1" variant="tertiary" onPress={() => load(text)} isDisabled={!text.trim()}>
              <Button.Label>Load</Button.Label>
            </Button>
          </View>
        </View>

        <View className="overflow-hidden rounded-3xl bg-black" style={{ height: 460 }}>
          {source ? (
            <StreamPlayer ref={player} source={source} onMessage={onMessage} />
          ) : (
            <View className="flex-1 items-center justify-center px-8">
              <AppText variant="body" className="text-center text-white/70">
                Paste a link. If nothing plays after a few seconds, tap the video in the page once.
              </AppText>
            </View>
          )}
        </View>

        <AppText variant="label" className="text-center">
          {status.ready ? 'Ready' : source ? 'Loading…' : 'Nothing loaded'} · {fmt(status.t)} / {status.d ? fmt(status.d) : '–'} · {status.paused ? 'paused' : 'playing'}
        </AppText>

        <Section title="Our controls">
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" onPress={() => send({ type: 'play' })} isDisabled={!source}>
              <Button.Label>Play</Button.Label>
            </Button>
            <Button size="sm" variant="secondary" onPress={() => send({ type: 'pause' })} isDisabled={!source}>
              <Button.Label>Pause</Button.Label>
            </Button>
            <Button size="sm" variant="secondary" onPress={() => send({ type: 'seek', t: Math.max(0, status.t - 5) })} isDisabled={!source}>
              <Button.Label>Back 5 s</Button.Label>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={!source}
              onPress={() => {
                send({ type: 'mute', on: !muted });
                setMuted(!muted);
              }}
            >
              <Button.Label>{muted ? 'Sound on' : 'Sound off'}</Button.Label>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={!source || source.driver === 'tiktok'}
              onPress={() => {
                send({ type: 'rate', r: fast ? 1 : 2 });
                setFast(!fast);
              }}
            >
              <Button.Label>{fast ? 'Normal speed' : 'Double speed'}</Button.Label>
            </Button>
            {generic ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => {
                  send({ type: 'fill', on: !fill });
                  setFill(!fill);
                }}
              >
                <Button.Label>{fill ? 'Show whole page' : 'Video only'}</Button.Label>
              </Button>
            ) : null}
          </View>
        </Section>

        <Section title="Clip" right={<AppText variant="label">{clip ? `${fmt(clip.start)} – ${fmt(clip.end)}` : 'Not set'}</AppText>}>
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" variant="secondary" onPress={setStart} isDisabled={!status.ready}>
              <Button.Label>Start here</Button.Label>
            </Button>
            <Button size="sm" variant="secondary" onPress={setEnd} isDisabled={!clip}>
              <Button.Label>End here</Button.Label>
            </Button>
            <Button size="sm" variant={loop ? 'primary' : 'secondary'} onPress={toggleLoop} isDisabled={!clip}>
              <Button.Label>{loop ? 'Looping clip' : 'Loop clip'}</Button.Label>
            </Button>
          </View>
        </Section>

        <Section title="Stills">
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" variant="secondary" onPress={() => send({ type: 'still' })} isDisabled={!status.ready}>
              <Button.Label>Still from the page</Button.Label>
            </Button>
            {status.url ? (
              <Button size="sm" variant="secondary" onPress={() => setNative(true)} isDisabled={native}>
                <Button.Label>Try our own player</Button.Label>
              </Button>
            ) : null}
          </View>
          {still ? <Image source={{ uri: still }} style={{ width: 152, height: 268, borderRadius: 20 }} contentFit="cover" /> : null}
          {native && status.url ? <NativeStream url={status.url} clip={loop ? clip : null} onLog={add} /> : null}
        </Section>

        <Section
          title="What happened"
          right={
            <Button size="sm" variant="tertiary" onPress={copy}>
              <Button.Label>Copy results</Button.Label>
            </Button>
          }
        >
          <View className="gap-1">
            {log.length ? (
              log.map((line, i) => (
                <AppText key={`${i}-${line}`} variant="caption" selectable>
                  {line}
                </AppText>
              ))
            ) : (
              <AppText variant="caption">Nothing yet.</AppText>
            )}
          </View>
        </Section>
      </ScrollView>
    </Screen>
  );
}

/**
 * The same stream address in our own native player (expo-video): if this plays and makes stills,
 * the app's current player, trimmer film strip and exercise cards can stay exactly as they are.
 */
function NativeStream({ url, clip, onLog }: { url: string; clip: StreamClip | null; onLog: (line: string) => void }) {
  const [thumb, setThumb] = useState<VideoThumbnail | null>(null);
  const player = useVideoPlayer({ uri: url }, (p) => {
    p.muted = true;
    p.loop = true;
    p.timeUpdateEventInterval = 0.05;
    p.play();
  });

  useEventListener(player, 'statusChange', ({ status, error }) => onLog(`Our own player: ${status}${error ? ` (${error.message})` : ''}`));
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (clip && (currentTime >= clip.end - 0.03 || currentTime < clip.start - 0.5)) player.currentTime = clip.start;
  });

  const grab = async () => {
    try {
      const [frame] = await player.generateThumbnailsAsync([player.currentTime], { maxWidth: 360 });
      setThumb(frame ?? null);
      onLog(frame ? 'Our own player made a still' : 'Our own player made no still');
    } catch (e) {
      onLog(`Our own player couldn't make a still: ${(e as Error).message}`);
    }
  };

  return (
    <View className="gap-3">
      <View className="flex-row gap-3">
        <VideoView player={player} style={{ width: 152, height: 268, borderRadius: 20 }} contentFit="cover" nativeControls={false} />
        {thumb ? <Image source={thumb} style={{ width: 152, height: 268, borderRadius: 20 }} contentFit="cover" /> : null}
      </View>
      <Button size="sm" variant="secondary" onPress={grab}>
        <Button.Label>Still from our own player</Button.Label>
      </Button>
    </View>
  );
}
