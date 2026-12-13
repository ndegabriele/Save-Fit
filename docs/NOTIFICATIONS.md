# Notifications

## What we use, and why

**expo-notifications, local notifications only.** The app schedules each notification on the phone
itself (iOS `UNUserNotificationCenter`, Android `NotificationManager` + alarms). One JavaScript API for
both platforms, maintained by Expo for the SDK we're on, no third-party service, no server, no push
token, no account. Reminders still fire with no signal, in airplane mode, or if the server is down.

Rejected for now:
- **Push (APNs / FCM)** for reminders: the phone already knows the calendar, so a server round trip only
  adds failure points (tokens, delivery, a job runner) and data we'd have to declare. Needs the
  `aps-environment` entitlement, which personal-team builds can't sign.
- **OneSignal / Firebase Messaging / Notifee**: extra SDKs and vendors for things expo-notifications
  already does.

When we need server-sent notifications (an import that finished while the app was closed, account
notes that start on the server), add them to the same module: `getDevicePushTokenAsync()` gives the raw
APNs / FCM token, the server sends straight to Apple / Google (no Expo push service in between), and
`enableRemoteNotifications` in app.config goes on. Users keep the same two switches.

## The two kinds

| Kind | Settings switch | Android channel | Code |
| --- | --- | --- | --- |
| Workout-day reminders | Notifications → Workout reminders (+ Remind me at) | `workouts` | `src/lib/workout-reminders.ts`, rules in `src/lib/day-reminders.ts` |
| Important updates (free trial ending, later other account news) | Notifications → Important updates | `account` | `src/lib/trial-reminder.ts` |

Shared plumbing (permission, channels, scheduling, tap → page) is `src/lib/notifications.ts`. Add new
kinds there; never call expo-notifications directly from a screen.

## Workout reminder rules

- One notification per day that has planned workouts, not one per workout.
- At the person's time (default 08:00, 05:00 to 12:00 in 30-min steps), or an hour before the day's
  first workout when that's earlier, never before 05:00.
- None for a day whose reminder time has already passed, for deleted workouts, or for a workout already
  played that day.
- The next 14 days are scheduled (iOS keeps 64 pending per app). Rescheduled whenever plans, workouts,
  played sessions or the settings change (including changes synced from another device), and when the
  app comes to the foreground.
- Tap opens the workout (one) or Home (several).
- Settings don't sync, so each phone has its own switches; two signed-in phones both remind.

## Permission

Never asked at launch. Asked the first time a workout is planned (reminders on by default), when the
free trial starts, or when a switch is turned on. A switch only shows on when the phone will actually
deliver; after a "Don't allow", turning it on opens the phone's settings.

## Android

The small icon is `apps/mobile/assets/notification-icon.png` (white silhouette of the app mark, tinted
lime by the plugin's `color`). `POST_NOTIFICATIONS` (Android 13+) is added by the plugin; the dialog
appears once a channel exists, which `askToNotify` makes sure of. Reminders use inexact alarms, so they
may arrive a few minutes late; fine for a day reminder and needs no exact-alarm permission.
