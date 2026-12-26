# Field Encryption and Telegram Token Rotation

Date: 2026-12-26.

## Scope

This control encrypts Telegram bot tokens at rest (`TelegramConfig.botToken` and `CompanionBotConfig.botToken`). It does **not** encrypt the SQLite file, RAG documents/vectors, ledger tables, audit logs, backups, or the existing `OwnerRecoveryConfig` credentials. Those remain open security work.

## Design

- Algorithm: AES-256-GCM (authenticated encryption), random 96-bit IV per value.
- Format: `enc:v1:<keyId>:<iv>:<tag>:<ciphertext>`; parts are base64url.
- AAD: `alpha-os:<context>:<keyId>`, with context `telegram.botToken` or `companion.botToken`. A ciphertext moved to another field fails authentication.
- Code: `src/lib/crypto/field-cipher.ts`, `src/lib/telegram-token.ts`.
- Keys are read from environment variables only, never from the repository or database.

## Key configuration

```bash
# 32 random bytes, base64, per key id
DATA_ENCRYPTION_KEYS="v1:<base64-32-bytes>,v2:<base64-32-bytes>"
DATA_ENCRYPTION_ACTIVE_KEY="v2"
# or a single key (key id "default"):
DATA_ENCRYPTION_KEY="<base64-32-bytes>"
```

Generate a key: `node -e 'console.log(require("crypto").randomBytes(32).toString("base64"))'`.

Save these values in the deployment secret store. They are required in the app runtime for Telegram connect, send, poll and status reads of sealed tokens. CI runs `scripts/test_field_cipher.mjs` with generated test keys only.

## Behavior when keys are missing or invalid

- Telegram connect (`telegramConnect`) fails before any network call; nothing is stored.
- Reading a sealed token without a valid key throws `SecretBoxError` (`ENCRYPTION_KEY_UNAVAILABLE`, `ENCRYPTION_KEY_INVALID`, `CIPHERTEXT_KEY_UNKNOWN` or `CIPHERTEXT_DECRYPT_FAILED`).
- Outbound sends record `FAILED` with only the error code; the token and key are never logged or returned.
- Status shows `tokenProtection: "KEY_UNAVAILABLE"` and a null hint. It never shows ciphertext.
- Legacy plaintext rows remain readable and show `tokenProtection: "LEGACY_PLAINTEXT"` until migrated.
- If the database is restored without the matching key, old ciphertext cannot be recovered. Keep keys backed up separately from database backups.

## Migration and rotation procedure

1. Stop writers or take a database backup first.
2. Add the new key to `DATA_ENCRYPTION_KEYS` and set `DATA_ENCRYPTION_ACTIVE_KEY` to it. Keep the old key in the ring for the first run.
3. Run the idempotent script against the app database:

   ```bash
   DATA_ENCRYPTION_KEYS="v1:<old>,v2:<new>" DATA_ENCRYPTION_ACTIVE_KEY=v2 \
   DATABASE_URL=file:/path/to/app.db bun scripts/rotate_field_encryption.ts
   ```

   It seals legacy plaintext rows and re-encrypts rows using older keys. Output has counts and key ids only.
4. Verify login and Telegram status/send. Then remove the old key from `DATA_ENCRYPTION_KEYS` and restart the app.
5. If the old key is removed before rotation, sealed values with that key id fail closed and must be re-entered (reconnect Telegram).

## Telegram token lifecycle

- Connect validates the token format, calls Telegram `getMe`/`sendMessage`, then stores only the sealed value.
- Disconnect (`action: "disconnect"`) clears the token and bot username, disables delivery and polling, and writes `TELEGRAM_DISCONNECT` to the audit log.
- Rotation of the bot token itself: create a new token with BotFather, connect it (replaces the old value), then revoke the old token in BotFather.

## What remains open

- `OwnerRecoveryConfig` still uses its own AES-256-GCM `v1` format with a key derived from `AUTH_SESSION_SECRET` and has no rotation path.
- No full-database encryption, backup encryption or automated backup restore test.
- Slot for runtime key rotation endpoint not added; rotation is an operator script.
