/**
 * Encrypt legacy Telegram bot tokens and rotate sealed tokens to the active key.
 *
 * Usage:
 *   DATA_ENCRYPTION_KEYS="v1:<old>,v2:<new>" DATA_ENCRYPTION_ACTIVE_KEY=v2 \
 *     DATABASE_URL=file:/path/to/app.db bun scripts/rotate_field_encryption.ts
 *
 * Safe to run repeatedly. Prints only counts and key ids, never tokens.
 * Fails closed if the key ring is missing, invalid, or lacks the key needed
 * to open an existing sealed row. Keep a database backup before rotating;
 * see docs/security/FIELD_ENCRYPTION.md for the recovery procedure.
 */
import { PrismaClient } from "@prisma/client";
import { SecretBoxError, encryptionKeyStatus, isSealed, rotateField, sealField } from "../src/lib/crypto/field-cipher";
import { readTelegramToken, sealTelegramToken } from "../src/lib/telegram-token";

function fail(message: string): never {
  console.error(`rotate_field_encryption: ${message}`);
  process.exit(1);
}

async function main() {
  if (!process.env.DATABASE_URL) fail("DATABASE_URL is required");
  const status = encryptionKeyStatus();
  if (!status.configured || !status.activeKeyId) fail("DATA_ENCRYPTION_KEY(S) is missing or invalid");
  const db = new PrismaClient();
  try {
    const row = await db.telegramConfig.findUnique({ where: { id: "singleton" } });
    const result = { activeKeyId: status.activeKeyId, telegramMigrated: 0, telegramRotated: 0, unchanged: 0, companionsMigrated: 0, companionsRotated: 0 };
    if (row?.botToken) {
      const stored = row.botToken;
      let next: string;
      if (!isSealed(stored)) {
        // Legacy plaintext token from before field encryption.
        readTelegramToken(stored); // validates via pass-through
        next = sealTelegramToken(stored);
        if (next === stored) fail("legacy token was not sealed");
        await db.telegramConfig.update({ where: { id: "singleton" }, data: { botToken: next } });
        result.telegramMigrated = 1;
      } else {
        const rotated = rotateField(stored, "telegram.botToken");
        if (rotated !== stored) {
          await db.telegramConfig.update({ where: { id: "singleton" }, data: { botToken: rotated } });
          result.telegramRotated = 1;
        } else {
          result.unchanged = 1;
        }
      }
    }
    const companions = await db.companionBotConfig.findMany();
    result.companionsMigrated = 0;
    result.companionsRotated = 0;
    for (const cfg of companions) {
      if (!cfg.botToken) continue;
      if (!isSealed(cfg.botToken)) {
        const next = sealTelegramToken(cfg.botToken, "companion.botToken");
        await db.companionBotConfig.update({ where: { id: cfg.id }, data: { botToken: next } });
        result.companionsMigrated++;
      } else {
        const rotated = rotateField(cfg.botToken, "companion.botToken");
        if (rotated !== cfg.botToken) {
          await db.companionBotConfig.update({ where: { id: cfg.id }, data: { botToken: rotated } });
          result.companionsRotated++;
        }
      }
    }
    console.log(JSON.stringify(result));
  } catch (e) {
    if (e instanceof SecretBoxError) fail(`${e.code}: ${e.message}`);
    fail(e instanceof Error ? e.message : String(e));
  } finally {
    await db.$disconnect();
  }
}

main();
