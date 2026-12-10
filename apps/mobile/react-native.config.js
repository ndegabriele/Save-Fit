// Apple Health is opt-in for iOS builds (WODSTASH_IOS_HEALTH=1, see app.config.ts and docs/IOS.md).
// Without it, these native modules aren't linked on iOS, so a free Apple ID build signs exactly as before.
// They're iOS-only, so Android never links them (Android uses Health Connect instead).
const iosHealth = process.env.WODSTASH_IOS_HEALTH === '1';
const appleOnly = { platforms: { android: null, ...(iosHealth ? {} : { ios: null }) } };

module.exports = {
  dependencies: {
    '@kingstinct/react-native-healthkit': appleOnly,
    '@react-native-healthkit/core': appleOnly,
    'react-native-nitro-modules': appleOnly,
  },
};
