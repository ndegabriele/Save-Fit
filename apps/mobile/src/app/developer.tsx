import { useRouter } from 'expo-router';
import { SettingsList } from '@/components/ui/settings-list';
import { Button, Description, Input, Label, TextField, useToast } from 'heroui-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { KeyRound, RefreshCw, Server, ShieldCheck, Trash2, Video } from '@/components/ui/icons';
import { NavRow } from '@/components/ui/nav-row';
import { Page } from '@/components/ui/page';
import { Section } from '@/components/ui/section';
import { AppText } from '@/components/ui/text';
import { maskKey, setAiKey, useAiKey } from '@/lib/ai-key';
import { apiUrl, checkAiKey, ping, serverHasOwnKey } from '@/lib/api';
import { useStore } from '@/lib/store';

/**
 * Developer tools: test imports, the server address, a personal Claude key and the sample workouts.
 * Reached from Settings → Developer, which App Store builds hide (isStoreBuild).
 */
export default function DeveloperScreen() {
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

  return (
    <Page title="Developer" caption="Test tools. Not in App Store builds.">
      <Section title="Imports">
        <SettingsList>
          <NavRow icon={Video} title="Dev save workout" description="Streaming and downloading imports side by side, with every step shown" onPress={() => router.push('/stream-test')} />
          <NavRow
            icon={RefreshCw}
            title="Add sample workouts"
            description="Puts back any sample that isn’t in the library"
            onPress={() => {
              const added = useStore.getState().addMissingSamples();
              toast.show({ variant: added ? 'success' : 'default', label: added ? `${added === 1 ? 'Sample workout' : 'Sample workouts'} added` : 'The samples are already in your library' });
            }}
          />
        </SettingsList>
      </Section>

      <Section title="Server">
        <TextField>
          <Label>Server address</Label>
          <Input value={server} onChangeText={setServer} placeholder="http://192.168.1.20:8787" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
          <Description>The Save Fit server turns what the phone reads from the post into a workout.</Description>
        </TextField>
        <Button variant="secondary" onPress={testServer} isDisabled={testing || !server.trim()}>
          <Icon icon={Server} size={20} />
          <Button.Label>{testing ? 'Testing…' : 'Test & save'}</Button.Label>
        </Button>
      </Section>

      <AiAccount />
    </Page>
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
