import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Button, cn, Input, ListGroup, Slider, Tabs, TextField, Label, Description, useToast } from 'heroui-native';
import { Check, Heart, KeyRound, Play, Microphone, Moon, Palette, RefreshCw, Server, ShieldCheck, Timer, Trash2, UserSound, Vibrate, Video, Volume2 } from '@/components/ui/icons';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import type { AppIcon } from '@/components/ui/icons';
import { Section } from '@/components/ui/section';
import { AccountRow } from '@/components/account/account-row';
import { SwitchRow } from '@/components/ui/switch-row';
import { NavRow } from '@/components/ui/nav-row';
import { Screen } from '@/components/ui/screen';
import { Stepper } from '@/components/ui/stepper';
import { AppText } from '@/components/ui/text';
import { maskKey, setAiKey, useAiKey } from '@/lib/ai-key';
import { apiUrl, checkAiKey, ping, serverHasOwnKey } from '@/lib/api';
import { COACHES, play, preloadAudio, preview as previewAudio } from '@/lib/feedback';
import { IS_EXPO_GO } from '@/lib/share-intent';
import { PALETTES, type Palette as PaletteId } from '@/lib/palettes';
import { useStore, type Settings } from '@/lib/store';
import { Tappable } from '@/components/ui/tappable';
import { requestVoicePermission, voiceCommandsAvailable } from '@/lib/voice-commands';
import { connectHealth, healthApp, HEALTH_NAME } from '@/lib/health';

export default function SettingsScreen() {
  const router = useRouter();
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const { toast } = useToast();
  const [server, setServer] = useState(settings.apiUrl || apiUrl());
  const [testing, setTesting] = useState(false);

  const testServer = async () => {
    setTesting(true);
    const ok = await ping(server);
    setTesting(false);
    if (ok) setSettings({ apiUrl: server.trim() });
    toast.show({
      variant: ok ? 'success' : 'danger',
      label: ok ? 'Connected' : 'Can’t reach the server',
      description: ok ? 'New links will be processed by this server.' : 'Check the address and that your phone is on the same network.',
    });
  };

  const toggle = (key: keyof Pick<Settings, 'haptics' | 'showVideo' | 'shareImports'>, icon: AppIcon, title: string, description: string) => (
    <SwitchRow icon={icon} title={title} description={description} value={settings[key]} onChange={(v) => setSettings({ [key]: v })} />
  );

  return (
    <Screen>
      <ScrollView contentContainerClassName="gap-6 px-5 pb-36 pt-4" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive">
        <AppText variant="hero">Settings</AppText>

        <AccountRow />

        <Section title="During workouts">
          <View className="gap-3">
            <FieldLabel icon={Timer} label="Get-ready countdown before timed moves" />
            <Stepper label="seconds" value={settings.countdownSec} min={0} max={15} onChange={(v) => setSettings({ countdownSec: v })} />
          </View>
          <AudioControl
            icon={Volume2}
            title="Sound effects"
            description="Electronic bleeps for the last 5 seconds, a boop on each move"
            enabled={settings.sfx}
            volume={settings.sfxVolume}
            onEnabled={(sfx) => {
              setSettings({ sfx });
              if (sfx) play('go');
            }}
            onVolume={(sfxVolume) => setSettings({ sfxVolume })}
            preview={() => play('tick')}
          />
          <AudioControl
            icon={UserSound}
            title="Coach voice"
            description="Before a move: ready, set, then the beep is go. As a move ends: 5 to 1."
            enabled={settings.voice}
            volume={settings.voiceVolume}
            onEnabled={(voice) => {
              setSettings({ voice });
              if (voice) previewAudio.voice();
            }}
            onVolume={(voiceVolume) => setSettings({ voiceVolume })}
            preview={previewAudio.voice}
          >
            <Tabs
              value={settings.coach}
              onValueChange={(coach) => {
                setSettings({ coach: coach as Settings['coach'] });
                preloadAudio();
                previewAudio.voice();
              }}
            >
              <Tabs.List className="w-full">
                <Tabs.Indicator />
                {COACHES.map((c) => (
                  <Tabs.Trigger key={c.id} value={c.id} className="flex-1">
                    <Tabs.Label>{c.name}</Tabs.Label>
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
            </Tabs>
          </AudioControl>
          <ListGroup>
            {toggle('haptics', Vibrate, 'Haptics', 'Taps you feel on each transition')}
            {toggle('showVideo', Video, 'Coach video', 'Loop the coach’s clip for each move when available')}
            <VoiceCommandsRow on={settings.voiceCommands} onChange={(voiceCommands) => setSettings({ voiceCommands })} />
            <HealthRow on={settings.health} onChange={(health) => setSettings({ health })} />
          </ListGroup>
        </Section>

        <Section title="Appearance">
          <FieldLabel icon={Palette} label="Colour theme" />
          <ThemePicker value={settings.palette ?? 'default'} onChange={(palette) => setSettings({ palette })} />
          <FieldLabel icon={Moon} label="Light or dark" className="pt-2" />
          <Tabs value={settings.theme} onValueChange={(v) => setSettings({ theme: v as Settings['theme'] })}>
            <Tabs.List className="w-full">
              <Tabs.Indicator />
              {(['system', 'light', 'dark'] as const).map((t) => (
                <Tabs.Trigger key={t} value={t} className="flex-1">
                  <Tabs.Label className="capitalize">{t}</Tabs.Label>
                </Tabs.Trigger>
              ))}
            </Tabs.List>
          </Tabs>
        </Section>

        <Section title="Privacy">
          <ListGroup>
            {toggle(
              'shareImports',
              ShieldCheck,
              'Help improve imports',
              'Send the workouts you import and your fixes, without your name or account, to help Save Fit read videos better. No personal data is stored, and your videos are never shared.',
            )}
          </ListGroup>
        </Section>

        <AiAccount />

        <Section title="Server">
          <TextField>
            <Label>Server address</Label>
            <Input value={server} onChangeText={setServer} placeholder="http://192.168.1.20:8787" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            <Description>The Save Fit server downloads the video and asks Claude to structure it.</Description>
          </TextField>
          <Button variant="secondary" onPress={testServer} isDisabled={testing || !server.trim()}>
            <Icon icon={Server} size={20} />
            <Button.Label>{testing ? 'Testing…' : 'Test & save'}</Button.Label>
          </Button>
        </Section>

        <Section title="Help">
          <ListGroup>
            <NavRow icon={Play} title="Play intro" description="How saving a workout works, in six slides" onPress={() => router.push('/intro')} />
          </ListGroup>
        </Section>

        <Section title="Library">
          <Button
            variant="tertiary"
            onPress={() => {
              const added = useStore.getState().addMissingSamples();
              toast.show({ variant: added ? 'success' : 'default', label: added ? `${added === 1 ? 'Sample workout' : 'Sample workouts'} added` : 'The samples are already in your library' });
            }}
          >
            <Icon icon={RefreshCw} size={20} />
            <Button.Label>Add sample workouts</Button.Label>
          </Button>
        </Section>

        <Section title="Testing">
          <Button variant="tertiary" onPress={() => router.push('/stream-test')}>
            <Icon icon={Video} size={20} />
            <Button.Label>Streaming test</Button.Label>
          </Button>
          <AppText variant="caption">Plays a post from its own page instead of our server. Temporary.</AppText>
        </Section>

        <AppText variant="caption" className="text-center">
          Save Fit {Constants.expoConfig?.version}
          {IS_EXPO_GO ? ' · Expo Go (share sheet needs a dev build)' : ''}
        </AppText>
      </ScrollView>
    </Screen>
  );
}

/**
 * TEMPORARY: bring-your-own Claude key until Save Fit has real accounts.
 * The key stays in the phone's secure storage and is sent only to your Save Fit server with each import.
 */
function AiAccount() {
  const key = useAiKey();
  // The hosted server pays for Claude itself: no key to paste.
  const serverAddress = useStore((s) => s.settings.apiUrl);
  const [ownKey, setOwnKey] = useState(false);
  useEffect(() => {
    let live = true;
    void serverHasOwnKey().then((v) => live && setOwnKey(v));
    return () => {
      live = false;
    };
  }, [serverAddress]);
  const { toast } = useToast();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const save = async () => {
    const value = draft.trim();
    if (!/^sk-ant-/.test(value)) return setError('Claude API keys start with “sk-ant-”.');
    setChecking(true);
    setError(null);
    const problem = await checkAiKey(value);
    setChecking(false);
    // Unreachable server: keep the key anyway, it will be checked on the first import.
    if (problem && !/reach|server address/i.test(problem)) return setError(problem);
    await setAiKey(value);
    setDraft('');
    toast.show({ variant: 'success', label: 'Claude key saved', description: problem ? 'Saved, but not checked yet: ' + problem : 'Imports will use your own Claude account.' });
  };

  if (ownKey) return null;

  return (
    <Section title="AI account">
      <View className="gap-3 rounded-[24px] border border-dashed border-warning/60 bg-warning-soft p-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Icon icon={KeyRound} size={20} />
            <AppText variant="headline">Your Claude key</AppText>
          </View>
          <View className="rounded-full bg-warning px-3 py-1">
            <AppText variant="label" className="text-[12px] leading-[16px] uppercase tracking-wider text-warning-foreground">
              Temporary
            </AppText>
          </View>
        </View>
        <AppText variant="caption" className="text-foreground/80">
          Until Save Fit has its own accounts, imports run on your personal Claude API key. Create one at console.anthropic.com → API keys. It is stored only in this phone’s secure storage, sent to your server with each import, and never saved there.
        </AppText>
        {key ? (
          <View className="flex-row items-center gap-3 rounded-2xl bg-surface p-3">
            <Icon icon={ShieldCheck} size={20} color="success" />
            <AppText variant="label" className="flex-1" numberOfLines={1}>
              {maskKey(key)}
            </AppText>
            <Button
              size="sm"
              variant="danger-soft"
              onPress={async () => {
                await setAiKey(null);
                toast.show({ variant: 'default', label: 'Key removed from this phone' });
              }}
            >
              <Icon icon={Trash2} size={16} color="danger" />
              <Button.Label>Remove</Button.Label>
            </Button>
          </View>
        ) : (
          <>
            <TextField isInvalid={Boolean(error)}>
              <Input
                value={draft}
                onChangeText={(t) => {
                  setDraft(t);
                  setError(null);
                }}
                placeholder="sk-ant-…"
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                textContentType="password"
              />
              {error ? <Description className="text-danger">{error}</Description> : null}
            </TextField>
            <Button onPress={save} isDisabled={checking || !draft.trim()}>
              <Button.Label>{checking ? 'Checking…' : 'Check & save key'}</Button.Label>
            </Button>
          </>
        )}
      </View>
    </Section>
  );
}

/** One audio layer: on/off plus a volume slider that previews the level when released. */
function AudioControl({
  icon,
  title,
  description,
  enabled,
  volume,
  onEnabled,
  onVolume,
  preview,
  children,
}: {
  icon: AppIcon;
  title: string;
  description: string;
  enabled: boolean;
  volume: number;
  onEnabled: (v: boolean) => void;
  onVolume: (v: number) => void;
  preview: () => void;
  /** Extra controls shown under the slider while the layer is on. */
  children?: React.ReactNode;
}) {
  const [draft, setDraft] = useState(Math.round(volume * 100));
  useEffect(() => setDraft(Math.round(volume * 100)), [volume]);
  useEffect(() => preloadAudio(), []);

  return (
    <ListGroup>
      <SwitchRow icon={icon} title={title} description={description} value={enabled} onChange={onEnabled} />
      {enabled && children ? <View className="px-4 pb-3">{children}</View> : null}
      {enabled ? (
        <View className="flex-row items-center gap-3 px-4 pb-4">
          <Slider
            className="flex-1"
            value={draft}
            minValue={0}
            maxValue={100}
            step={5}
            onChange={(v) => setDraft(v as number)}
            onChangeEnd={(v) => {
              onVolume((v as number) / 100);
              preview();
            }}
            accessibilityLabel={`${title} volume`}
          >
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb />
            </Slider.Track>
          </Slider>
          <AppText variant="label" className="w-12 text-right text-muted">
            {draft}%
          </AppText>
        </View>
      ) : null}
    </ListGroup>
  );
}

/** A muted icon and label above a control that isn't a list row (stepper, theme picker, tabs). */
function FieldLabel({ icon, label, className }: { icon: AppIcon; label: string; className?: string }) {
  return (
    <View className={cn('flex-row items-center gap-2', className)}>
      <Icon icon={icon} size={20} color="muted" />
      <AppText variant="label" className="text-muted">
        {label}
      </AppText>
    </View>
  );
}

/** Voice commands: asks for the mic the first time it's turned on; greyed out where it can't work (Expo Go, web). */
function VoiceCommandsRow({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  const available = voiceCommandsAvailable();
  const [denied, setDenied] = useState(false);
  const set = async (v: boolean) => {
    if (!v) return onChange(false);
    const ok = await requestVoicePermission();
    setDenied(!ok);
    onChange(ok);
  };
  const description = !available
    ? 'Needs the Save Fit app build. Not available in Expo Go.'
    : denied
      ? 'Allow the microphone and speech recognition for Save Fit in your phone’s settings.'
      : 'Say “play”, “pause”, “next” or “previous” during a workout';
  return <SwitchRow icon={Microphone} title="Voice commands" description={description} value={on} disabled={!available} onChange={(v) => void set(v)} />;
}

/** Save finished workouts to Apple Health / Health Connect; asks for permission the first time it's turned on. */
function HealthRow({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  const app = healthApp();
  const [denied, setDenied] = useState(false);
  const set = async (v: boolean) => {
    if (!v) return onChange(false);
    const ok = await connectHealth();
    setDenied(!ok);
    onChange(ok);
  };
  const name = app ? HEALTH_NAME[app] : Platform.OS === 'android' ? 'Health Connect' : 'Apple Health';
  const description = !app
    ? Platform.OS === 'ios'
      ? 'Not in this build. Needs a build with Apple Health turned on (see the iOS guide).'
      : 'Needs the Save Fit app build with Health Connect installed.'
    : denied
      ? `Allow Save Fit to write workouts in ${name}.`
      : 'Each finished workout is saved with its start time and length';
  return <SwitchRow icon={Heart} title={`Save to ${name}`} description={description} value={on} disabled={!app} onChange={(v) => void set(v)} />;
}

/** Colour themes as small previews: page, card, and the theme's button colour (lime, or orange for Aurora). */
function ThemePicker({ value, onChange }: { value: PaletteId; onChange: (p: PaletteId) => void }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {PALETTES.map((p) => {
        const on = p.id === value;
        const [page, card, second] = p.swatch;
        return (
          <Tappable
            key={p.id}
            onPress={() => onChange(p.id)}
            feedback="select"
            accessibilityLabel={`${p.name} theme`}
            accessibilityState={{ selected: on }}
            className="grow basis-[45%]"
          >
            <View className={`rounded-[22px] border-2 bg-surface p-2 ${on ? 'border-accent' : 'border-transparent'}`}>
              <View className="h-24 justify-end gap-2 rounded-2xl p-3" style={{ backgroundColor: page }}>
                <View className="h-8 flex-row items-center gap-2 rounded-xl px-2" style={{ backgroundColor: card }}>
                  <View className="size-4 rounded-full" style={{ backgroundColor: second }} />
                  <View className="h-2 flex-1 rounded-full" style={{ backgroundColor: second, opacity: 0.25 }} />
                </View>
                <View className="h-6 w-16 rounded-full" style={{ backgroundColor: p.button }} />
              </View>
              <View className="flex-row items-center justify-between gap-2 px-2 pb-1 pt-3">
                <View className="flex-1">
                  <AppText variant="label" numberOfLines={1}>
                    {p.name}
                  </AppText>
                  <AppText variant="caption" className="text-muted" numberOfLines={1}>
                    {p.blurb}
                  </AppText>
                </View>
                {on ? (
                  <View className="size-6 items-center justify-center rounded-full bg-accent">
                    <Icon icon={Check} size={16} color="accent-foreground" />
                  </View>
                ) : null}
              </View>
            </View>
          </Tappable>
        );
      })}
    </View>
  );
}
