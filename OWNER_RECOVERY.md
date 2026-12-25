# Owner password recovery

Alpha OS supports two optional recovery channels: SMTP email and the official
Telegram Bot API. Both are free application features; delivery may still be
subject to the provider's normal account limits. No paid OTP gateway is used.
Until at least one channel is configured and verified by the owner, password
recovery is not available.

## First-time owner initialization

Before the first launch, set `AUTH_SESSION_SECRET` and `OWNER_SETUP_TOKEN` in
the project-root `.env` file to separate random values of at least 32
characters. Open `/setup`, provide the one-time operator token and create the
owner identity. A successful setup permanently locks public registration and
redirects to `/login`; setup does not create a session. The server also
persists a singleton setup-lock row, so removing the owner row does not reopen
registration. Restore the owner from a database backup or use a documented,
operator-authorized offline recovery procedure; do not delete the lock row to
re-enable public setup.

An owner email address and SMTP configuration are optional for creating the
account and signing in. Use the owner username and the separate password chosen
during setup. Password recovery requires a provider and a verified contact;
it is unavailable until configured.

## Configure recovery delivery

SMTP and Telegram credentials can be entered after sign-in under **Settings →
Recovery delivery configuration**. Saved provider secrets are encrypted in
SQLite with AES-256-GCM and never returned to the browser. Keep
`AUTH_SESSION_SECRET` stable: changing it invalidates sessions and prevents
decrypting saved recovery secrets until they are re-entered. Values can
alternatively be supplied by the server-side environment as described below;
those values are used when no in-app recovery configuration row has been
saved.

Never put these values in `NEXT_PUBLIC_*` variables, screenshots, or source
control. `AUTH_SESSION_SECRET` (at least 32 characters) is used to HMAC OTPs
and IP identifiers before persistence and to derive the recovery-credential
encryption key.

### Email using SMTP

Configure all of the following:

```ini
EMAIL_SMTP_HOST=
EMAIL_SMTP_PORT=587
EMAIL_SMTP_USER=
EMAIL_SMTP_PASSWORD=
EMAIL_FROM=
```

The owner enters and verifies the recovery address in **Settings → Recovery
Methods**. Recovery is enabled only after the emailed code is verified.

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
2. Enter the token in **Settings → Recovery delivery configuration**, or set
   `TELEGRAM_BOT_TOKEN` in the server environment.
3. Enter a random webhook secret of at least 32 URL-safe characters in
   Settings or set `TELEGRAM_WEBHOOK_SECRET` in the environment.
4. Set `OWNER_RECOVERY_PUBLIC_URL` in Settings or the server environment to a
   public HTTPS origin, for example `https://alpha.example.com`. Telegram must
   be able to reach `/api/auth/recovery/telegram/webhook`; localhost and
   private-network URLs do not work. Configure the reverse proxy to forward
   that path and request headers unchanged.
5. Optionally set a numeric `TELEGRAM_OWNER_CHAT_ID` in Settings or environment
   if pairing should be restricted to a chat ID known in advance.
6. Sign in to Alpha OS and open **Settings → Recovery Methods → Generate pairing
   link**. Open the generated bot link and press **Start** before the challenge
   expires. The authenticated settings action registers the webhook with
   Telegram and the challenge binds the private chat to the owner account.

The owner must start the bot; Telegram bots cannot initiate a private chat.
Pairing uses a random, expiring, single-use deep-link challenge and accepts
private chats only. Later recovery codes are sent with Telegram's official
`sendMessage` API. The bot token is never returned to frontend code.

## Use recovery

While signed out, choose **Forgot password?**, enter the owner username or
email, select Email or Telegram, and enter the received eight-digit code. Only
verified contacts can receive codes. The UI does not reveal whether the
selected method is enrolled or whether delivery succeeded, to avoid account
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
`OwnerSetupLock`, `OwnerRecoveryConfig`, `OwnerSecurityConfig`,
`RecoveryChallenge`, and `RecoveryAudit` tables. Existing owners remain valid
with no recovery contact, and no application or trading rows are reset. Apply
the schema using the project's backup-first safe migration runner:

```powershell
bun run scripts\db_migrate.ts
```

The database stores authenticated ciphertext for provider secrets and HMAC
hashes of OTPs and pairing challenges, not OTP plaintext. Temporary OTP
destinations are cleared after use or delivery failure. Audit rows contain
channel, event, and a keyed IP hash, never codes.

- **SMTP not configured/unavailable:** configure all five SMTP fields and use
  the provider's current host, port, TLS mode, and App Password.
- **Email not arriving:** check spam/quarantine and provider sending limits;
  confirm the sender address is authorized. Retry after the resend cooldown.
- **Telegram pairing incomplete:** start the recovery bot using the fresh link,
  verify the app has public HTTPS, and check the webhook secret and forwarded
  route. Generate another link after an expired challenge.
- **Telegram delivery failure:** ensure the bot has been started in a private
  chat and that the verified chat is still accessible.
- **No channel verified:** recovery cannot be enabled from the login screen.
  Configure and verify at least one method while authenticated.

Do not claim delivery is working based only on environment configuration or
the SMTP health check. Confirm receipt of the enrollment OTP through the
intended provider.
