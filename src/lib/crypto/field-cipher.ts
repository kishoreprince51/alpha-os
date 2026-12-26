/**
 * Versioned authenticated field encryption (AES-256-GCM).
 *
 * Ciphertext format: `enc:v1:<keyId>:<iv>:<tag>:<ciphertext>` (base64url parts).
 * The AAD binds every value to its field context and key id, so ciphertext
 * cannot be moved between fields. Keys come only from environment variables
 * (never the repository or the database):
 *
 *   DATA_ENCRYPTION_KEYS="v1:<base64 32 bytes>,v2:<base64 32 bytes>"
 *   DATA_ENCRYPTION_KEY="<base64 32 bytes>"          (single key, id "default")
 *   DATA_ENCRYPTION_ACTIVE_KEY="v2"                  (optional; defaults to first)
 *
 * Rotation: keep the old key in the ring, set ACTIVE_KEY to the new key, run
 * `bun scripts/rotate_field_encryption.ts`, then remove the old key.
 * Missing or invalid keys fail closed for writes and for sealed reads. Errors
 * never include key material or plaintext.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type SecretBoxErrorCode =
  | "ENCRYPTION_KEY_UNAVAILABLE"
  | "ENCRYPTION_KEY_INVALID"
  | "CIPHERTEXT_INVALID"
  | "CIPHERTEXT_KEY_UNKNOWN"
  | "CIPHERTEXT_DECRYPT_FAILED";

export class SecretBoxError extends Error {
  constructor(readonly code: SecretBoxErrorCode, message: string) {
    super(message);
    this.name = "SecretBoxError";
  }
}

type Keyring = { keys: Map<string, Buffer>; activeKeyId: string };

const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/;
const SEALED_PREFIX = "enc:";

function decodeKey(keyId: string, raw: string, keys: Map<string, Buffer>): void {
  if (!KEY_ID.test(keyId)) {
    throw new SecretBoxError("ENCRYPTION_KEY_INVALID", "encryption key id must be 1-32 chars of [A-Za-z0-9_-]");
  }
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9+/=_-]+$/.test(trimmed)) {
    throw new SecretBoxError("ENCRYPTION_KEY_INVALID", `key ${keyId} must be base64`);
  }
  const key = Buffer.from(trimmed, "base64");
  if (key.length !== 32) {
    throw new SecretBoxError("ENCRYPTION_KEY_INVALID", `key ${keyId} must decode to 32 bytes (AES-256)`);
  }
  if (keys.has(keyId)) {
    throw new SecretBoxError("ENCRYPTION_KEY_INVALID", `duplicate key id ${keyId}`);
  }
  keys.set(keyId, key);
}

/** Parsed at call time so tests and rotation can change env safely. */
export function loadKeyring(): Keyring {
  const keys = new Map<string, Buffer>();
  const multi = process.env.DATA_ENCRYPTION_KEYS?.trim();
  if (multi) {
    for (const entry of multi.split(",")) {
      if (!entry.trim()) continue;
      const sep = entry.indexOf(":");
      if (sep <= 0) {
        throw new SecretBoxError("ENCRYPTION_KEY_INVALID", "DATA_ENCRYPTION_KEYS entries must be id:base64");
      }
      decodeKey(entry.slice(0, sep).trim(), entry.slice(sep + 1), keys);
    }
  }
  const single = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (single) decodeKey("default", single, keys);
  if (keys.size === 0) {
    throw new SecretBoxError(
      "ENCRYPTION_KEY_UNAVAILABLE",
      "DATA_ENCRYPTION_KEY or DATA_ENCRYPTION_KEYS is not configured; refusing to store or open encrypted fields",
    );
  }
  const activeKeyId = process.env.DATA_ENCRYPTION_ACTIVE_KEY?.trim() || keys.keys().next().value!;
  if (!keys.has(activeKeyId)) {
    throw new SecretBoxError("ENCRYPTION_KEY_INVALID", `DATA_ENCRYPTION_ACTIVE_KEY ${activeKeyId} is not in the key ring`);
  }
  return { keys, activeKeyId };
}

/** Status that is safe to log or return: never includes key bytes. */
export function encryptionKeyStatus(): { configured: boolean; activeKeyId: string | null; keyCount: number } {
  try {
    const ring = loadKeyring();
    return { configured: true, activeKeyId: ring.activeKeyId, keyCount: ring.keys.size };
  } catch {
    return { configured: false, activeKeyId: null, keyCount: 0 };
  }
}

export function isSealed(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(SEALED_PREFIX);
}

function aad(context: string, keyId: string): Buffer {
  if (!context || context.length > 128) {
    throw new SecretBoxError("CIPHERTEXT_INVALID", "encryption context must be 1-128 chars");
  }
  return Buffer.from(`alpha-os:${context}:${keyId}`, "utf8");
}

export function sealField(plaintext: string, context: string): string {
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    throw new SecretBoxError("CIPHERTEXT_INVALID", "cannot encrypt an empty value");
  }
  const ring = loadKeyring();
  const key = ring.keys.get(ring.activeKeyId)!;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(context, ring.activeKeyId));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${ring.activeKeyId}:${iv.toString("base64url")}:${tag.toString("base64url")}:${ct.toString("base64url")}`;
}

export function openField(value: string, context: string): string {
  if (!isSealed(value)) {
    throw new SecretBoxError("CIPHERTEXT_INVALID", "value is not in the encrypted field format");
  }
  const parts = value.split(":");
  if (parts.length !== 6 || parts[0] !== "enc" || parts[1] !== "v1") {
    throw new SecretBoxError("CIPHERTEXT_INVALID", "unsupported encrypted field format");
  }
  const [, , keyId, ivValue, tagValue, ctValue] = parts;
  if (!KEY_ID.test(keyId) || !/^[A-Za-z0-9_-]{16}$/.test(ivValue) || !/^[A-Za-z0-9_-]{22}$/.test(tagValue) || !ctValue) {
    throw new SecretBoxError("CIPHERTEXT_INVALID", "malformed encrypted field");
  }
  const ring = loadKeyring();
  const key = ring.keys.get(keyId);
  if (!key) {
    throw new SecretBoxError("CIPHERTEXT_KEY_UNKNOWN", `key id ${keyId} is not in the configured key ring`);
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivValue, "base64url"));
    decipher.setAAD(aad(context, keyId));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ctValue, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretBoxError("CIPHERTEXT_DECRYPT_FAILED", "encrypted field failed authentication or decryption");
  }
}

/** True when a sealed value was produced with an older key than ACTIVE_KEY. */
export function needsRotation(value: string): boolean {
  if (!isSealed(value)) return false;
  const parts = value.split(":");
  if (parts.length < 4) return false;
  return parts[2] !== loadKeyring().activeKeyId;
}

/** Re-encrypt a sealed value with the active key (decrypts with the ring). */
export function rotateField(value: string, context: string): string {
  return sealField(openField(value, context), context);
}
