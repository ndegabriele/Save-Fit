# Accounts, plans and billing

How Save Fit sells conversions (a "conversion" is one video turned into a workout) and how the server enforces the allowance.

## The pieces

| Piece | Where | What it does |
|---|---|---|
| Account | `server/src/accounts.ts` | Every install gets an anonymous account on first launch (no sign-in needed). Holds the plan, this period's usage and bought credits. Stored in the server's SQLite database `DATA_DIR/savefit.db` (an old `accounts.json` is moved in on first start and renamed `.migrated`). |
| Sign in with Apple (optional) | `server/src/apple.ts`, `apps/mobile/src/lib/apple-sign-in.ts` | Attaches an Apple ID to the account, so the plan and credits follow the person to a new phone. The server checks Apple's token signature itself. |
| Plans and products | `server/src/plans.ts` (allowances, product ids), `apps/mobile/src/lib/plans.ts` (fallback prices, links) | **Placeholders** until pricing is final. Allowances come from the server, so changing them needs no app update. |
| Purchases | `apps/mobile/src/lib/purchases.ts` (RevenueCat SDK), `server/src/revenuecat.ts` | RevenueCat handles the App Store and Google Play with one SDK, validates receipts and tells the server what each account owns (webhook + a sync after each purchase). |
| Allowance check | `server/src/index.ts` (`chargeImport`) | Each import takes one conversion: from the allowance first, then from credits. A failed import gives it back. Past the limit the server answers **402** with `code: "allowance"` and the app opens the paywall. |

Screens: Settings → account row → **Account** (`src/app/account.tsx`), **Paywall** (`src/app/paywall.tsx`), **Get more workouts** (`src/app/credits.tsx`). Save a workout shows what's left above the Save button.

## Plans (placeholders)

| Plan | Price | Allowance |
|---|---|---|
| Free | — | 1 conversion a week (`FREE_CONVERSIONS`) |
| Save Fit Plus monthly (`savefit.plus.monthly`) | €4.99 / month | 30 a month (`PLUS_CONVERSIONS`) |
| Save Fit Plus yearly (`savefit.plus.yearly`) | €24.99 / year, first year €14.99 (introductory offer) | 30 a month, refilled on the purchase day each month |
| Pack `savefit.credits.10` | €2.99 | +10, never expire |
| Pack `savefit.credits.25` | €5.99 | +25, never expire |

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
- Build flag `SAVEFIT_IOS_SIGNIN=1` adds the Sign in with Apple capability (needs a paid Apple account). `npm run prebuild:ios:store` turns on every paid-account capability (share sheet, Health, Sign in with Apple).

## API

All under `/v1`, with `X-User-Token: <session>`:

- `POST /v1/account/register` → `{ token, account }` (anonymous account; 20 an hour per address)
- `GET /v1/account`, `PATCH /v1/account { name }`, `DELETE /v1/account`
- `POST /v1/account/apple { identityToken, name, authorizationCode }` → `{ token, switched, account }`. `switched` (with a new `token`) when that Apple ID already had an account: this phone moves to it, credits move across, and the app re-sends the store receipt so a plan bought while anonymous follows. The code is swapped for a refresh token, kept only for revocation.
- `DELETE /v1/account` also revokes Sign in with Apple and deletes the RevenueCat customer (best effort, after the account is gone).
- `POST /v1/account/sign-out`
- `POST /v1/account/sync` → re-reads purchases from RevenueCat
- `POST /v1/account/dev-purchase { product }` (only with `BILLING_DEV_PURCHASES=on`)
- `POST /webhooks/revenuecat` (outside `/v1`; checks the `Authorization` header against `REVENUECAT_WEBHOOK_AUTH`)

## How the app buys

- Prices always come from the store. A store build never sells at the placeholder prices: until the store answers, the buy button says "Loading prices…" / "Can't reach the store. Try again".
- Intro offer (yearly launch price): on iOS it's only shown when RevenueCat says this Apple ID is eligible (unknown counts as not eligible). The words ("for the first year") come from the store's offer period.
- Pending purchases (Ask to Buy, bank approval) show "Waiting for approval", not an error. "Already purchased" restores instead.
- After a purchase the app re-checks the server up to 4 times (~9 s) until the plan or credits show; if the webhook is slower, it says the plan can take a minute.

## Before launch (server on Fly)

- `fly secrets set BILLING=on REVENUECAT_SECRET_KEY=… REVENUECAT_WEBHOOK_AUTH=… APPLE_TEAM_ID=… APPLE_KEY_ID=… APPLE_PRIVATE_KEY=…`; make sure `BILLING_DEV_PURCHASES` is NOT set.
- RevenueCat → Webhooks → `https://<server>/webhooks/revenuecat` with the same Authorization value. Keep "Restore behavior" on *Transfer to new App User ID* (anonymous accounts rely on Restore to get a plan back).
- Real `EXPO_PUBLIC_PRIVACY_URL` and Terms (the privacy default is now the server page `wod-api.fly.dev/privacy`) in the app, and the same privacy URL in App Store Connect.
- Store build with `npm run prebuild:ios:store` (Sign in with Apple capability).

## Known limits

- Accounts live in one JSON file: fine for one server; move to Postgres before running several.
- Signed-in accounts sync their library across devices (see `docs/SYNC.md`); anonymous accounts keep it on the phone.
- An import that was running when the server restarted isn't refunded.
- Refunded credit packs aren't taken back (RevenueCat reports them, we don't act on it yet).
- Delete account or sign out gives the phone a fresh free account, so the weekly free workout can be farmed by deleting and recreating (20 new accounts a day per network). Apple's App Attest / DeviceCheck would close this.
- Android has no Sign in with Apple button; accounts there stay anonymous until Google sign-in is added (purchases still come back with Restore).
