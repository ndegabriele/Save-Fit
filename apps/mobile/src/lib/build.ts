import Constants from 'expo-constants';

/**
 * True in TestFlight and App Store builds (WODSTASH_STORE=1 at prebuild: `npm run prebuild:ios:store`
 * or EAS's production profile). Hide developer tools on it, not on __DEV__: Nick's own Release builds
 * from Xcode have __DEV__ off too and still need them.
 */
export const isStoreBuild: boolean = Constants.expoConfig?.extra?.storeBuild === true;
