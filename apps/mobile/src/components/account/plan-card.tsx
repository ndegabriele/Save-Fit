import { cn } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Coins, Crown, Sparkles } from '@/components/ui/icons';
import { AppText } from '@/components/ui/text';
import { periodWord, refillText, type Account } from '@/lib/account';

/**
 * The person's plan and what's left of it: one card, used on Account and at the top of the
 * paywall and the packs screen. Paid plans sit on the lime tile (like Save a workout's), free on a plain surface.
 */
export function PlanCard({ account, className }: { account: Account; className?: string }) {
  const paid = account.plan !== 'free';
  const share = account.allowance > 0 ? account.remaining / account.allowance : 0;
  return (
    <View className={cn('gap-5 rounded-[28px] p-5', paid ? 'bg-cat-mixed' : 'bg-surface shadow-surface', className)}>
      <View className="flex-row items-center gap-3">
        <View className="size-11 items-center justify-center rounded-full bg-foreground">
          <Icon icon={paid ? Crown : Sparkles} size={20} color="background" />
        </View>
        <View className="min-w-0 flex-1">
          <AppText variant="overline">Your plan</AppText>
          <AppText variant="title" numberOfLines={1}>
            {account.planName}
          </AppText>
        </View>
        {paid ? (
          <View className="rounded-full bg-foreground px-3 py-1">
            <AppText variant="label" className="text-background">
              {account.plan === 'yearly' ? 'Yearly' : 'Monthly'}
            </AppText>
          </View>
        ) : null}
      </View>

      <View className="gap-3">
        <View className="flex-row items-end gap-2">
          <AppText variant="number" className="text-[40px] leading-[40px]">
            {account.remaining}
          </AppText>
          <AppText variant="body" className="pb-1 text-foreground/80">
            of {account.allowance} {account.allowance === 1 ? 'workout' : 'workouts'} left {periodWord(account)}
          </AppText>
        </View>
        <View className="h-3 overflow-hidden rounded-full bg-veil" accessibilityLabel={`${account.remaining} of ${account.allowance} left`}>
          <View className="h-3 rounded-full bg-foreground" style={{ width: `${Math.round(share * 100)}%` }} />
        </View>
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <AppText variant="label" className="text-foreground/70">
            {refillText(account.resetsAt)}
          </AppText>
          {account.credits > 0 ? (
            <View className="flex-row items-center gap-1">
              <Icon icon={Coins} size={16} color="foreground" />
              <AppText variant="label">+{account.credits} extra</AppText>
            </View>
          ) : null}
        </View>
      </View>

      {paid && account.planExpiresAt ? (
        <AppText variant="caption" className="text-foreground/70">
          {account.willRenew === false ? 'Ends' : 'Renews'} on {new Date(account.planExpiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
          {account.planSource === 'dev' ? ' · test purchase' : ''}
        </AppText>
      ) : null}
    </View>
  );
}
