import type { ExpoConfig } from 'expo/config';

// iOS share sheet needs an App Group, which free (personal team) Apple accounts can't sign.
// Leave it off for Xcode installs with a free Apple ID; set WODSTASH_IOS_SHARE=1 once there's a paid account.
const iosShare = process.env.WODSTASH_IOS_SHARE === '1';
// Apple Health: off unless WODSTASH_IOS_HEALTH=1. Apple doesn't clearly document whether a free
// (personal team) account can sign the HealthKit entitlement, so it stays out of the default build.
// react-native.config.js keeps its native modules unlinked on iOS too when it's off.
const iosHealth = process.env.WODSTASH_IOS_HEALTH === '1';
// Sign in with Apple: the capability needs a paid Apple developer account, so it's off unless WODSTASH_IOS_SIGNIN=1.
// Without it the app still works: every install gets an anonymous account, and purchases come back with Restore.
const appleSignIn = process.env.WODSTASH_IOS_SIGNIN === '1';
// A hosted server (https) needs no exception to iOS's HTTPS rule; a Mac on the local network
// still works through NSAllowsLocalNetworking. Only a plain-http address on the internet needs it.
const hostedServer = /^https:\/\//i.test(process.env.EXPO_PUBLIC_API_URL ?? '');
// A build for TestFlight or the App Store (`npm run prebuild:ios:store`, or EAS's production profile).
// It hides the developer tools and the server override, and must point at the hosted https server.
// Nick's own Release builds from Xcode leave it off, so __DEV__ can't be what hides those tools.
const storeBuild = process.env.WODSTASH_STORE === '1';
if (storeBuild && !hostedServer) {
  throw new Error('WODSTASH_STORE=1 needs EXPO_PUBLIC_API_URL set to the hosted https server (e.g. https://wod-api.fly.dev).');
}

const config: ExpoConfig = {
  name: 'wodstash',
  slug: 'wodstash',
  scheme: 'wodstash',
  version: '0.1.0',
  // Phones are locked to portrait at runtime (see _layout); tablets can rotate.
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: {
    // Free Apple IDs need a bundle id nobody else has registered; override with IOS_BUNDLE_ID if Xcode says it's taken.
    bundleIdentifier: process.env.IOS_BUNDLE_ID || 'app.wodapp.mobile',
    // Optional: your Apple team id (Xcode → Signing & Capabilities). With it, prebuild signs the
    // Live Activity extension with the same team as the app, so there's nothing to pick in Xcode.
    ...(process.env.APPLE_TEAM_ID ? { appleTeamId: process.env.APPLE_TEAM_ID } : {}),
    supportsTablet: true,
    ...(appleSignIn ? { usesAppleSignIn: true } : {}),
    infoPlist: {
      // While testing, the import server can run on your computer over plain HTTP on the local network.
      // Store builds never talk to a computer on the local network, so they ask for nothing and allow nothing extra.
      ...(storeBuild ? {} : { NSLocalNetworkUsageDescription: 'wodstash connects to your wodstash server on this network to turn videos into workouts.' }),
      NSAppTransportSecurity: storeBuild ? {} : hostedServer ? { NSAllowsLocalNetworking: true } : { NSAllowsLocalNetworking: true, NSAllowsArbitraryLoads: true },
      ITSAppUsesNonExemptEncryption: false,
    },
    // Apple's privacy manifest (required for App Store uploads). Expo merges the manifests its modules
    // ship; this adds the app's own answers. Keep NSPrivacyCollectedDataTypes in step with the App
    // Privacy answers in App Store Connect and the privacy policy (server/src/legal.ts).
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyAccessedAPITypes: [
        // React Native and Expo modules read settings, file dates, uptime and free space.
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1', '3B52.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
      ],
      NSPrivacyCollectedDataTypes: [
        // Anonymous account id (and the Apple id if they sign in): app functionality, never tracking.
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeUserID', NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] },
        // Sign in with Apple's email and name (optional).
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeEmailAddress', NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] },
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeName', NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] },
        // Plan and purchases (RevenueCat).
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypePurchaseHistory', NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] },
        // Own videos uploaded for import and playback; stills of posts sent to write the workout.
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypePhotosorVideos', NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] },
        // What's said in an uploaded video is transcribed on the server.
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeAudioData', NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] },
        // Links, captions and notes sent with an import.
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeOtherUserContent', NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] },
        // Workout history synced to a signed-in account (Settings → Profile → Sign in with Apple).
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeFitness', NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] },
      ],
    },
  },
  android: {
    package: 'app.wodapp.mobile',
    // Health Connect: write finished workouts as exercise sessions.
    permissions: ['android.permission.health.WRITE_EXERCISE'],
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#D4FB22',
    },
  },
  plugins: [
    'expo-router',
    // Workout Live Activity (Lock Screen + Dynamic Island): the widget target in targets/workout-activity
    // and the app side (Info.plist flag + the button intents).
    '@bacons/apple-targets',
    './plugins/with-workout-activity',
    // Xcode's Run button installs a Release build (opens like a normal app); WODSTASH_IOS_DEBUG=1 for Metro.
    './plugins/with-release-scheme',
    'expo-sqlite',
    // Local notifications only (workout-day reminders, the free trial's "ends tomorrow" note; src/lib/notifications.ts).
    // No push: remote notifications off, so no aps-environment entitlement and personal-team builds still sign.
    // Android draws the small icon as a white silhouette, tinted lime.
    ['expo-notifications', { enableRemoteNotifications: false, icon: './assets/notification-icon.png', color: '#C9FB10' }],
    'expo-video',
    'expo-audio',
    'expo-font',
    // Filming a workout in the app (Save a workout → Record). What's said is transcribed on our own server.
    [
      'expo-camera',
      {
        cameraPermission: 'wodstash films your workout so it can turn it into steps, reps and timers.',
        microphonePermission: 'wodstash records what you say while you film, so it knows the exercises and equipment.',
        recordAudioAndroid: true,
        barcodeScannerEnabled: false,
      },
    ],
    // Upload a workout video from your library.
    // Same camera/microphone wording as expo-camera (never false here: that would block both on Android).
    [
      'expo-image-picker',
      {
        photosPermission: 'wodstash opens the videos you pick to turn them into workouts.',
        cameraPermission: 'wodstash films your workout so it can turn it into steps, reps and timers.',
        microphonePermission: 'wodstash records what you say while you film, so it knows the exercises and equipment.',
      },
    ],
    [
      'expo-speech-recognition',
      {
        microphonePermission: 'wodstash listens for “play”, “pause”, “next” and “previous” during a workout when you turn on voice commands.',
        speechRecognitionPermission: 'wodstash turns what you say into workout controls (play, pause, next, previous), on your phone where possible.',
      },
    ],
    [
      'expo-splash-screen',
      { image: './assets/splash-icon.png', imageWidth: 160, resizeMode: 'contain', backgroundColor: '#F6F6F8', dark: { backgroundColor: '#0E0F12' } },
    ],
    // Names the share-sheet entry "wodstash" (see the plugin for why it isn't set below).
    ...(iosShare ? [['./plugins/with-share-extension-name', { name: 'wodstash' }] as [string, { name: string }]] : []),
    [
      'expo-share-intent',
      {
        iosActivationRules: {
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsWebPageWithMaxCount: 1,
          NSExtensionActivationSupportsText: true,
        },
        androidIntentFilters: ['text/*'],
        // No iosShareExtensionName: it doubles as the Xcode target name and "wodstash" clashes with the app target.
        disableIOS: !iosShare,
      },
    ],
    // Sign in with Apple (adds the entitlement when ios.usesAppleSignIn is set above).
    ...(appleSignIn ? ['expo-apple-authentication'] : ['./plugins/without-apple-sign-in']),
    // Health Connect needs Android 8 (API 26) or later.
    ['expo-build-properties', { android: { minSdkVersion: 26 } }],
    'react-native-health-connect',
    ...(iosHealth
      ? [
          [
            '@kingstinct/react-native-healthkit',
            {
              NSHealthShareUsageDescription: 'wodstash reads nothing from Health; iOS asks for this alongside saving workouts.',
              NSHealthUpdateUsageDescription: 'wodstash saves the workouts you finish to Apple Health, with when you did them and how long they took.',
              background: false,
            },
          ] as [string, Record<string, unknown>],
        ]
      : []),
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    // Backend that fetches the video and asks Claude to structure it.
    // Set EXPO_PUBLIC_API_URL in .env (see .env.example).
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? '',
    // Lets the import screen say whether "Share → wodstash" exists on this iOS build.
    iosShare,
    // Lets Settings offer Apple Health only on builds that include it.
    iosHealth,
    // Lets Account offer Sign in with Apple only on builds that include it.
    appleSignIn,
    // TestFlight / App Store build: no developer tools, no server override (see src/lib/build.ts).
    storeBuild,
  },
};

export default config;
