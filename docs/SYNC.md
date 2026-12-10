# Cloud sync

Signed in with Apple, a person's library follows their account to every phone and iPad they sign in on. Anonymous accounts (not signed in) keep everything on the phone, as before.

## What syncs

| Synced | Not synced |
| --- | --- |
| Workouts, with every edit, trim, favourite, merge and "times played" | A workout whose import is still running (it syncs once it's ready) |
| Calendar plans | Settings (sounds, theme, coach voice…): each device keeps its own |
| Workout history | Links waiting in the inbox, intro seen |
| Pictures the phone kept for a workout (`local:covers/…`, `local:avatars/…`, `local:stills/…`) | The post's video: never stored, streamed from the original on each device |

Own-video workouts keep playing on every device: their video is on the server already, under the account's import.

## How it works

- **Server** (`server/src/sync.ts`, `sync-routes.ts`): one row per record (`sync_items`) in `DATA_DIR/wodstash.db`, keyed by account, kind and id, with the record's JSON, when it was changed (the phone's clock) and a revision number. A delete is a row with no data (a tombstone).
- `POST /v1/sync { since, changes }` saves the phone's changes, then answers with everything after revision `since` (500 at a time, `more` when there's another page). The phone's own changes aren't echoed back.
- **Conflicts**: the change made last wins, per record. A change older than the stored one is refused and the stored one comes back instead.
- `PUT/GET /v1/sync/files/<folder>/<name>`: pictures kept on a phone, private to the account (2 MB each, 500 MB an account).
- **App** (`apps/mobile/src/lib/cloud-sync.tsx`, rules in `sync-core.ts`, tests in `__tests__/sync.test.mjs`): remembers a fingerprint of each record as last synced (`wodstash-sync:<accountId>` in the kv store). A round sends records whose fingerprint changed and deletes for fingerprints with no record, then applies the server's changes, unless the phone changed that record while the request was out (its newer change goes next round and wins). Rounds run 2 s after a change, on returning to the app, on leaving it, and right after signing in. Offline, changes simply wait.
- **First sign-in on a phone that has workouts**: the account's library comes in first (it wins on the same record), then the phone's own records go up. Untouched sample workouts the account already has are dropped so they aren't listed twice.
- **Sign out**: the phone stops syncing; its workouts stay. **Delete account**: the synced library and pictures are deleted from the server; workouts stay on each device.

## Database

Accounts moved from `accounts.json` to SQLite (`node:sqlite`, built into Node 22) in the same change: on first start the server copies `accounts.json` in and renames it `accounts.json.migrated`. It's one file on the Fly volume, so still one machine; move to Postgres before running several.
