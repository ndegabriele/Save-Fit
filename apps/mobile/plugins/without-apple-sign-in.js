// Expo applies the config plugin of every autolinked module, so expo-apple-authentication would add
// the Sign in with Apple entitlement to every build. Free (personal team) Apple IDs can't sign it.
// Registering a no-op under the same run-once name stops the module's own plugin from running.
// Used only when WODSTASH_IOS_SIGNIN isn't 1 (see app.config.ts).
const { createRunOncePlugin } = require('expo/config-plugins');
const pkg = require('expo-apple-authentication/package.json');

module.exports = createRunOncePlugin((config) => config, pkg.name, pkg.version);
