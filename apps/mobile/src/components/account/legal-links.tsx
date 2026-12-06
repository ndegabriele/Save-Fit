import { Linking, View } from 'react-native';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { PRIVACY_URL, TERMS_URL } from '@/lib/plans';

/** Under every buy button (paywall, packs): Restore purchases, Terms and Privacy, as Apple asks. */
export function LegalLinks({ onRestore }: { onRestore: () => void }) {
  return (
    <View className="flex-row justify-center gap-6">
      <Link label="Restore purchases" onPress={onRestore} />
      <Link label="Terms" onPress={() => void Linking.openURL(TERMS_URL)} />
      <Link label="Privacy" onPress={() => void Linking.openURL(PRIVACY_URL)} />
    </View>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Tappable onPress={onPress} accessibilityLabel={label} hitSlop={8}>
      <AppText variant="label" className="text-muted underline">
        {label}
      </AppText>
    </Tappable>
  );
}
