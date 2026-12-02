# Accounts, plans and billing

How Save Fit sells conversions (a "conversion" is one video turned into a workout) and how the server enforces the allowance.

## The pieces

| Piece | Where | What it does |
|---|---|---|
| Account | `server/src/accounts.ts` | Every install gets an anonymous account on first launch (no sign-in needed). Holds the plan, this period's usage and bought credits. Stored in `DATA_DIR/accounts.json`. |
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

## App settings (`apps/mobile/.env`)

- `EXPO_PUBLIC_REVENUECAT_IOS_KEY` / `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`: RevenueCat public keys (safe to ship). A Test Store key (`test_…`) works before App Store Connect is set up.
- `EXPO_PUBLIC_TERMS_URL`, `EXPO_PUBLIC_PRIVACY_URL`.
- Build flag `SAVEFIT_IOS_SIGNIN=1` adds the Sign in with Apple capability (needs a paid Apple account). `npm run prebuild:ios:store` turns on every paid-account capability (share sheet, Health, Sign in with Apple).

## API

All under `/v1`, with `X-User-Token: <session>`:

- `POST /v1/account/register` → `{ token, account }` (anonymous account; 20 an hour per address)
- `GET /v1/account`, `PATCH /v1/account { name }`, `DELETE /v1/account`
- `POST /v1/account/apple { identityToken, name }` → may return a new `token` when that Apple ID already had an account (this phone switches to it; credits move across)
- `POST /v1/account/sign-out`
- `POST /v1/account/sync` → re-reads purchases from RevenueCat
- `POST /v1/account/dev-purchase { product }` (only with `BILLING_DEV_PURCHASES=on`)
- `POST /webhooks/revenuecat` (outside `/v1`; checks the `Authorization` header against `REVENUECAT_WEBHOOK_AUTH`)

## Known limits

- Accounts live in one JSON file: fine for one server; move to Postgres before running several.
- Workouts stay on the phone. Signing in carries the plan and credits, not the library.
- An import that was running when the server restarted isn't refunded.
- Android has no Sign in with Apple button; accounts there stay anonymous until Google sign-in is added (purchases still come back with Restore).
