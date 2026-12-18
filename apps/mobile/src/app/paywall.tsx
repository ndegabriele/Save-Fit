import { useLocalSearchParams, useRouter } from 'expo-router';
import { useToast } from 'heroui-native';
import { useEffect, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { SlideInRight } from 'react-native-reanimated';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { Icon } from '@/components/ui/icon';
import { ChevronLeft, Coins, Heart, Info, Sparkles, Video, X } from '@/components/ui/icons';
import type { AppIcon } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { LegalLinks } from '@/components/account/legal-links';
import { PriceOption } from '@/components/account/price-option';
import { TrialTimeline } from '@/components/account/trial-timeline';
import { periodWord, useAccount } from '@/lib/account';
import { haptic } from '@/lib/feedback';
import { FALLBACK_PRICES, PRODUCTS, renewalTerms, STORE_NAME, trialDays, trialTimeline, yearlySaving, type Price, type ProductId } from '@/lib/plans';
import { buy, loadPrices, restore, storeAvailable } from '@/lib/purchases';
import { remindBeforeTrialEnds } from '@/lib/trial-reminder';

/**
 * wodstash plus. Opened from Account, or when an import is refused because the free allowance is used
 * up (?reason=limit). Holds everything Apple asks of a subscription screen: what you get, the price and
 * period, how renewal works, Restore purchases, Terms and Privacy.
 *
 * Two steps when the chosen plan has a free trial the person can still get: pick a plan, then a trial
 * step that shows how the trial runs (today, the reminder, the day the plan starts) and starts it.
 * The reminder is a local notification set right after the purchase (lib/trial-reminder).
 */
export default function PaywallScreen() {
  const router = useRouter();
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  const { toast } = useToast();
  const account = useAccount((s) => s.account);
  const [prices, setPrices] = useState<Record<ProductId, Price>>(FALLBACK_PRICES);
  const [choice, setChoice] = useState<ProductId>(PRODUCTS.yearly);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<'plans' | 'trial'>('plans');

  const reloadPrices = () => {
    setLoading(true);
    void loadPrices()
      .then(setPrices)
      .finally(() => setLoading(false));
  };
  useEffect(reloadPrices, []);

  const { height } = useWindowDimensions();
  const compact = height < 760;
  const yearly = prices[PRODUCTS.yearly];
  const monthly = prices[PRODUCTS.monthly];
  const saving = yearlySaving(yearly, monthly);
  const allowance = account?.plusAllowance ?? 20;
  const trialAllowance = account?.trialAllowance ?? 5;
  const testMode = !storeAvailable() && account?.devPurchases;
  // A store build only sells at the store's own price, never at a placeholder.
  const sellable = !storeAvailable() || Boolean(prices[choice].fromStore);

  // A plan the store didn't return (or not yet) isn't offered: its placeholder terms are never shown.
  const offered = (p: typeof yearly) => !storeAvailable() || Boolean(p.fromStore);
  const showYearly = offered(yearly) || !offered(monthly);
  const showMonthly = offered(monthly) || !offered(yearly);
  // The chosen plan wasn't returned by the store: the one that was.
  useEffect(() => {
    if (choice === PRODUCTS.yearly && !showYearly) setChoice(PRODUCTS.monthly);
    else if (choice === PRODUCTS.monthly && !showMonthly) setChoice(PRODUCTS.yearly);
  }, [choice, showYearly, showMonthly]);
  const chosen = prices[choice];
  const days = trialDays(chosen);
  const every = chosen.period ? `${chosen.price} a ${chosen.period}` : chosen.price;

  /** Plans step: a free trial goes through the trial step first; anything else buys straight away. */
  const next = () => {
    if (!sellable) return reloadPrices();
    if (days) setStep('trial');
    else void purchase();
  };

  const purchase = async () => {
    if (!sellable) return reloadPrices();
    setBusy(true);
    const started = Date.now();
    try {
      const { result, confirmed, account: after } = await buy(choice, { trial: Boolean(days) });
      if (result === 'pending') {
        toast.show({ variant: 'default', label: 'Waiting for approval', description: 'wodstash plus starts as soon as the purchase is approved.' });
        router.back();
      } else if (result === 'bought') {
        haptic.success();
        // The store applies a trial the person is due even if the paywall couldn't tell (eligibility
        // unknown), so the server's word wins once it shows the plan. Until then (webhook still on its
        // way, the account still says free) the offer we showed decides.
        const trial = confirmed && after ? Boolean(after.trial) : Boolean(days);
        if (trial) {
          const endsAt = after?.trial && after.planExpiresAt ? after.planExpiresAt : trialTimeline(days ?? 3, started).endsAt;
          const reminded = await remindBeforeTrialEnds(endsAt, every);
          const ends = new Date(endsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
          toast.show(
            reminded
              ? { variant: 'success', label: 'Your free trial has started', description: `It ends on ${ends}. We’ll remind you before then.` }
              : {
                  variant: 'success',
                  label: 'Your free trial has started',
                  description: `It ends on ${ends}. Turn on Important updates in Settings → Notifications to get the reminder.`,
                },
          );
        } else {
          toast.show(
            confirmed
              ? { variant: 'success', label: 'Welcome to wodstash plus', description: `${allowance} workouts a month are yours.` }
              : { variant: 'success', label: 'Thanks for subscribing', description: 'Your plan can take a minute to show. Nothing more to do.' },
          );
        }
        router.back();
      }
    } catch (e) {
      toast.show({ variant: 'danger', label: 'That didn’t go through', description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const restorePurchases = async () => {
    setBusy(true);
    try {
      const a = await restore();
      toast.show(a.plan !== 'free' ? { variant: 'success', label: 'Purchases restored', description: `You’re on ${a.planName}.` } : { variant: 'default', label: 'Nothing to restore', description: `No subscription was found for this ${STORE_NAME} account.` });
      if (a.plan !== 'free') router.back();
    } catch (e) {
      toast.show({ variant: 'danger', label: 'Couldn’t restore', description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const renewal = renewalTerms(chosen);
  const timeline = days ? trialTimeline(days) : null;
  // "Both plans start with N days free" only when the store confirms the same trial on both.
  const bothTrial = showYearly && showMonthly && trialDays(yearly) !== null && trialDays(yearly) === trialDays(monthly) ? trialDays(yearly) : null;
  const free = account && account.plan === 'free' ? account : null;
  const limitText = free
    ? free.allowance === 1
      ? `You’ve used your free workout ${periodWord(free)}.`
      : `You’ve used your ${free.allowance} free workouts ${periodWord(free)}.`
    : 'You’ve used your free workouts for now.';

  const label = (action: string) =>
    busy
      ? 'One moment…'
      : !sellable
        ? loading
          ? 'Loading prices…'
          : 'Can’t reach the store. Try again'
        : testMode
          ? `${action} (test)`
          : action;
  const ends = timeline ? new Date(timeline.endsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : '';

  if (step === 'trial' && timeline && days) {
    return (
      <Screen top={false} className="pt-8">
        <View className="flex-row justify-between px-5 pb-1">
          <RoundButton icon={ChevronLeft} label="Back to plans" tone="ghost" size={40} onPress={() => setStep('plans')} />
          <RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />
        </View>
        <Animated.View entering={SlideInRight.duration(320)} className="flex-1">
          <ScrollView contentContainerClassName="gap-8 px-5 pt-2" contentContainerStyle={{ paddingBottom: 280 }}>
            <View className="gap-2">
              <AppText variant="display">How your free{'\n'}trial works</AppText>
              <AppText variant="body" className="text-muted">
                {days} days free, then {every}. We’ll remind you before it ends.
              </AppText>
            </View>
            <TrialTimeline endsAt={timeline.endsAt} remindAt={timeline.remindAt} trialWorkouts={trialAllowance} monthlyWorkouts={allowance} price={every} />
          </ScrollView>
        </Animated.View>
        <BottomBar>
          <ActionButton label={label('Start my free trial')} onPress={purchase} isDisabled={busy || (!sellable && loading)} />
          <AppText variant="caption" className="text-center">
            {renewal} Nothing is charged before {ends}. Renews automatically; cancel at least 24 hours before the trial ends in your {STORE_NAME} settings.
          </AppText>
          <LegalLinks onRestore={restorePurchases} />
        </BottomBar>
      </Screen>
    );
  }

  const heroBlock = (
    <View className="gap-4 rounded-[28px] bg-cat-mixed p-5">
      <AppText variant="display">Save every{'\n'}workout you find.</AppText>
      <View className="gap-3">
        <Perk icon={Sparkles} text={`${allowance} workouts a month`} />
        <Perk icon={Video} text="From links or your own videos" />
        <Perk icon={Coins} text="Top up with a pack any time" />
        <Perk icon={Heart} text="Keep every workout if you cancel" />
      </View>
    </View>
  );
  const plansBlock = (
    <View className="gap-4 pt-2">
      {bothTrial ? (
        // Kept smaller than the prices: Apple wants the amount billed to be the clearest number (3.1.2).
        <AppText variant="label" className="text-center text-muted">
          Both plans start with {bothTrial} days free
        </AppText>
      ) : null}
      {showYearly ? (
      <PriceOption
        title="Yearly"
        detail={trialDays(yearly) ? `${trialDays(yearly)} days free, then ${allowance} a month` : `${allowance} workouts a month`}
        price={yearly.price}
        note={yearly.perMonth ?? 'a year'}
        badge={saving ? `Save ${saving}%` : 'Best value'}
        selected={choice === PRODUCTS.yearly}
        onPress={() => setChoice(PRODUCTS.yearly)}
      />
      ) : null}
      {showMonthly ? (
      <PriceOption
        title="Monthly"
        detail={trialDays(monthly) ? `${trialDays(monthly)} days free, then ${allowance} a month` : `${allowance} workouts a month`}
        price={monthly.price}
        note="a month"
        selected={choice === PRODUCTS.monthly}
        onPress={() => setChoice(PRODUCTS.monthly)}
      />
      ) : null}
    </View>
  );

  return (
    <Screen top={false} className="pt-8">
      <View className="flex-row justify-end px-5 pb-1">
        <RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerClassName="gap-6 px-5 pt-2" contentContainerStyle={{ paddingBottom: 288 }}>
        {reason === 'limit' ? (
          <View className="flex-row items-center gap-3 rounded-[22px] bg-warning-soft px-4 py-4">
            <Icon icon={Info} size={20} color="warning" />
            <AppText variant="body" className="min-w-0 flex-1">
              {limitText}
            </AppText>
          </View>
        ) : null}

        {/* Short screens (iPhone SE): the plans first, so both are in view above the pinned button. */}
        {compact ? plansBlock : heroBlock}
        {compact ? heroBlock : plansBlock}

        <Tappable onPress={() => router.replace('/credits')} accessibilityLabel="Buy a pack instead">
          <AppText variant="label" className="text-center text-violet">
            Just need a few? Buy a pack of workouts
          </AppText>
        </Tappable>
      </ScrollView>

      <BottomBar>
        <ActionButton
          label={label(days ? `Try ${days} days free` : chosen.introPrice ? `Start for ${chosen.introPrice}` : 'Start wodstash plus')}
          onPress={next}
          isDisabled={busy || (!sellable && loading)}
        />
        <AppText variant="caption" className="text-center">
          {renewal} Renews automatically. Cancel at least 24 hours before {days ? 'the trial ends' : 'renewal'} in your {STORE_NAME} settings.
        </AppText>
        <LegalLinks onRestore={restorePurchases} />
      </BottomBar>
    </Screen>
  );
}

function Perk({ icon, text }: { icon: AppIcon; text: string }) {
  return (
    <View className="flex-row items-center gap-3">
      <View className="size-8 items-center justify-center rounded-full bg-foreground">
        <Icon icon={icon} size={16} color="background" />
      </View>
      <AppText variant="body" className="flex-1">
        {text}
      </AppText>
    </View>
  );
}
