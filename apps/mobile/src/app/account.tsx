import { useRouter } from 'expo-router';
import { Input, Label, ListGroup, TextField, useToast } from 'heroui-native';
import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, useColorScheme, View } from 'react-native';
import { AccountAvatar } from '@/components/account/account-row';
import { PlanCard } from '@/components/account/plan-card';
import { ActionButton } from '@/components/ui/action-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icon } from '@/components/ui/icon';
import { AppleLogo, Coins, Sparkles, FileText, Lock, RotateCcw, Settings2, SignOut, Trash2, X } from '@/components/ui/icons';
import { ModalHeader } from '@/components/ui/modal-header';
import { NavRow } from '@/components/ui/nav-row';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { deleteAccount, ensureAccount, signOut, updateName, useAccount } from '@/lib/account';
import { appleSignInAvailable, signInWithApple } from '@/lib/apple-sign-in';
import { resolveTheme } from '@/lib/palettes';
import { PRIVACY_URL, STORE_NAME, TERMS_URL } from '@/lib/plans';
import { useStore } from '@/lib/store';
import { manageSubscription, restore } from '@/lib/purchases';

/** Profile, plan, purchases and the account itself (sign in, sign out, delete). */
export default function AccountScreen() {
  const router = useRouter();
  const { toast } = useToast();
  const account = useAccount((s) => s.account);
  const offline = useAccount((s) => s.offline);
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

  return (
    <Screen top={false} className="pt-8">
      <ModalHeader title="Account" action={<RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />} />
      <ScrollView contentContainerClassName="gap-8 px-5 pb-16 pt-3" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {!account ? (
          <AppText variant="body" className="text-muted">
            {offline ? 'Can’t reach the Save Fit server right now. Your workouts are all still here; try again when you’re online.' : 'Setting up your account…'}
          </AppText>
        ) : (
          <>
            <View className="flex-row items-center gap-4">
              <AccountAvatar account={account} size={64} />
              <View className="min-w-0 flex-1 gap-1">
                <AppText variant="title" numberOfLines={1}>
                  {account.name || 'Your account'}
                </AppText>
                <AppText variant="label" className="text-muted" numberOfLines={1}>
                  {account.signedIn ? (account.email ? `Signed in with Apple · ${account.email}` : 'Signed in with Apple') : 'Not signed in · on this phone only'}
                </AppText>
              </View>
            </View>

            <Section title="Plan">
              <PlanCard account={account} />
              {paid ? (
                <ActionButton size="lg" variant="secondary" icon={Settings2} label="Manage subscription" onPress={() => void manageSubscription()} />
              ) : (
                <ActionButton size="lg" icon={Sparkles} label="Upgrade to Save Fit Plus" onPress={() => router.push('/paywall')} />
              )}
              <ActionButton size="lg" variant="tertiary" icon={Coins} label="Get more workouts" onPress={() => router.push('/credits')} />
              {paid && account.willRenew === false ? (
                <AppText variant="caption">Your subscription won’t renew. It keeps working until the date above, then you’re back on the free plan.</AppText>
              ) : null}
            </Section>

            <Section title="Profile">
              <TextField>
                <Label>Name</Label>
                <Input value={name} onChangeText={setName} onEndEditing={saveName} onBlur={saveName} placeholder="What should we call you?" autoCapitalize="words" returnKeyType="done" maxLength={60} />
              </TextField>
            </Section>

            {appleSignInAvailable() ? (
              <Section title="Sign in">
                {account.signedIn ? (
                  <ActionButton size="lg" variant="secondary" icon={SignOut} label="Sign out" onPress={() => setConfirm('signout')} isDisabled={busy} />
                ) : (
                  <>
                    <AppText variant="body" className="text-muted">
                      Optional. Sign in to keep your plan and extra workouts when you change phones.
                    </AppText>
                    <AppleButton
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          const a = await signInWithApple();
                          if (a) toast.show({ variant: 'success', label: 'Signed in', description: a.id === account.id ? 'Your plan now follows your Apple ID.' : 'Welcome back. Your plan is on this phone now.' });
                        }, 'Couldn’t sign in')
                      }
                    />
                  </>
                )}
              </Section>
            ) : null}

            <Section title="Purchases">
              <ListGroup>
                <NavRow
                  icon={RotateCcw}
                  title="Restore purchases"
                  description={`Bought Save Fit Plus or a pack with this ${STORE_NAME} account before?`}
                  onPress={() =>
                    void run(async () => {
                      const a = await restore();
                      toast.show({ variant: 'success', label: 'Purchases checked', description: a.plan !== 'free' ? `You’re on ${a.planName}.` : 'No subscription found. Packs you bought are in your total.' });
                    }, 'Couldn’t restore')
                  }
                />
              </ListGroup>
            </Section>

            <Section title="About">
              <ListGroup>
                <NavRow icon={FileText} title="Terms of use" external onPress={() => void Linking.openURL(TERMS_URL)} />
                <NavRow icon={Lock} title="Privacy policy" external onPress={() => void Linking.openURL(PRIVACY_URL)} />
              </ListGroup>
            </Section>

            <View className="gap-3">
              <ActionButton size="lg" variant="danger-soft" icon={Trash2} label="Delete account" onPress={() => setConfirm('delete')} isDisabled={busy} />
              <AppText variant="caption" className="text-center" selectable>
                Account {account.id.slice(0, 8)}
              </AppText>
            </View>
          </>
        )}
      </ScrollView>

      <ConfirmDialog
        open={confirm === 'delete'}
        title="Delete your account?"
        body={`This removes your account, plan details and extra workouts from Save Fit. Your saved workouts stay on this phone.${paid ? ` Deleting doesn’t cancel your subscription: cancel it in ${STORE_NAME} too.` : ''}`}
        confirmLabel="Delete account"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void run(async () => {
            await deleteAccount();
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
    </Screen>
  );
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
