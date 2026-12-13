import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { SettingsList, SettingsRow } from '@/components/ui/settings-list';
import { cn, Slider, Tabs } from 'heroui-native';
import { Bell, CalendarCheck, Check, Clock, Code, Coins, FileText, Heart, Lock, Play, Microphone, ShieldCheck, Sparkles, Timer, UserSound, Vibrate, Video, Volume2 } from '@/components/ui/icons';
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, ScrollView, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import type { AppIcon } from '@/components/ui/icons';
import { Section } from '@/components/ui/section';
import { AccountRow } from '@/components/account/account-row';
import { SwitchRow } from '@/components/ui/switch-row';
import { NavRow } from '@/components/ui/nav-row';
import { Screen } from '@/components/ui/screen';
import { Stepper } from '@/components/ui/stepper';
import { AppText } from '@/components/ui/text';
import { allowanceText, useAccount } from '@/lib/account';
import { isStoreBuild } from '@/lib/build';
import { COACHES, play, preloadAudio, preview as previewAudio } from '@/lib/feedback';
import { IS_EXPO_GO } from '@/lib/share-intent';
import { PALETTES, type Palette as PaletteId } from '@/lib/palettes';
import { formatTime } from '@/lib/plan';
import { REMINDER_MAX, REMINDER_MIN, REMINDER_STEP } from '@/lib/day-reminders';
import { askToNotify, notifyPermission, type NotifyPermission } from '@/lib/notifications';
import { syncTrialReminder } from '@/lib/trial-reminder';
import { syncWorkoutReminders } from '@/lib/workout-reminders';
import { PRIVACY_URL, TERMS_URL } from '@/lib/plans';
import { useStore, type Settings } from '@/lib/store';
import { Tappable } from '@/components/ui/tappable';
import { requestVoicePermission, voiceCommandsAvailable } from '@/lib/voice-commands';
import { connectHealth, healthApp, HEALTH_NAME } from '@/lib/health';

/**
 * Settings: Profile and Plan first (each its own page), then how the app behaves (workouts,
 * appearance, privacy), help, about, and Developer in builds that aren't for the App Store.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const account = useAccount((s) => s.account);
  const paid = Boolean(account && account.plan !== 'free');

  const toggle = (key: keyof Pick<Settings, 'haptics' | 'showVideo' | 'shareImports'>, icon: AppIcon, title: string, description?: string) => (
    <SwitchRow icon={icon} title={title} description={description} value={settings[key]} onChange={(v) => setSettings({ [key]: v })} />
  );

  return (
    <Screen>
      <ScrollView contentContainerClassName="gap-8 px-5 pb-36 pt-4">
        <AppText variant="hero">Settings</AppText>

        <SettingsList>
          <AccountRow />
          <NavRow icon={Coins} title="Plan" description={account ? allowanceText(account) : 'Your plan and purchases'} value={account?.planName} onPress={() => router.push('/plan')} />
          {account && !paid ? <NavRow icon={Sparkles} accent title="Upgrade to wodstash plus" description={`${account.plusAllowance} workouts a month`} onPress={() => router.push('/paywall')} /> : null}
        </SettingsList>

        <Section title="During workouts">
          <SettingsList footer="The countdown gives you time to get ready before each timed move.">
            <SettingsRow
              icon={Timer}
              title="Countdown"
              right={<Stepper compact label="seconds" format={(v) => `${v} s`} value={settings.countdownSec} min={0} max={15} onChange={(v) => setSettings({ countdownSec: v })} className="-mr-1" />}
            />
            {toggle('showVideo', Video, 'Coach video', 'Loops each move’s clip')}
            {toggle('haptics', Vibrate, 'Haptics', 'A tap on each transition')}
            <VoiceCommandsRow on={settings.voiceCommands} onChange={(voiceCommands) => setSettings({ voiceCommands })} />
            <HealthRow on={settings.health} onChange={(health) => setSettings({ health })} />
          </SettingsList>
        </Section>

        <Section title="Sound">
          <SettingsList footer="Sound effects beep through the last 5 seconds and boop on each new move. The coach says “ready, set” before a move, the beep is go, then counts 5 to 1 as it ends.">
            <AudioControl
              icon={Volume2}
              title="Sound effects"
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
          </SettingsList>
        </Section>

        <Section title="Notifications">
          <NotificationRows />
        </Section>

        <Section title="Appearance">
          <ThemePicker value={settings.palette ?? 'default'} onChange={(palette) => setSettings({ palette })} />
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
          <SettingsList footer="Sends the workouts you import and your fixes, without your name or account, to help wodstash read videos better. No personal data is stored, and your videos are never shared.">
            {toggle('shareImports', ShieldCheck, 'Help improve imports')}
          </SettingsList>
        </Section>

        <Section title="About">
          <SettingsList>
            <NavRow icon={Play} title="Play intro" onPress={() => router.push('/intro')} />
            <NavRow icon={FileText} title="Terms of use" external onPress={() => void Linking.openURL(TERMS_URL)} />
            <NavRow icon={Lock} title="Privacy policy" external onPress={() => void Linking.openURL(PRIVACY_URL)} />
            {isStoreBuild ? null : <NavRow icon={Code} title="Developer tools" onPress={() => router.push('/developer')} />}
          </SettingsList>
        </Section>

        <AppText variant="caption" className="text-center">
          wodstash {Constants.expoConfig?.version}
          {IS_EXPO_GO ? ' · Expo Go (share sheet needs a dev build)' : ''}
        </AppText>
      </ScrollView>
    </Screen>
  );
}

/** One audio layer: on/off plus a volume slider that previews the level when released. */
function AudioControl({
  icon,
  title,
  enabled,
  volume,
  onEnabled,
  onVolume,
  preview,
  children,
}: {
  icon: AppIcon;
  title: string;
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
    <View>
      <SwitchRow icon={icon} title={title} value={enabled} onChange={onEnabled} />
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
          <AppText variant="label" className="w-11 text-right text-muted" style={{ fontVariant: ['tabular-nums'] }}>
            {draft}%
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Notifications: workout-day reminders (with their time) and important account updates. A switch shows
 * on only when the phone will actually deliver it; turning one on asks for permission the first time, and
 * opens the phone's settings when notifications were refused there.
 */
function NotificationRows() {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const [perm, setPerm] = useState<NotifyPermission | null>(null);

  useEffect(() => {
    const check = () => void notifyPermission().then(setPerm);
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, []);

  const blocked = perm === 'denied';
  const unavailable = perm === 'unavailable';
  const set = async (key: 'workoutReminders' | 'accountAlerts', v: boolean) => {
    if (!v) return setSettings({ [key]: false });
    if (blocked) return void Linking.openSettings();
    setSettings({ [key]: true });
    await askToNotify();
    setPerm(await notifyPermission());
    // Permission may have just arrived: place what was waiting for it.
    void syncWorkoutReminders();
    void syncTrialReminder(useAccount.getState().account);
  };
  const hint = blocked ? 'Allow notifications in your phone’s settings' : unavailable ? 'Not available on this device' : null;
  const reminders = settings.workoutReminders && perm === 'granted';

  return (
    <SettingsList
      footer={
        blocked
          ? 'Notifications are off for wodstash in your phone’s settings. Turn a switch on to open them.'
          : 'Workout reminders come at your time on days you planned a workout, or an hour before when it starts earlier. Important updates are about your account, like your free trial ending.'
      }
    >
      <SwitchRow
        icon={CalendarCheck}
        title="Workout reminders"
        description={hint ?? 'On days you planned a workout'}
        value={reminders}
        disabled={unavailable}
        onChange={(v) => void set('workoutReminders', v)}
      />
      {reminders ? (
        <SettingsRow
          icon={Clock}
          title="Remind me at"
          right={
            <Stepper
              compact
              label="reminder time"
              format={formatTime}
              value={settings.reminderMinutes}
              min={REMINDER_MIN}
              max={REMINDER_MAX}
              step={REMINDER_STEP}
              onChange={(reminderMinutes) => setSettings({ reminderMinutes })}
              className="-mr-1"
            />
          }
        />
      ) : null}
      <SwitchRow
        icon={Bell}
        title="Important updates"
        description={hint ?? 'Free trial ending and account news'}
        value={settings.accountAlerts && perm === 'granted'}
        disabled={unavailable}
        onChange={(v) => void set('accountAlerts', v)}
      />
    </SettingsList>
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
  const description = !available ? 'Not available in Expo Go' : denied ? 'Allow the microphone in your phone’s settings' : 'Say play, pause, next or previous';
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
  const description = !app ? (Platform.OS === 'ios' ? 'Not in this build' : 'Needs Health Connect') : denied ? `Allow wodstash in ${name}` : 'Logs each finished workout';
  return <SwitchRow icon={Heart} title={`Save to ${name}`} description={description} value={on} disabled={!app} onChange={(v) => void set(v)} />;
}

/** Colour themes as small previews: page, card, and the lime button every theme keeps. */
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
                <View className="h-6 w-16 rounded-full bg-lime" />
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
