import { useRouter } from 'expo-router';
import { useToast } from 'heroui-native';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { LegalLinks } from '@/components/account/legal-links';
import { PlanCard } from '@/components/account/plan-card';
import { PriceOption } from '@/components/account/price-option';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { X } from '@/components/ui/icons';
import { ModalHeader } from '@/components/ui/modal-header';
import { RoundButton } from '@/components/ui/round-button';
import { Screen } from '@/components/ui/screen';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { useAccount } from '@/lib/account';
import { haptic } from '@/lib/feedback';
import { CREDIT_PACKS, FALLBACK_PRICES, type Price, type ProductId } from '@/lib/plans';
import { buy, loadPrices, restore, storeAvailable } from '@/lib/purchases';

/** "€0.30 each" from the store's price string, when it parses. */
function each(price: string, count: number): string | null {
  const n = Number(price.replace(/[^\d.,]/g, '').replace(',', '.'));
  if (!(n > 0)) return null;
  const symbol = price.replace(/[\d.,\s]/g, '');
  return `${price.startsWith(symbol) ? symbol : ''}${(n / count).toFixed(2)}${price.startsWith(symbol) ? '' : ` ${symbol}`} each`;
}

/** Packs of extra conversions: one-off purchases that never expire, used after the plan's allowance. */
export default function CreditsScreen() {
  const router = useRouter();
  const { toast } = useToast();
  const account = useAccount((s) => s.account);
  const [prices, setPrices] = useState<Record<ProductId, Price>>(FALLBACK_PRICES);
  const [choice, setChoice] = useState<ProductId>(CREDIT_PACKS[0]!.id);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadPrices().then(setPrices);
  }, []);

  const pack = CREDIT_PACKS.find((p) => p.id === choice)!;
  const testMode = !storeAvailable() && account?.devPurchases;

  const purchase = async () => {
    setBusy(true);
    try {
      const { result } = await buy(choice);
      if (result === 'bought') {
        haptic.success();
        toast.show({ variant: 'success', label: `${pack.conversions} workouts added`, description: 'They’re used once your plan’s run out, and never expire.' });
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
      await restore();
      toast.show({ variant: 'success', label: 'Purchases checked', description: 'Your plan and packs are up to date.' });
    } catch (e) {
      toast.show({ variant: 'danger', label: 'Couldn’t restore', description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen top={false} className="pt-8">
      <ModalHeader title="Get more workouts" action={<RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />} />
      <ScrollView contentContainerClassName="gap-6 px-5 pt-3" contentContainerStyle={{ paddingBottom: 200 }}>
        {account ? <PlanCard account={account} /> : null}

        <View className="gap-2">
          <AppText variant="title">Top up</AppText>
          <AppText variant="body" className="text-muted">
            Extra workouts are used once your plan’s allowance runs out. They never expire.
          </AppText>
        </View>

        <View className="gap-4 pt-2">
          {CREDIT_PACKS.map((p, i) => {
            const price = prices[p.id].price;
            return (
              <PriceOption
                key={p.id}
                title={`${p.conversions} workouts`}
                detail="Links or your own videos"
                price={price}
                note={each(price, p.conversions)}
                badge={i === CREDIT_PACKS.length - 1 ? 'Best value' : null}
                selected={choice === p.id}
                onPress={() => setChoice(p.id)}
              />
            );
          })}
        </View>

        {account?.plan === 'free' ? (
          <Tappable onPress={() => router.replace('/paywall')} accessibilityLabel="See Save Fit Plus">
            <AppText variant="label" className="text-center text-violet">
              Save often? Save Fit Plus gives you {account.plusAllowance} a month
            </AppText>
          </Tappable>
        ) : null}
      </ScrollView>

      <BottomBar>
        <ActionButton label={busy ? 'One moment…' : testMode ? `Test purchase: ${pack.conversions} workouts` : `Buy ${pack.conversions} workouts for ${prices[choice].price}`} onPress={purchase} isDisabled={busy} />
        <AppText variant="caption" className="text-center">
          A one-off purchase. Nothing renews.
        </AppText>
        <LegalLinks onRestore={restorePurchases} />
      </BottomBar>
    </Screen>
  );
}
