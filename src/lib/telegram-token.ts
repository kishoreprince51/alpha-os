/**
 * Telegram bot token storage helpers.
 *
 * New tokens are stored as AES-256-GCM sealed fields (`enc:v1:...`) bound to a
 * field context. Legacy plaintext rows (created before field encryption) are
 * still readable so upgrades do not break an existing bot; `readTelegramToken`
 * reports that state so status can warn the owner and the rotation script can
 * migrate it. This module is pure (no DB/network) so it is unit-testable.
 */
import { isSealed, openField, sealField } from "./crypto/field-cipher";

export type TelegramTokenContext = "telegram.botToken" | "companion.botToken";

export function sealTelegramToken(token: string, context: TelegramTokenContext = "telegram.botToken"): string {
  return sealField(token, context);
}

export function readTelegramToken(
  stored: string | null | undefined,
  context: TelegramTokenContext = "telegram.botToken",
): { token: string | null; legacyPlaintext: boolean; encrypted: boolean } {
  if (!stored) return { token: null, legacyPlaintext: false, encrypted: false };
  if (!isSealed(stored)) return { token: stored, legacyPlaintext: true, encrypted: false };
  return { token: openField(stored, context), legacyPlaintext: false, encrypted: true };
}

/** Last 4 characters for display. Returns null when the token cannot be read. */
export function telegramTokenHint(
  stored: string | null | undefined,
  context: TelegramTokenContext = "telegram.botToken",
): string | null {
  try {
    const { token } = readTelegramToken(stored, context);
    return token ? `…${token.slice(-4)}` : null;
  } catch {
    return null;
  }
}

/** Safe label for status endpoints: never returns token material. */
export function telegramTokenProtection(
  stored: string | null | undefined,
  context: TelegramTokenContext = "telegram.botToken",
): "NONE" | "ENCRYPTED" | "LEGACY_PLAINTEXT" | "KEY_UNAVAILABLE" {
  if (!stored) return "NONE";
  if (!isSealed(stored)) return "LEGACY_PLAINTEXT";
  try {
    readTelegramToken(stored, context);
    return "ENCRYPTED";
  } catch {
    return "KEY_UNAVAILABLE";
  }
}
