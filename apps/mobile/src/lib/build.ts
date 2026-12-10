import Constants from 'expo-constants';

/** An App Store / Play Store build (SAVEFIT_STORE=1 at prebuild): developer tools are hidden. */
export const isStoreBuild = Boolean(Constants.expoConfig?.extra?.storeBuild);
