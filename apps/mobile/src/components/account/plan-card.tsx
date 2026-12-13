import { cn } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Coins } from '@/components/ui/icons';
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
        <AppText variant="title" numberOfLines={1} className="min-w-0 flex-1">
          {account.planName}
        </AppText>
        {paid ? (
          <View className="rounded-full bg-foreground px-3 py-1">
            <AppText variant="label" className="text-background">
              {account.trial ? 'Free trial' : account.plan === 'yearly' ? 'Yearly' : 'Monthly'}
            </AppText>
          </View>
        ) : null}
      </View>

      <View className="gap-3">
        <View className="flex-row items-end gap-2">
          <AppText variant="number" className="text-[40px] leading-[40px]">
            {account.remaining}
          </AppText>
          <AppText variant="body" className="flex-1 pb-1 text-foreground/80">
            of {account.allowance} {account.allowance === 1 ? 'workout' : 'workouts'} left {periodWord(account)}
          </AppText>
        </View>
        <View className="h-3 overflow-hidden rounded-full bg-veil" accessibilityLabel={`${account.remaining} of ${account.allowance} left`}>
          <View className="h-3 rounded-full bg-foreground" style={{ width: `${Math.round(share * 100)}%` }} />
        </View>
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <AppText variant="label" className="text-foreground/70">
            {account.trial && account.planExpiresAt ? `${account.plusAllowance} a month from ${shortDate(account.planExpiresAt)}` : refillText(account.resetsAt)}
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
          {account.trial
            ? account.willRenew === false
              ? `Trial ends on ${longDate(account.planExpiresAt)}. You won’t be charged.`
              : `Trial ends on ${longDate(account.planExpiresAt)}, then your ${account.plan === 'yearly' ? 'yearly' : 'monthly'} plan starts`
            : `${account.willRenew === false ? 'Ends' : 'Renews'} on ${longDate(account.planExpiresAt)}`}
          {account.planSource === 'dev' ? ' · test purchase' : ''}
        </AppText>
      ) : null}
    </View>
  );
}

const longDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
