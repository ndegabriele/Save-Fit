import { SettingsList } from '@/components/ui/settings-list';
import { Input, Label, TextField, useToast } from 'heroui-native';
import { useEffect, useState } from 'react';
import { Platform, useColorScheme, View } from 'react-native';
import { AccountAvatar, signInText } from '@/components/account/account-row';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icon } from '@/components/ui/icon';
import { AppleLogo, RefreshCw, SignOut, Trash2 } from '@/components/ui/icons';
import { NavRow } from '@/components/ui/nav-row';
import { Page } from '@/components/ui/page';
import { Section } from '@/components/ui/section';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { deleteAccount, ensureAccount, signOut, updateName, useAccount } from '@/lib/account';
import { appleSignInAvailable, signInWithApple } from '@/lib/apple-sign-in';
import { forgetSync, syncNow, useSyncStatus } from '@/lib/cloud-sync';
import { resolveTheme } from '@/lib/palettes';
import { STORE_NAME } from '@/lib/plans';
import { useStore } from '@/lib/store';

/**
 * Profile: who you are on wodstash (name, Sign in with Apple) and the account itself (sign out, delete).
 * The plan lives on its own page (/plan); Terms and Privacy under Settings → About.
 */
export default function ProfileScreen() {
  const { toast } = useToast();
  const account = useAccount((s) => s.account);
  const offline = useAccount((s) => s.offline);
  const sync = useSyncStatus();
  const [name, setName] = useState(account?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'signout' | null>(null);

  useEffect(() => {
    void ensureAccount();
  }, []);
  useEffect(() => setName(account?.name ?? ''), [account?.name]);

  const run = async (work: () => Promise<void>, failLabel: string) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast.show({ variant: 'danger', label: failLabel, description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const saveName = () => {
    if (!account || name.trim() === (account.name ?? '')) return;
    void run(() => updateName(name.trim()), 'Couldn’t save your name');
  };

  const paid = account && account.plan !== 'free';
  const canSignIn = Boolean(account && !account.signedIn && appleSignInAvailable());

  const signIn = () =>
    void run(async () => {
      const a = await signInWithApple();
      if (a) toast.show({ variant: 'success', label: 'Signed in', description: a.id === account?.id ? 'Your workouts and plan now sync to every device you sign in on.' : 'Welcome back. Your workouts and plan are coming to this device.' });
    }, 'Couldn’t sign in');

  return (
    <>
      <Page
        title="Profile"
        bottom={
          canSignIn ? (
            <>
              <AppleButton disabled={busy} onPress={signIn} />
              <AppText variant="caption" className="text-center">
                Optional. Keeps your workouts, calendar, history and plan on every phone and iPad you sign in on.
              </AppText>
            </>
          ) : null
        }
      >
        {!account ? (
          <AppText variant="body" className="text-muted">
            {offline ? 'Can’t reach the wodstash server right now. Your workouts are all still here; try again when you’re online.' : 'Setting up your account…'}
          </AppText>
        ) : (
          <>
            <View className="flex-row items-center gap-4">
              <AccountAvatar account={account} size={72} />
              <View className="min-w-0 flex-1 gap-1">
                <AppText variant="title" numberOfLines={1}>
                  {account.name || 'Your account'}
                </AppText>
                <AppText variant="label" className="text-muted" numberOfLines={2}>
                  {signInText(account)}
                </AppText>
              </View>
            </View>

            <TextField>
              <Label>Name</Label>
              <Input value={name} onChangeText={setName} onEndEditing={saveName} onBlur={saveName} placeholder="What should we call you?" autoCapitalize="words" returnKeyType="done" maxLength={60} />
            </TextField>

            {account.signedIn ? (
              <Section title="Sign in">
                <SettingsList>
                  <NavRow icon={RefreshCw} title="Sync now" description={syncText(sync)} onPress={() => void syncNow({ retryPictures: true, confirmDeletes: true })} />
                  <NavRow icon={SignOut} title="Sign out" description="This phone stops syncing and goes back to a free account" onPress={() => setConfirm('signout')} />
                </SettingsList>
              </Section>
            ) : null}

            <Section title="Your data">
              <SettingsList>
                <NavRow icon={Trash2} title="Delete account" description="Removes your account and synced workouts from wodstash. Workouts on this phone stay." danger onPress={() => setConfirm('delete')} />
              </SettingsList>
              <AppText variant="caption" className="text-center" selectable>
                Account {account.id.slice(0, 8)}
              </AppText>
            </Section>
          </>
        )}
      </Page>

      <ConfirmDialog
        open={confirm === 'delete'}
        title="Delete your account?"
        body={`This removes your account, plan details, extra workouts, your synced library and the videos you uploaded from wodstash’s server. Your workouts stay on this phone (your other devices keep theirs too, but stop syncing), but ones made from your own videos lose their video.${paid ? ` Deleting doesn’t cancel your subscription: cancel it in ${STORE_NAME} too.` : ''}`}
        confirmLabel="Delete account"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void run(async () => {
            const gone = account?.id;
            await deleteAccount();
            if (gone) await forgetSync(gone);
            toast.show({ variant: 'default', label: 'Account deleted', description: 'You’re on a fresh free account.' });
          }, 'Couldn’t delete the account');
        }}
      />
      <ConfirmDialog
        open={confirm === 'signout'}
        title="Sign out?"
        body="This phone goes back to a free account. Sign in again any time to get your plan back."
        confirmLabel="Sign out"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void run(signOut, 'Couldn’t sign out');
        }}
      />
    </>
  );
}

/** "Synced just now", "Synced 5 min ago", "Syncing…", or why the last try failed. */
function syncText(s: { lastSyncedAt: number | null; syncing: boolean; error: string | null; picturesWaiting: number }): string {
  if (s.syncing) return 'Syncing your workouts…';
  if (s.error) return `Couldn’t sync: ${s.error}`;
  if (!s.lastSyncedAt) return 'Your workouts sync to every device you sign in on';
  const min = Math.floor((Date.now() - s.lastSyncedAt) / 60_000);
  const when = min < 1 ? 'Synced just now' : min < 60 ? `Synced ${min} min ago` : `Synced at ${new Date(s.lastSyncedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  // The workouts are synced, some pictures aren't: say so, Sync now tries them again.
  return s.picturesWaiting ? `${when}. ${s.picturesWaiting} ${s.picturesWaiting === 1 ? 'picture' : 'pictures'} still to sync, tap to try again` : when;
}

/**
 * Apple's own button on iOS (App Review expects it); a look-alike elsewhere (web preview).
 */
function AppleButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  const scheme = useColorScheme();
  const settings = useStore((s) => s.settings);
  const { dark } = resolveTheme(settings.palette ?? 'default', settings.theme, scheme);
  if (Platform.OS === 'ios') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Apple = require('expo-apple-authentication') as typeof import('expo-apple-authentication');
    return (
      <View className="h-14 overflow-hidden rounded-full" pointerEvents={disabled ? 'none' : 'auto'}>
        <Apple.AppleAuthenticationButton
          buttonType={Apple.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={dark ? Apple.AppleAuthenticationButtonStyle.WHITE : Apple.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={28}
          style={{ height: 56, width: '100%' }}
          onPress={onPress}
        />
      </View>
    );
  }
  return (
    <Tappable onPress={onPress} disabled={disabled} accessibilityLabel="Sign in with Apple">
      <View className="h-14 flex-row items-center justify-center gap-2 rounded-full bg-foreground">
        <Icon icon={AppleLogo} size={20} color="background" />
        <AppText variant="headline" className="text-background">
          Sign in with Apple
        </AppText>
      </View>
    </Tappable>
  );
}
