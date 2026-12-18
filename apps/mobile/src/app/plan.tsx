import { useRouter } from 'expo-router';
import { SettingsList } from '@/components/ui/settings-list';
import { useToast } from 'heroui-native';
import { useEffect, useState } from 'react';
import { PlanCard } from '@/components/account/plan-card';
import { ActionButton } from '@/components/ui/action-button';
import { Coins, RotateCcw, Settings2, Sparkles } from '@/components/ui/icons';
import { NavRow } from '@/components/ui/nav-row';
import { Page } from '@/components/ui/page';
import { Section } from '@/components/ui/section';
import { AppText } from '@/components/ui/text';
import { ensureAccount, useAccount } from '@/lib/account';
import { STORE_NAME } from '@/lib/plans';
import { manageSubscription, restore } from '@/lib/purchases';
import { hasReminder } from '@/lib/trial-reminder';

/**
 * Plan: what you're on, what's left, and everything you can buy or manage.
 * The main action is pinned to the bottom: Upgrade on the free plan, Get more workouts on Plus.
 */
export default function PlanScreen() {
  const router = useRouter();
  const { toast } = useToast();
  const account = useAccount((s) => s.account);
  const offline = useAccount((s) => s.offline);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void ensureAccount();
  }, []);
  // Only promise the trial reminder when it's really scheduled (notifications may be off).
  const [reminderSet, setReminderSet] = useState(false);
  const onTrial = Boolean(account?.trial);
  useEffect(() => {
    if (onTrial) void hasReminder().then(setReminderSet);
  }, [onTrial, account?.planExpiresAt]);

  const paid = Boolean(account && account.plan !== 'free');

  const restorePurchases = async () => {
    setBusy(true);
    try {
      const a = await restore();
      toast.show({ variant: 'success', label: 'Purchases checked', description: a.plan !== 'free' ? `You’re on ${a.planName}.` : 'No subscription found. Packs you bought are in your total.' });
    } catch (e) {
      toast.show({ variant: 'danger', label: 'Couldn’t restore', description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const bottom = !account ? null : paid ? (
    <ActionButton icon={Coins} label="Get more workouts" onPress={() => router.push('/credits')} />
  ) : (
    <>
      <ActionButton icon={Sparkles} label="Upgrade to wodstash plus" onPress={() => router.push('/paywall')} />
      <AppText variant="caption" className="text-center">
        {account.plusAllowance} workouts a month. Cancel any time.
      </AppText>
    </>
  );

  return (
    <Page title="Plan" bottom={bottom}>
      {!account ? (
        <AppText variant="body" className="text-muted">
          {offline ? 'Can’t reach the wodstash server right now. Your workouts are all still here; try again when you’re online.' : 'Loading your plan…'}
        </AppText>
      ) : (
        <>
          <PlanCard account={account} />
          {paid && account.willRenew === false ? (
            <AppText variant="caption" className="-mt-4">
              {account.trial
                ? 'You cancelled, so nothing will be charged. The trial keeps working until the date above, then you’re back on the free plan.'
                : 'Your subscription won’t renew. It keeps working until the date above, then you’re back on the free plan.'}
            </AppText>
          ) : paid && account.trial ? (
            <AppText variant="caption" className="-mt-4">
              {reminderSet
                ? 'We’ll send you a reminder before your trial ends. To stop it, cancel in Manage subscription at least 24 hours before the date above.'
                : 'To stop it, cancel in Manage subscription at least 24 hours before the date above. Turn on notifications to get a reminder.'}
            </AppText>
          ) : null}

          <Section title="Purchases">
            <SettingsList>
              {paid ? null : <NavRow icon={Coins} title="Get more workouts" description="One-off packs that never expire" onPress={() => router.push('/credits')} />}
              {paid ? <NavRow icon={Settings2} title="Manage subscription" description={`Change plan or cancel in ${STORE_NAME}`} external onPress={() => void manageSubscription()} /> : null}
              <NavRow icon={RotateCcw} title={busy ? 'Checking…' : 'Restore purchases'} description="Bought on another phone?" onPress={() => !busy && void restorePurchases()} />
            </SettingsList>
          </Section>
        </>
      )}
    </Page>
  );
}
