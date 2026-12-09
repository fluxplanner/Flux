# Student reminders — go-live

Settings → **Reminders** gives students four free ways to hear about work due
soon: phone notifications, their phone calendar, a Telegram bot and a Discord
bot. The tab stays hidden until at least one of these is switched on.

| Channel | Flag | Sent by |
| --- | --- | --- |
| Phone notifications | `enable_web_push` | `notify-push` (hourly cron) |
| Phone calendar | `enable_ical_subscribe` | `ical-feed` (the calendar app fetches it) |
| Telegram, Discord | `enable_chat_bots` | `notify-push` + `chat-bot` |
| Bots answer questions with AI | `enable_chat_bot_ai` | `chat-bot` (25 questions/student/day) |

**Rules (server-side):** at most one reminder a day per channel, from 15:00
(`REMIND_AT`) to 21:00 in `PUSH_TZ` (America/Detroit), only when something is
due today or tomorrow. The student's quiet hours and their "due soon" alert
setting are respected.

**Canvas:** a student who saved a Canvas key to their account (Settings →
Canvas, not "this session only") also hears about Canvas work the planner
hasn't imported yet, and stops hearing about work already handed in.
`notify-push` asks Canvas (`/api/v1/planner/items`) for that student before
each reminder; it only changes the message, never the planner. Turn it off
with the function secret `CANVAS_REMINDERS=off`.

## 1. Database + functions (once)

1. Apply migration `20261203120000_student_reminders.sql`.
2. Deploy, all with **verify_jwt off** (they prove callers themselves):
   `ical-feed`, `notify-push`, `chat-bot`.
   `ical-feed` was deployed with verify_jwt **on**, which is why every
   calendar subscription got a 401 and never filled.
3. Make a random cron secret. Store it in Vault as `flux_cron_secret` and as
   the function secret `CRON_SECRET` (the same value in both).

## 2. Phone notifications

1. `npx web-push generate-vapid-keys`
2. Function secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
   `VAPID_SUBJECT=mailto:<owner address>`.
3. Put the **public** key in `CONFIG.vapidPublicKey` in
   `public/js/flux-reminders.js`, then `npm run build:web`.
4. Turn on `enable_web_push`.

## 3. Phone calendar

Turn on `enable_ical_subscribe`. The feed is now built from the live planner
on every fetch, so students never have to press Publish again.

## 4. Telegram bot

1. In Telegram, message **@BotFather** → `/newbot` → pick a name and a
   username ending in `bot`. It replies with a token.
2. Function secrets: `TELEGRAM_BOT_TOKEN=<token>`,
   `TELEGRAM_WEBHOOK_SECRET=<any long random string>`.
3. Point Telegram at Flux (one time):
   ```bash
   curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
     --data-urlencode "url=https://lfigdijuqmbensebnevo.supabase.co/functions/v1/chat-bot/telegram" \
     --data-urlencode "secret_token=<TELEGRAM_WEBHOOK_SECRET>" \
     --data-urlencode 'allowed_updates=["message"]'
   ```
4. Put the bot's username in `CONFIG.telegramBot`, then `npm run build:web`.

## 5. Discord bot

1. discord.com/developers → **New Application**. Copy the **Application ID**
   and **Public Key** (General Information) and a **Bot token** (Bot → Reset
   Token).
2. Function secrets: `DISCORD_APP_ID`, `DISCORD_PUBLIC_KEY`,
   `DISCORD_BOT_TOKEN`.
3. General Information → **Interactions Endpoint URL**:
   `https://lfigdijuqmbensebnevo.supabase.co/functions/v1/chat-bot/discord`
   (Discord checks it immediately; it must be deployed first).
4. Register the commands:
   `DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... node scripts/discord-register-commands.mjs`
5. Make a Flux Discord server, invite the bot (OAuth2 → URL Generator →
   scopes `bot` + `applications.commands`), and make a never-expiring invite
   link. A bot can only DM people who share a server with it.
6. Put the invite in `CONFIG.discordInvite`, then `npm run build:web`.

`enable_chat_bots` is on for everyone (2026-12-09). It was first on for one
school only, but most accounts have no school saved and the rest spell it
several ways, so almost nobody could see the page Discord sends them to.

## Rollback

Turn the flag off — the row disappears from Settings and `notify-push` /
`chat-bot` stop sending. The migration header lists the SQL to remove the
tables.
