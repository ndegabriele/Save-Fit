# Hosting the wodstash server on Fly.io

The server runs on one always-on Fly.io machine in Frankfurt (1 GB memory, 10 GB disk), about $8–10 a month
before Claude usage. Your keys live in Fly's encrypted secrets store: never in the app, the repo, or a chat.

Plan and reasons: "Putting the wodstash server online" (project doc). Settings: `server/fly.toml`.
Protections: `server/src/guard.ts`.

## What you need

- A Fly.io account with a card (fly.io → Sign up).
- An Anthropic key just for the hosted server (step 1).
- A Mac terminal. About 15 minutes.

## 1. Make a production Claude key with a spending limit

1. console.anthropic.com → **Workspaces** → **Create workspace** → name it `wodstash production`.
2. In that workspace: **Limits** → set a **monthly spend limit** (for example $50). The bill can't go past it,
   whatever happens on the server.
3. **API keys** → **Create key** in that workspace. Copy it; you'll paste it in step 4 only.

Don't reuse the key you test with on your Mac, so you can turn one off without breaking the other.

## 2. Install Fly's tool and sign in

```sh
brew install flyctl
fly auth login
```

## 3. Create the app and its disk

From the repo's `server` folder:

```sh
cd server
fly launch --no-deploy --copy-config --name wod-api --region fra
fly volumes create savefit_data --region fra --size 10 --snapshot-retention 14
```

The volume name `savefit_data` predates the name wodstash. Fly volumes can't be renamed, so it stays (it must match `source` in `fly.toml`).

If `wod-api` is taken, pick another name (e.g. `wod-api-nick`) and change `app = ` in `fly.toml` to match.
If `fly launch` asks to tweak settings or add a database, say **no**: `fly.toml` already has everything.

## 4. Store the keys as secrets

Type these yourself. The values go straight to Fly's vault; nobody can read them back, not even from the dashboard.

```sh
fly secrets set ANTHROPIC_API_KEY=sk-ant-...your-production-key...
```

Later, for in-app purchases (with `BILLING = "on"` in `fly.toml`):

```sh
fly secrets set REVENUECAT_SECRET_KEY=sk_... REVENUECAT_WEBHOOK_AUTH=$(openssl rand -hex 24)
fly secrets list    # shows names and dates only, never values
```

To change a key, run `fly secrets set` again (the server restarts with the new one). To remove: `fly secrets unset NAME`.

## 5. Deploy

```sh
fly deploy
fly status
curl https://wod-api.fly.dev/health
```

`/health` should answer `{"ok":true,"engine":"claude","userKeys":false}`.

## 6. Point the app at it

In `apps/mobile/.env`:

```
EXPO_PUBLIC_API_URL=https://wod-api.fly.dev
```

Then prebuild and build Release from Xcode as usual (see the testing steps). With an `https` address the build drops
iOS's "allow plain HTTP anywhere" exception, and Settings hides the AI account key (the server pays for Claude).
Settings → Server can still point at your Mac for testing.

## Day to day

- **Logs**: `fly logs`. Each import prints a `[cost]` line. `[spend] Daily cap reached` means imports paused.
- **Daily cap**: `DAILY_SPEND_CAP_USD` in `fly.toml` (default $15/day of Claude on the server's key). Past it, the
  app says "wodstash is very busy right now" until midnight UTC. Change it and `fly deploy`.
- **Limits**: per account 3 imports a minute and 15 an hour; 20 new accounts a day per network address; 240
  requests a minute per address. All in `fly.toml`.
- **Shared post cache**: a public post turned into a workout once is reused for everyone who saves it later
  (`[cost] ... from the shared post cache` in the logs, $0). Never for the user's own videos or when they add notes;
  a later read that sees more of the post (more stills, photos, a caption) runs again. Changing the prompt, model or
  effort starts a fresh cache. `POST_CACHE = "off"` turns it off; `POST_CACHE_DAYS` (60) is how long an answer is reused.
- **Cheaper model**: `CLAUDE_MODEL = "claude-haiku-5-5"` makes Haiku do the video call too; any answer it can't give
  is asked again of Sonnet (`CLAUDE_ESCALATE_MODEL`, `off` to stop). Check it first with `npm run model-test` on the Mac.
  Dec 14 test: Haiku alone scored 79–83% against Sonnet's 97% run-to-run, so Sonnet stays. Two helpers for Haiku:
  worked examples in its instructions (`/data/few-shot.json`, made on the Mac with `npm run model-test -- --save-few-shot`,
  `FEW_SHOT=off` to stop) and `CLAUDE_CHECK = "on"` (Haiku answers twice; if the answers differ, Sonnet answers).
- **Allowances**: `BILLING = "off"` while you test (counted, never blocked). Turn it on before the App Store.
- **Training data**: `DATASET = "on"` keeps each import's caption, notes and resulting workout (never a streamed
  post's stills) in `/data/dataset` for the small on-device model. Download it with
  `fly ssh sftp get /data/dataset/<file>` or ask Claude for a script. Set `"off"` to stop.
- **Backups**: Fly snapshots the disk daily and keeps 14 days (`fly volumes snapshots list`).
- **Deploys**: `fly deploy` lets running imports finish first (up to 100 s; new ones get "wodstash is updating,
  try again in a minute"). Anything cut off anyway is marked failed and refunded when the server starts again.
- **Privacy policy and support pages**: https://wod-api.fly.dev/privacy and /support (text in `src/legal.ts`). Set the
  contact address they show with `fly secrets set SUPPORT_EMAIL=you@example.com`. Use these URLs in App Store Connect.
- **Deleting an account** deletes its imports and uploaded videos from `/data` too.
- **Size up**: `fly scale memory 2048` if imports start queuing (about +$6/month).

## What the server protects against (src/guard.ts)

| Setting | Hosted value | What it stops |
|---|---|---|
| `ALLOW_USER_KEYS=off` | server's key only | keys being sent around; the check-key route is closed |
| `REQUIRE_ACCOUNT=on` | every import needs the app's account | anonymous scripts; each import is only visible to its owner |
| `ALLOW_DOWNLOADS=off` | link-download route closed | the server fetching social videos (the phone streams them) |
| `DAILY_SPEND_CAP_USD` | 15 | a runaway Claude bill (the Anthropic workspace limit is the backstop) |
| Rate limits | see above | scripts hammering imports or farming free accounts |

Not yet: proof that requests come from the real app (Apple App Attest, Google Play Integrity), and a database
instead of files on the disk, which is needed before running more than one machine.

## Old workouts from your Mac

Streamed workouts keep their covers on the phone and are fine. Workouts whose video or cover was stored on your
Mac's server (your own uploads, older downloaded imports) point at the Mac. To keep them, copy the Mac's
`server/data/jobs` folder to the new disk: `fly ssh sftp shell`, then `put` each folder into `/data/jobs/`.
