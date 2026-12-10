import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { linkAppleAccount, syncPurchases, type Account } from './account';
import { carryPurchasesTo, identify } from './purchases';

/**
 * (Shown on web too, for the design preview.) Sign in with Apple needs a paid Apple developer account (the capability can't be signed with a free
 * Apple ID), so it's only in builds made with WODSTASH_IOS_SIGNIN=1 (see app.config.ts).
 */
export const appleSignInAvailable = () => Platform.OS !== 'android' && Boolean(Constants.expoConfig?.extra?.appleSignIn);

/** Shows Apple's sheet, then links (or switches to) the account for that Apple ID. Returns null if the person backed out. */
export async function signInWithApple(): Promise<Account | null> {
  const Apple = await import('expo-apple-authentication');
  let credential;
  try {
    credential = await Apple.signInAsync({ requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL] });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
  if (!credential.identityToken) throw new Error('Apple didn’t send a sign-in token. Try again.');
  // Apple shares the name only the first time someone signs in to the app.
  const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ') || null;
  const { account, switched } = await linkAppleAccount(credential.identityToken, name, credential.authorizationCode ?? null);
  if (!switched) {
    await identify(account.id);
    return account;
  }
  // This phone moved to the Apple ID's existing account. A plan bought while anonymous belongs to the
  // old account in the store's eyes: hand it over, then let the server read the result.
  await carryPurchasesTo(account.id);
  return (await syncPurchases().catch(() => null)) ?? account;
}
