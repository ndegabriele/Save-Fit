import { useLocalSearchParams, useRouter } from 'expo-router';
import { useToast } from 'heroui-native';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { Icon } from '@/components/ui/icon';
import { Coins, Heart, Info, Sparkles, Video, X } from '@/components/ui/icons';
import type { AppIcon } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { LegalLinks } from '@/components/account/legal-links';
import { PriceOption } from '@/components/account/price-option';
import { periodWord, useAccount } from '@/lib/account';
import { haptic } from '@/lib/feedback';
import { FALLBACK_PRICES, introPercentOff, introSpan, introTerms, PRODUCTS, STORE_NAME, type Price, type ProductId } from '@/lib/plans';
import { buy, loadPrices, restore, storeAvailable } from '@/lib/purchases';

/**
 * Save Fit Plus. Opened from Account, or when an import is refused because the free allowance is used
 * up (?reason=limit). Holds everything Apple asks of a subscription screen: what you get, the price and
 * period, how renewal works, Restore purchases, Terms and Privacy.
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

  const reloadPrices = () => {
    setLoading(true);
    void loadPrices()
      .then(setPrices)
      .finally(() => setLoading(false));
  };
  useEffect(reloadPrices, []);

  const yearly = prices[PRODUCTS.yearly];
  const monthly = prices[PRODUCTS.monthly];
  const off = introPercentOff(yearly);
  const allowance = account?.plusAllowance ?? 30;
  const testMode = !storeAvailable() && account?.devPurchases;
  // A store build only sells at the store's own price, never at a placeholder.
  const sellable = !storeAvailable() || Boolean(prices[choice].fromStore);

  const purchase = async () => {
    if (!sellable) return reloadPrices();
    setBusy(true);
    try {
      const { result, confirmed } = await buy(choice);
      if (result === 'pending') {
        toast.show({ variant: 'default', label: 'Waiting for approval', description: 'Save Fit Plus starts as soon as the purchase is approved.' });
        router.back();
      } else if (result === 'bought') {
        haptic.success();
        toast.show(
          confirmed
            ? { variant: 'success', label: 'Welcome to Save Fit Plus', description: `${allowance} workouts a month are yours.` }
            : { variant: 'success', label: 'Thanks for subscribing', description: 'Your plan can take a minute to show. Nothing more to do.' },
        );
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

  const chosen = prices[choice];
  const yearlyIntro = introTerms(yearly);
  const renewal =
    choice === PRODUCTS.yearly ? (yearlyIntro ? `${yearlyIntro}, then ${yearly.price} a year.` : `${yearly.price} a year.`) : `${monthly.price} a month.`;
  const free = account && account.plan === 'free' ? account : null;
  const limitText = free
    ? free.allowance === 1
      ? `You’ve used your free workout ${periodWord(free)}.`
      : `You’ve used your ${free.allowance} free workouts ${periodWord(free)}.`
    : 'You’ve used your free workouts for now.';

  return (
    <Screen top={false} className="pt-8">
      <View className="flex-row justify-end px-5 pb-1">
        <RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerClassName="gap-6 px-5 pt-2" contentContainerStyle={{ paddingBottom: 260 }}>
        {reason === 'limit' ? (
          <View className="flex-row items-center gap-3 rounded-[22px] bg-warning-soft px-4 py-4">
            <Icon icon={Info} size={20} color="warning" />
            <AppText variant="body" className="min-w-0 flex-1">
              {limitText}
            </AppText>
          </View>
        ) : null}

        <View className="gap-4 rounded-[28px] bg-cat-mixed p-5">
          <AppText variant="display">Save every{'\n'}workout you find.</AppText>
          <View className="gap-3">
            <Perk icon={Sparkles} text={`${allowance} workouts a month`} />
            <Perk icon={Video} text="From links or your own videos" />
            <Perk icon={Coins} text="Top up with a pack any time" />
            <Perk icon={Heart} text="Keep every workout if you cancel" />
          </View>
        </View>

        <View className="gap-4 pt-2">
          <PriceOption
            title="Yearly"
            detail={`${allowance} workouts a month`}
            price={yearly.introPrice ?? yearly.price}
            was={yearly.introPrice ? yearly.price : null}
            note={yearly.introPrice ? introSpan(yearly) : yearly.perMonth}
            badge={off ? `${off}% off first year` : 'Best value'}
            selected={choice === PRODUCTS.yearly}
            onPress={() => setChoice(PRODUCTS.yearly)}
          />
          <PriceOption
            title="Monthly"
            detail={`${allowance} workouts a month`}
            price={monthly.price}
            note="a month"
            selected={choice === PRODUCTS.monthly}
            onPress={() => setChoice(PRODUCTS.monthly)}
          />
        </View>

        <Tappable onPress={() => router.replace('/credits')} accessibilityLabel="Buy a pack instead">
          <AppText variant="label" className="text-center text-violet">
            Just need a few? Buy a pack of workouts
          </AppText>
        </Tappable>
      </ScrollView>

      <BottomBar>
        <ActionButton
          label={
            busy
              ? 'One moment…'
              : testMode
                ? 'Test purchase (no money taken)'
                : !sellable
                  ? loading
                    ? 'Loading prices…'
                    : 'Can’t reach the store. Try again'
                  : chosen.introPrice
                    ? `Start for ${chosen.introPrice}`
                    : 'Start Save Fit Plus'
          }
          onPress={purchase}
          isDisabled={busy || (!sellable && loading)}
        />
        <AppText variant="caption" className="text-center">
          {renewal} Renews automatically. Cancel at least 24 hours before renewal in your {STORE_NAME} settings.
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
