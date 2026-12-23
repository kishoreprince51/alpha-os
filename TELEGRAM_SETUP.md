# TELEGRAM SETUP — The CEO's Outbound Channel

Telegram is **communication only**: briefings, alerts, recommendations.
No order can ever be placed through Telegram.

## Connect in 3 steps (Office → Telegram tab)

1. **Create the bot.** In Telegram, message **@BotFather** → `/newbot` →
   follow the prompts → copy the **bot token**
   (looks like `123456789:AAF3xY…`).
2. **Get your chat id.** Send any message to your new bot, then open
   `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and copy the
   numeric `"chat":{"id":…}` value (or ask **@userinfobot** for your id).
3. **Connect.** Office → Telegram tab → paste token + chat id → **Connect**.
   The server verifies the pair with a live probe message before saving.

## What the CEO sends (when enabled)

| Message | When |
|---|---|
| Morning briefing | once per IST day, after the 08:00 (or boot catch-up) briefing |
| Significant move alert | monitor cycle flags a ±1.5 % move on a top-12 stock |
| Final recommendation | committee decision (BUY/SELL) with entry/SL/target/R:R/max loss |
| Risk warning | kill switch, data-provider outage, halted research |
| End-of-day report | after the 15:30–17:30 IST review |

Message discipline: timestamped, concise, always signed
`— CEO, Project Alpha (research only, not advice)`. Website and Telegram show
the same recommendation ids (the noticeboard post payload carries
`sessionId` + `recommendationId`).

## Delivery rules (server-enforced)

- **Quiet hours** (default 23:00–08:00 IST): messages are skipped and logged
  `SKIPPED_QUIET`. Configurable.
- **Minimum gap** (default 30 min) between sends — prevents spam bursts;
  excess attempts log `THROTTLED`.
- **Every attempt is logged** in `TelegramDelivery` (kind, status, error) and
  visible in the UI's delivery log. Failures are shown, never hidden.

## Security

- The bot token is stored **server-side only** (`TelegramConfig` table).
  The API returns a masked hint (`…7f2a`), never the token; it is not in the
  client bundle, not in logs.
- The connect endpoint validates token shape (`\d{6,}:[A-Za-z0-9_-]{20,}`) and
  chat-id shape (numeric) and probes `getMe` + a real send before persisting.
- Treat the bot token like a password; anyone holding it can message as your
  bot. Rotate via @BotFather (`/revoke`) if exposed.
- The bot only **sends**. Project Alpha never reads group chatter and never
  executes anything from a Telegram message.

## Managing the connection

- **Send test message** — verifies end-to-end delivery.
- **Pause / Resume** — disables sends without losing credentials.
- **Disconnect** — disables the channel (credentials kept server-side for
  quick re-enable; clear them in Settings → integrations if you want full
  removal).
- Configure quiet hours & minimum gap from the same panel
  (POST `/api/telegram {action:"configure", quietStartH, quietEndH, minGapMin}`).

## Not connected yet?

The panel shows an honest **NOT CONNECTED** state and the CEO's messages
remain fully available on the Office noticeboard — nothing is lost, and
nothing pretends to have been delivered.
