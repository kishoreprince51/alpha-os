/**
 * Field encryption + Telegram token lifecycle tests.
 * Run: bun scripts/test_field_cipher.mjs   (no DB, no network, no real keys)
 */
import { randomBytes } from "node:crypto";
import {
  SecretBoxError, encryptionKeyStatus, isSealed, loadKeyring, needsRotation,
  openField, rotateField, sealField,
} from "../src/lib/crypto/field-cipher.ts";
import {
  readTelegramToken, sealTelegramToken, telegramTokenHint, telegramTokenProtection,
} from "../src/lib/telegram-token.ts";

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail = "") {
  if (cond) { passed++; } else { failed++; failures.push(`${name}${detail ? ` — ${detail}` : ""}`); }
}
function throwsCode(name, fn, code) {
  try { fn(); check(name, false, "did not throw"); }
  catch (e) { check(name, e instanceof SecretBoxError && e.code === code, `got ${e?.name}:${e?.code ?? e?.message}`); }
}
const KEY_A = randomBytes(32).toString("base64");
const KEY_B = randomBytes(32).toString("base64");
const KEY_OTHER = randomBytes(32).toString("base64");
const ENV_KEYS = ["DATA_ENCRYPTION_KEY", "DATA_ENCRYPTION_KEYS", "DATA_ENCRYPTION_ACTIVE_KEY"];
function setKeys(obj) {
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, obj);
}
function run() {
  // Missing keys fail closed
  setKeys({});
  check("status reports no key", encryptionKeyStatus().configured === false);
  throwsCode("seal without key fails closed", () => sealField("secret", "test.field"), "ENCRYPTION_KEY_UNAVAILABLE");
  throwsCode("open without key fails closed", () => openField("enc:v1:v1:aaaaaaaaaaaaaaaa:bbbbbbbbbbbbbbbbbbbbbb:Y2M", "test.field"), "ENCRYPTION_KEY_UNAVAILABLE");

  // Invalid keys fail closed without echoing key material
  setKeys({ DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") });
  throwsCode("short key rejected", () => sealField("secret", "test.field"), "ENCRYPTION_KEY_INVALID");
  setKeys({ DATA_ENCRYPTION_KEYS: "bad id:" + KEY_A });
  throwsCode("invalid key id rejected", () => loadKeyring(), "ENCRYPTION_KEY_INVALID");
  setKeys({ DATA_ENCRYPTION_KEYS: `v1:${KEY_A}`, DATA_ENCRYPTION_ACTIVE_KEY: "v9" });
  throwsCode("missing active key rejected", () => loadKeyring(), "ENCRYPTION_KEY_INVALID");

  // Roundtrip and format
  setKeys({ DATA_ENCRYPTION_KEYS: `v1:${KEY_A}` });
  const token = "123456789:AAFakeTokenForUnitTestsOnly_abcdefghijklmnop";
  const sealed = sealTelegramToken(token);
  check("sealed has versioned prefix", sealed.startsWith("enc:v1:v1:"));
  check("ciphertext hides plaintext", !sealed.includes(token) && !sealed.includes("AAFakeToken"));
  check("isSealed true", isSealed(sealed));
  check("roundtrip token", readTelegramToken(sealed).token === token);
  check("encrypted flag true", readTelegramToken(sealed).encrypted === true);
  check("hint returns last four", telegramTokenHint(sealed) === "…mnop");
  check("protection ENCRYPTED", telegramTokenProtection(sealed) === "ENCRYPTED");
  check("random IV differs", sealField(token, "telegram.botToken") !== sealed);

  // Legacy plaintext rows remain readable and are labelled
  check("legacy token readable", readTelegramToken(token).token === token);
  check("legacy flagged", readTelegramToken(token).legacyPlaintext === true);
  check("legacy protection label", telegramTokenProtection(token) === "LEGACY_PLAINTEXT");
  check("empty stored is null", readTelegramToken(null).token === null && telegramTokenProtection(null) === "NONE");

  // Context binding (AAD) and tamper detection
  throwsCode("wrong context rejected", () => openField(sealed, "companion.botToken"), "CIPHERTEXT_DECRYPT_FAILED");
  const parts = sealed.split(":");
  const tampered = [...parts];
  tampered[5] = Buffer.from("tampered").toString("base64url");
  throwsCode("tampered ciphertext rejected", () => openField(tampered.join(":"), "telegram.botToken"), "CIPHERTEXT_DECRYPT_FAILED");
  throwsCode("plaintext passed to openField rejected", () => openField(token, "telegram.botToken"), "CIPHERTEXT_INVALID");
  throwsCode("malformed sealed value rejected", () => openField("enc:v1:v1:short:tag:ct", "telegram.botToken"), "CIPHERTEXT_INVALID");

  // Rotation: v1 -> v2, old ciphertext still decrypts while old key is in ring
  setKeys({ DATA_ENCRYPTION_KEYS: `v1:${KEY_A},v2:${KEY_B}`, DATA_ENCRYPTION_ACTIVE_KEY: "v2" });
  check("needsRotation true for old key", needsRotation(sealed) === true);
  check("old key still decrypts", readTelegramToken(sealed).token === token);
  const rotated = rotateField(sealed, "telegram.botToken");
  check("rotated uses v2", rotated.startsWith("enc:v1:v2:"));
  check("needsRotation false after rotate", needsRotation(rotated) === false);
  check("rotated decrypts", readTelegramToken(rotated).token === token);

  // Dropping the old key must not break v2 values, and unknown old ciphertext fails closed
  setKeys({ DATA_ENCRYPTION_KEYS: `v2:${KEY_B}`, DATA_ENCRYPTION_ACTIVE_KEY: "v2" });
  check("v2 reads after v1 removed", readTelegramToken(rotated).token === token);
  throwsCode("old ciphertext fails after key removed", () => readTelegramToken(sealed), "CIPHERTEXT_KEY_UNKNOWN");
  check("hint hides unreadable token", telegramTokenHint(sealed) === null);
  check("protection KEY_UNAVAILABLE", telegramTokenProtection(sealed) === "KEY_UNAVAILABLE");

  // Wrong key with same id fails authentication
  setKeys({ DATA_ENCRYPTION_KEYS: `v2:${KEY_OTHER}`, DATA_ENCRYPTION_ACTIVE_KEY: "v2" });
  throwsCode("wrong key rejected", () => readTelegramToken(rotated), "CIPHERTEXT_DECRYPT_FAILED");
}

try { run(); } catch (e) {
  failed++; failures.push(`unexpected throw — ${e?.stack ?? e}`);
}
for (const f of failures) console.error("FAIL:", f);
console.log(`field cipher tests: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
