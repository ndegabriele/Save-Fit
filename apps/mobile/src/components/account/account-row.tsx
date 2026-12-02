import { useRouter } from 'expo-router';
import { grid } from '@/lib/grid';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { ChevronRight } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { allowanceText, useAccount, type Account } from '@/lib/account';

/** The person's initials on lime (their account picture). */
export function AccountAvatar({ account, size = 48 }: { account: Account | null; size?: number }) {
  const letters = (account?.name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  return (
    <View className="items-center justify-center rounded-full bg-accent" style={{ width: size, height: size }} accessibilityElementsHidden>
      <AppText variant="title" className="text-accent-foreground" style={{ fontSize: grid(size * 0.4), lineHeight: grid(size * 0.5) }}>
        {letters || 'SF'}
      </AppText>
    </View>
  );
}

/** Top of Settings: who you are and what's left of your plan; opens Account. */
export function AccountRow() {
  const router = useRouter();
  const account = useAccount((s) => s.account);
  const offline = useAccount((s) => s.offline);
  const subtitle = account ? `${account.planName} · ${allowanceText(account)}` : offline ? 'Can’t reach the server right now' : 'Setting up…';
  return (
    <Tappable onPress={() => router.push('/account')} accessibilityLabel="Account">
      <View className="flex-row items-center gap-4 rounded-[22px] bg-surface p-4 shadow-surface">
        <AccountAvatar account={account} />
        <View className="min-w-0 flex-1 gap-1">
          <AppText variant="headline" numberOfLines={1}>
            {account?.name || 'Your account'}
          </AppText>
          <AppText variant="label" className="text-muted" numberOfLines={1}>
            {subtitle}
          </AppText>
        </View>
        <Icon icon={ChevronRight} size={20} color="muted" />
      </View>
    </Tappable>
  );
}
