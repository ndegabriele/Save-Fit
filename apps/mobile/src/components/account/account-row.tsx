import { useRouter } from 'expo-router';
import { grid } from '@/lib/grid';
import { View } from 'react-native';
import { RowChevron, SettingsRow } from '@/components/ui/settings-list';
import { AppText } from '@/components/ui/text';
import { useAccount, type Account } from '@/lib/account';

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

/** "Signed in with Apple · me@icloud.com" / "Not signed in · on this phone only". */
export function signInText(account: Account): string {
  if (!account.signedIn) return 'Not signed in · on this phone only';
  return account.email ? `Signed in with Apple · ${account.email}` : 'Signed in with Apple';
}

/** Top of Settings, first row of its list: who you are and how you're signed in; opens Profile. */
export function AccountRow() {
  const router = useRouter();
  const account = useAccount((s) => s.account);
  const offline = useAccount((s) => s.offline);
  const subtitle = account ? signInText(account) : offline ? 'Can’t reach the server right now' : 'Setting up…';
  return (
    <SettingsRow
      leading={<AccountAvatar account={account} size={52} />}
      title={account?.name || 'Your account'}
      subtitle={subtitle}
      onPress={() => router.push('/profile')}
      accessibilityLabel="Profile"
      strong
      right={<RowChevron />}
    />
  );
}
