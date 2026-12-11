# Accounts, plans and billing

How wodstash sells conversions (a "conversion" is one video turned into a workout) and how the server enforces the allowance.

## The pieces

| Piece | Where | What it does |
|---|---|---|
| Account | `server/src/accounts.ts` | Every install gets an anonymous account on first launch (no sign-in needed). Holds the plan, this period's usage and bought credits. Stored in the server's SQLite database `DATA_DIR/wodstash.db` (an old `accounts.json` is moved in on first start and renamed `.migrated`). |
| Sign in with Apple (optional) | `server/src/apple.ts`, `apps/mobile/src/lib/apple-sign-in.ts` | Attaches an Apple ID to the account, so the plan and credits follow the person to a new phone. The server checks Apple's token signature itself. |
| Plans and products | `server/src/plans.ts` (allowances, product ids), `apps/mobile/src/lib/plans.ts` (fallback prices, links) | Prices decided 11 Dec 2026 (below). Allowances come from the server, so changing them needs no app update. |
| Purchases | `apps/mobile/src/lib/purchases.ts` (RevenueCat SDK), `server/src/revenuecat.ts` | RevenueCat handles the App Store and Google Play with one SDK, validates receipts and tells the server what each account owns (webhook + a sync after each purchase). |
| Allowance check | `server/src/index.ts` (`chargeImport`) | Each import takes one conversion: from the allowance first, then from credits. A failed import gives it back. Past the limit the server answers **402** with `code: "allowance"` and the app opens the paywall. |

Screens: Settings → account row → **Account** (`src/app/account.tsx`), **Paywall** (`src/app/paywall.tsx`), **Get more workouts** (`src/app/credits.tsx`). Save a workout shows what's left above the Save button.

## Plans

| Plan | Price | Allowance |
|---|---|---|
| Free | — | 1 conversion a week (`FREE_CONVERSIONS`) |
| wodstash plus monthly (`wodapp.plus.monthly`) | €4.99 / month, 3-day free trial | 20 a month (`PLUS_CONVERSIONS`) |
| wodstash plus yearly (`wodapp.plus.yearly`) | €39.99 / year, 3-day free trial | 20 a month, refilled on the purchase day each month |
| Free trial (either plan) | free for 3 days, then the plan's price | 5 in total (`TRIAL_CONVERSIONS`); the full 20 starts with the first payment |
| Pack `wodapp.credits.10` | €2.99 | +10, never expire |
| Pack `wodapp.credits.25` | €5.99 | +25, never expire |

Real prices are set in App Store Connect / Play Console; the app shows the store's price in the buyer's currency. The euro amounts in `apps/mobile/src/lib/plans.ts` only show when the store can't be reached.

## Server settings (`server/.env`)

- `BILLING=on` refuses imports past the allowance. Off (default) counts usage but never blocks, so local testing isn't interrupted.
- `BILLING_DEV_PURCHASES=on` lets the paywall "buy" with no store (button says "Test purchase"). Never in production.
- `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_AUTH`, `REVENUECAT_ENTITLEMENT` (default `plus`).
- `APPLE_BUNDLE_ID` must match the app's bundle id for Sign in with Apple.
- `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (a Sign in with Apple key: developer account → Keys → +, tick Sign in with Apple; paste the .p8 with `\n` for line breaks). Needed so deleting an account revokes the person's Sign in with Apple tokens, which Apple requires (TN3194). Without them sign-in works but revocation is skipped (logged).

## App settings (`apps/mobile/.env`)

- `EXPO_PUBLIC_REVENUECAT_IOS_KEY` / `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`: RevenueCat public keys (safe to ship). A Test Store key (`test_…`) works before App Store Connect is set up.
- `EXPO_PUBLIC_TERMS_URL`, `EXPO_PUBLIC_PRIVACY_URL`.
- Build flag `WODSTASH_IOS_SIGNIN=1` adds the Sign in with Apple capability (needs a paid Apple account). `npm run prebuild:ios:store` turns on every paid-account capability (share sheet, Health, Sign in with Apple).

## API

All under `/v1`, with `X-User-Token: <session>`:

- `POST /v1/account/register` → `{ token, account }` (anonymous account; 20 an hour per address)
- `GET /v1/account`, `PATCH /v1/account { name }`, `DELETE /v1/account`
- `POST /v1/account/apple { identityToken, name, authorizationCode }` → `{ token, switched, account }`. `switched` (with a new `token`) when that Apple ID already had an account: this phone moves to it, credits move across, and the app re-sends the store receipt so a plan bought while anonymous follows. The code is swapped for a refresh token, kept only for revocation.
- `DELETE /v1/account` also revokes Sign in with Apple and deletes the RevenueCat customer (best effort, after the account is gone).
- `POST /v1/account/sign-out`
- `POST /v1/account/sync` → re-reads purchases from RevenueCat
- `POST /v1/account/dev-purchase { product, trial? }` (only with `BILLING_DEV_PURCHASES=on`)
- `POST /webhooks/revenuecat` (outside `/v1`; checks the `Authorization` header against `REVENUECAT_WEBHOOK_AUTH`)

## Free trial

- Set up in App Store Connect as an **introductory offer** on both subscriptions: Free, 3 days, new subscribers only. Apple gives it once per Apple ID per subscription group, so someone who had a trial on monthly doesn't get another on yearly. On Google Play it's a free-trial phase on each base plan's offer.
- The paywall shows the trial only when the store says this person can have it. Picking a plan with a trial opens the trial step (`TrialTimeline`: today, the reminder, the day the plan starts) with its own Start button, renewal terms and Terms / Privacy / Restore.
- The server learns about the trial from RevenueCat (`period_type: trial`): `account.trial` is true, the allowance is `TRIAL_CONVERSIONS`, and the first payment resets the period to the full monthly allowance. A cancelled trial ends on its date with no grace days.
- Reminder: `apps/mobile/src/lib/trial-reminder.ts` schedules a local notification (expo-notifications, no push) a little over a day before the trial ends, moved into 9:00–21:00 local. It asks for notification permission right after the trial starts, follows the server's end date, and is removed when the trial is cancelled, paid or the account changes. Tapping it opens Plan.
- Test without a store: with `BILLING_DEV_PURCHASES=on`, the trial step's button starts a 3-day test trial (`dev-purchase { product, trial: true }`).

## How the app buys

- Prices always come from the store. A store build never sells at the placeholder prices: until the store answers, the buy button says "Loading prices…" / "Can't reach the store. Try again".
- Intro offers (the free trial, or any paid intro price later): on iOS only shown when RevenueCat says this Apple ID is eligible (unknown counts as not eligible). The words come from the store's offer period. If Apple applies a trial the paywall couldn't confirm, the app still sets the reminder from the server's trial end.
- The amount billed is always the biggest price on screen; "Both plans start with 3 days free" is smaller (App Review 3.1.2).
- Pending purchases (Ask to Buy, bank approval) show "Waiting for approval", not an error. "Already purchased" restores instead.
- After a purchase the app re-checks the server up to 4 times (~9 s) until the plan or credits show; if the webhook is slower, it says the plan can take a minute.

## Before launch (server on Fly)

- `fly secrets set BILLING=on REVENUECAT_SECRET_KEY=… REVENUECAT_WEBHOOK_AUTH=… APPLE_TEAM_ID=… APPLE_KEY_ID=… APPLE_PRIVATE_KEY=…`; make sure `BILLING_DEV_PURCHASES` is NOT set.
- RevenueCat → Webhooks → `https://<server>/webhooks/revenuecat` with the same Authorization value. Keep "Restore behavior" on *Transfer to new App User ID* (anonymous accounts rely on Restore to get a plan back).
- Real `EXPO_PUBLIC_PRIVACY_URL` and Terms (the privacy default is now the server page `wod-api.fly.dev/privacy`) in the app, and the same privacy URL in App Store Connect.
- Store build with `npm run prebuild:ios:store` (Sign in with Apple capability).

## Known limits

- Accounts live in one SQLite file: fine for one server; move to Postgres before running several.
- Signed-in accounts sync their library across devices (see `docs/SYNC.md`); anonymous accounts keep it on the phone.
- An import that was running when the server restarted is refunded at the next start (pending markers in DATA_DIR).
- Refunded credit packs are taken back (RevenueCat CANCELLATION on a pack), never below zero: workouts already saved from them stay.
- Delete account or sign out gives the phone a fresh free account, so the weekly free workout can be farmed by deleting and recreating (20 new accounts a day per network). Apple's App Attest / DeviceCheck would close this.
- Android has no Sign in with Apple button; accounts there stay anonymous until Google sign-in is added (purchases still come back with Restore).
