# Installing wodstash on an iPhone with Xcode (free Apple ID)

You need a Mac with Xcode, your iPhone and a USB cable. A free Apple ID works; the app then expires after 7 days (re-run step 4 to renew) and you can have 3 such apps at once.

1. Pull the latest code, then in `apps/mobile`:
   ```
   npm install
   npx expo prebuild -p ios --clean
   ```
   This creates the `ios/` folder (it's not committed; recreate it whenever native settings change).
2. Open `apps/mobile/ios/wodstash.xcworkspace` in Xcode (the .xcworkspace, not the .xcodeproj).
3. Click the **wodstash** project → **wodstash** target → **Signing & Capabilities**: tick *Automatically manage signing* and pick your **Personal Team**. Do the same for the **WorkoutActivity** target (the Lock Screen / Dynamic Island workout). If Xcode says the bundle identifier is taken, re-run step 1 with `IOS_BUNDLE_ID=com.yourname.wodstash npx expo prebuild -p ios --clean`.
   Tip: put your team id in front of the prebuild command (`APPLE_TEAM_ID=XXXXXXXXXX npx expo prebuild -p ios --clean`; the id is shown in Xcode under Signing & Capabilities → Team) and both targets come out signed already.
4. On the iPhone turn on **Settings → Privacy & Security → Developer Mode** (it restarts). Plug it in, pick it as the run destination in Xcode's toolbar and press **Run** (⌘R).
5. The first launch is blocked until you trust the developer: **Settings → General → VPN & Device Management → your Apple ID → Trust**.

**Release by default.** Pressing Run installs a Release build: the app's code is built into it, so it opens straight away like any app, runs fast, and doesn't need the Mac afterwards. Release builds take a little longer in Xcode. For live reload while developing, use `npm run prebuild:ios:dev` instead of step 1's prebuild and keep `npm run start:dev` running on the Mac (same Wi-Fi). That build opens on Expo's "development servers" screen first.

**No debugger on Run.** Run also starts the app without Xcode's debugger attached. With it attached the app launches slowly, the workout timer stalls and its sounds break up. If you ever need the debugger, tick *Debug executable* under Product → Scheme → Edit Scheme → Run (it resets on the next prebuild). The app's logs show in Console.app on the Mac instead of Xcode's console.

**What's different from Expo Go**
- Voice commands work (they need this build). iOS asks for the microphone and speech recognition the first time you turn them on.
- The share sheet ("Share → wodstash") is off for now: it needs an App Group, which free Apple IDs can't sign. Until then, copy the link in Instagram or TikTok and use the paste button on the import screen (the app's tip says so too). See *Turning on the share sheet* below once you have a paid account.
- During a workout, the current move shows on the Lock Screen and in the Dynamic Island once you leave the app or lock the phone (see *Workout on the Lock Screen* below).
- The import server is reached over your local network: iOS asks for Local Network access the first time. Allow it, or imports can't reach the server.

## Workout on the Lock Screen and in the Dynamic Island

While a workout plays, wodstash shows a Live Activity: the move's name, set and side (or what's next during a rest), the timer or rep count, a small still from the coach's clip, and previous / play-pause / next buttons that drive the player, plus a speaker button that mutes the workout's sounds until it ends. Rests show in violet, like the app's rest glow. It needs iOS 17 or later and works with a free Apple ID (no App Group).

- It comes from the **WorkoutActivity** target, so it only exists in an Xcode build, not in Expo Go. Set your team on that target too (step 3 above).
- It appears when you leave the app or lock the phone; while the app is open, the island stays hidden like any other app's.
- The workout keeps running in the background: the player loops a second of silence during a workout (like interval-timer apps), so timers, sounds and auto-advance carry on. A workout paused for 15 minutes stops doing that, so a forgotten workout doesn't drain the battery.
- Nothing showing? Check **Settings → wodstash → Live Activities** is on.
- The still is a single frame per move, made on the phone from the clip (Live Activities can't play video). The first time a move comes up it can take a second to appear.
- Free Apple IDs can register 10 app ids a week; this extension uses one more (`<bundle id>.workoutactivity`).

## Turning on the share sheet (paid Apple Developer account)

1. Join the Apple Developer Program, then in Xcode open **Settings → Accounts** and check your paid team is listed under your Apple ID.
2. In `apps/mobile`, rebuild the iOS project with the share extension included:
   ```
   npm run prebuild:ios:share
   ```
   If you used a custom bundle id before, keep it: `IOS_BUNDLE_ID=com.yourname.wodstash npm run prebuild:ios:share`.
3. Open `ios/wodstash.xcworkspace`. In **Signing & Capabilities**, pick your paid team (not *Personal Team*) for **both** targets: **wodstash** and **ShareExtension**.
4. On both targets, check **App Groups** lists `group.<your bundle id>` with a tick. If it's red or unticked, tick it or press **+** and add exactly that name; Xcode registers it for you.
5. Keep the scheme on **Release**, plug in the iPhone and press **Run**.
6. In Instagram tap **Share**, scroll the app row to the end, tap **More** and switch on **wodstash** (you can drag it to the front). Sharing a reel now opens wodstash with the link filled in.

To go back to a free Apple ID, run `npm run prebuild:ios` instead; it leaves the extension out again.

## Apple Health (optional)

wodstash can save each workout you finish to Apple Health (start time, length and type; it never reads anything). It's off in the normal build, because Apple doesn't clearly say whether a free Apple ID may sign the HealthKit permission. To try it:

1. In `apps/mobile`: `npm install`, then `npm run prebuild:ios:health`.
   (With the share sheet too: `WODSTASH_IOS_SHARE=1 WODSTASH_IOS_HEALTH=1 npx expo prebuild -p ios --clean`.)
2. Open `ios/wodstash.xcworkspace`, set your team under **Signing & Capabilities** (check **HealthKit** is listed there) and the scheme to **Release**, then **Run**.
3. If Xcode refuses to sign because of HealthKit, your account can't use it yet: run `npm run prebuild:ios` to go back to the normal build.
4. In the app: **Settings → Save to Apple Health**, then allow wodstash to write **Workouts** when iOS asks.

Every workout is logged in History either way; Apple Health is an extra copy.

## TestFlight and App Store builds

Build what testers get with `npm run prebuild:ios:store` (or `eas build -p ios --profile production`). It sets
`WODSTASH_STORE=1`, which:
- hides the developer tools and ignores Settings → Server (the app always uses the hosted server),
- drops the Local Network permission and every plain-HTTP exception,
- refuses to build unless `EXPO_PUBLIC_API_URL` is the hosted https server.

Your everyday `npm run prebuild:ios` Release builds keep the developer tools.
