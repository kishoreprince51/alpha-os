# Owner password recovery

Alpha OS supports two optional recovery channels: SMTP email and the official
Telegram Bot API. Both are free application features; delivery may still be
subject to the provider's normal account limits. No paid OTP gateway is used.
Until at least one channel is configured and verified by the owner, password
recovery is not available.

## Configure server-side environment

Set values in the project-root `.env` file, then restart the application. Never
put these values in `NEXT_PUBLIC_*` variables, frontend code, screenshots, or
source control. Keep a strong `AUTH_SESSION_SECRET` (at least 32 characters):
it is used to HMAC OTPs and IP identifiers before persistence.

### Email using SMTP

Configure all of the following:

```ini
OWNER_RECOVERY_EMAIL=
EMAIL_SMTP_HOST=
EMAIL_SMTP_PORT=587
EMAIL_SMTP_USER=
EMAIL_SMTP_PASSWORD=
EMAIL_FROM=
```

`OWNER_RECOVERY_EMAIL` is an optional initial suggestion. The owner enters and
verifies the actual address in **Settings → Recovery Methods**. Recovery is
enabled only after the emailed code is verified.

Use your provider's SMTP hostname and authenticated account. Port `587` uses
STARTTLS; port `465` uses implicit TLS. For Gmail:

1. Enable 2-Step Verification on the Google account.
2. Create an **App Password** in Google Account security settings.
3. Use `smtp.gmail.com`, port `587` (or `465`), the full Gmail address as
   `EMAIL_SMTP_USER`, and the generated App Password as
   `EMAIL_SMTP_PASSWORD`.
4. Use the same mailbox as `EMAIL_FROM` unless your Gmail account is authorized
   to send as another address.

Do not use or request the account's normal Gmail password. The SMTP health
check in Settings verifies server connection/authentication without exposing
credentials; it does not send a test email. The verification action sends the
real enrollment message. SMTP misconfiguration and delivery failures are shown
as failures, never as successful delivery.

### Telegram Bot API

Use a dedicated bot for recovery rather than reusing the existing office bot.
The bot token is a credential that can control the bot; keep it in `.env`.

1. In Telegram, open **@BotFather**, send `/newbot`, choose a display name and
   username, then copy the token BotFather returns.
2. Set `TELEGRAM_BOT_TOKEN` to that token.
3. Set `TELEGRAM_WEBHOOK_SECRET` to a random URL-safe value at least 32
   characters long. For example, generate one with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

4. Set `OWNER_RECOVERY_PUBLIC_URL` to the app's public HTTPS origin, for example
   `https://alpha.example.com`. Telegram must be able to reach
   `/api/auth/recovery/telegram/webhook`; localhost and private-network URLs do
   not work. Configure the reverse proxy to forward that path and request
   headers unchanged.
5. Optionally set `TELEGRAM_OWNER_CHAT_ID` to a numeric private chat ID if
   pairing should be restricted to a chat ID known in advance. Leave it blank
   to bind the first private chat that proves the pairing challenge.
6. Sign in to Alpha OS and open **Settings → Recovery Methods → Generate pairing
   link**. Open the generated bot link and press **Start** before the challenge
   expires. The authenticated settings action registers the webhook with
   Telegram and the challenge binds the private chat to the owner account.

The owner must start the bot; Telegram bots cannot initiate a private chat.
Pairing uses a random, expiring, single-use deep-link challenge and accepts
private chats only. Later recovery codes are sent with Telegram's official
`sendMessage` API. The bot token is never returned to frontend code.

## Use recovery

While signed out, choose **Forgot password?**, enter the single-owner account
identifier `owner`, select Email or Telegram, and enter the received eight-digit
code. Only verified contacts can receive codes. The UI does not reveal whether
the selected method is enrolled or whether delivery succeeded, to avoid account
enumeration. Codes expire after five minutes, allow at most five verification
attempts, and cannot be reused. After code verification, set and confirm a new
password; all active sessions are revoked.

Resends are subject to a 60-second cooldown. Requests are rate-limited per
owner and channel; IP-specific recovery limits use forwarded IP headers only
when `RATE_LIMIT_TRUST_PROXY=1`. Set that flag only behind a reverse proxy that
overwrites client-supplied forwarding headers. The application proxy also
applies its own request limits.

## Storage and troubleshooting

Recovery adds nullable fields to the existing singleton `Owner` row, plus
`RecoveryChallenge` and `RecoveryAudit` tables. Existing owners remain valid
with no recovery contact, and no application or trading rows are reset. Apply
the schema using the project's backup-first safe migration runner:

```powershell
bun run scripts\db_migrate.ts
```

The database stores HMAC hashes of OTPs and pairing challenges, not OTP
plaintext. Temporary OTP destinations are cleared after use or delivery
failure. Audit rows contain channel, event, and a keyed IP hash, never codes.

- **SMTP not configured/unavailable:** check all six SMTP values and use the
  provider's current host, port, TLS mode, and App Password.
- **Email not arriving:** check spam/quarantine and provider sending limits;
  confirm `EMAIL_FROM` is authorized. Retry after the resend cooldown.
- **Telegram pairing incomplete:** start the recovery bot using the fresh link,
  verify the app has public HTTPS, and check the webhook secret and forwarded
  route. Generate another link after an expired challenge.
- **Telegram delivery failure:** ensure the bot has been started in a private
  chat and that the verified chat is still accessible.
- **No channel verified:** recovery cannot be enabled from the login screen.
  Configure and verify at least one method while authenticated.

Do not claim delivery is working based only on environment configuration or the
SMTP health check. Confirm receipt of the enrollment OTP through the intended
provider.
