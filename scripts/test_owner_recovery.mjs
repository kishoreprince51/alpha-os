/**
 * Owner recovery integration tests. Run only against a migrated, isolated
 * SQLite database, e.g. file:../db/test-owner-recovery.db.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!/test-owner-recovery\.db(?:\?.*)?$/i.test(databaseUrl)) {
  console.error("Refusing to run against a non-dedicated database. Set DATABASE_URL to file:../db/test-owner-recovery.db.");
  process.exit(1);
}

process.env.NODE_ENV = "test";
process.env.AUTH_SESSION_SECRET = "test-only-owner-recovery-secret-key-0123456789";
process.env.EMAIL_SMTP_HOST = "smtp.test.invalid";
process.env.EMAIL_SMTP_PORT = "587";
process.env.EMAIL_SMTP_USER = "owner@example.test";
process.env.EMAIL_SMTP_PASSWORD = "test-only-password";
process.env.EMAIL_FROM = "owner@example.test";
process.env.TELEGRAM_BOT_TOKEN = "123456:abcdefghijklmnopqrstuvwxyzABCDE1234567890";
delete process.env.TELEGRAM_OWNER_CHAT_ID;

const service = await import("../src/lib/auth/recovery-service.ts");
const delivery = await import("../src/lib/auth/recovery-delivery.ts");
const core = await import("../src/lib/auth-core.ts");
const sessions = await import("../src/lib/auth-sessions.ts");
const { db } = await import("../src/lib/db.ts");

const OWNER_ID = "singleton";
let passed = 0;
let failed = 0;
const failures = [];

async function test(name, run) {
  try {
    await run();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (error) {
    failed++;
    failures.push({ name, message: error?.message ?? String(error) });
    console.log(`  FAIL  ${name}: ${error?.message ?? error}`);
  }
}

function expectCode(code) {
  return (error) => error instanceof service.RecoveryServiceError && error.code === code;
}

async function resetRecovery({ email = true, telegram = true } = {}) {
  await db.recoveryChallenge.deleteMany({});
  await db.recoveryAudit.deleteMany({});
  await db.authSession.deleteMany({});
  await db.owner.update({
    where: { id: OWNER_ID },
    data: {
      recoveryEmail: email ? "owner@example.test" : null,
      recoveryEmailVerifiedAt: email ? new Date() : null,
      recoveryTelegramChatId: telegram ? "123456789" : null,
      recoveryTelegramVerifiedAt: telegram ? new Date() : null,
    },
  });
}

await db.recoveryChallenge.deleteMany({});
await db.recoveryAudit.deleteMany({});
await db.authSession.deleteMany({});
await db.ownerRecoveryConfig.deleteMany({});
await db.ownerSecurityConfig.deleteMany({});
await db.owner.deleteMany({});
const originalPassword = "Initial-Owner-123!";
await db.owner.create({
  data: {
    id: OWNER_ID,
    username: "owner",
    email: "owner@example.test",
    passwordHash: core.hashPassword(originalPassword),
  },
});

console.log("owner compatibility and email enrollment");
await test("existing owner row remains valid with nullable recovery fields", async () => {
  const owner = await db.owner.findUnique({ where: { id: OWNER_ID } });
  assert.equal(owner.recoveryEmail, null);
  assert.equal(owner.recoveryEmailVerifiedAt, null);
  assert.equal(owner.recoveryTelegramChatId, null);
  assert.equal(owner.passwordHash !== "", true);
});

let enrollmentCode = "";
let enrollmentId = "";
await test("email enrollment sends through the injected transport and verifies the contact", async () => {
  const result = await service.requestEmailEnrollment(OWNER_ID, " Owner@Example.Test ", "192.0.2.10", async (channel, destination, code) => {
    assert.equal(channel, "EMAIL");
    assert.equal(destination, "owner@example.test");
    enrollmentCode = code;
  });
  enrollmentId = result.challengeId;
  const challenge = await db.recoveryChallenge.findUnique({ where: { id: enrollmentId } });
  assert.notEqual(challenge.secretHash, enrollmentCode);
  await service.verifyEmailEnrollment(OWNER_ID, enrollmentId, enrollmentCode, "192.0.2.10");
  const owner = await db.owner.findUnique({ where: { id: OWNER_ID } });
  assert.equal(owner.recoveryEmail, "owner@example.test");
  assert.ok(owner.recoveryEmailVerifiedAt);
});

await test("email enrollment code is single-use", async () => {
  await assert.rejects(
    service.verifyEmailEnrollment(OWNER_ID, enrollmentId, enrollmentCode, "192.0.2.10"),
    expectCode("OTP_INVALID"),
  );
});

await test("expired enrollment code is rejected", async () => {
  await resetRecovery();
  const result = await service.requestEmailEnrollment(OWNER_ID, "owner@example.test", "192.0.2.11", async (_channel, _destination, code) => { enrollmentCode = code; });
  await db.recoveryChallenge.update({ where: { id: result.challengeId }, data: { expiresAt: new Date(Date.now() - 1) } });
  await assert.rejects(
    service.verifyEmailEnrollment(OWNER_ID, result.challengeId, enrollmentCode, "192.0.2.11"),
    expectCode("OTP_EXPIRED"),
  );
});

await test("five invalid email codes exhaust the challenge", async () => {
  await resetRecovery();
  const result = await service.requestEmailEnrollment(OWNER_ID, "owner@example.test", "192.0.2.12", async (_channel, _destination, code) => { enrollmentCode = code; });
  const wrongCode = enrollmentCode === "11111111" ? "22222222" : "11111111";
  for (let attempt = 0; attempt < 5; attempt++) {
    await assert.rejects(
      service.verifyEmailEnrollment(OWNER_ID, result.challengeId, wrongCode, "192.0.2.12"),
      expectCode(attempt === 4 ? "OTP_ATTEMPTS_EXCEEDED" : "OTP_INVALID"),
    );
  }
  await assert.rejects(
    service.verifyEmailEnrollment(OWNER_ID, result.challengeId, enrollmentCode, "192.0.2.12"),
    expectCode("OTP_ATTEMPTS_EXCEEDED"),
  );
});

await test("email enrollment resend observes the 60-second cooldown", async () => {
  await resetRecovery();
  let sends = 0;
  const sender = async () => { sends++; };
  await service.requestEmailEnrollment(OWNER_ID, "owner@example.test", "192.0.2.13", sender);
  await assert.rejects(
    service.requestEmailEnrollment(OWNER_ID, "owner@example.test", "192.0.2.13", sender),
    expectCode("RECOVERY_COOLDOWN"),
  );
  assert.equal(sends, 1);
});

console.log("SMTP health and transport");
await test("SMTP health and email sending use server-side configured values", async () => {
  let mail = null;
  const health = await delivery.checkEmailSmtp((config) => ({
    verify: async () => { assert.equal(config.user, "owner@example.test"); },
    close() {},
  }));
  assert.deepEqual(health, { configured: true, healthy: true, code: null });
  await delivery.sendRecoveryEmail("owner@example.test", "12345678", "PASSWORD_RESET", () => ({
    sendMail: async (message) => { mail = message; return {}; },
    close() {},
  }));
  assert.equal(mail.to, "owner@example.test");
  assert.match(mail.subject, /Alpha OS/);
  assert.match(mail.text, /12345678/);
});

await test("SMTP health reports authentication failure honestly", async () => {
  const result = await delivery.checkEmailSmtp(() => ({
    verify: async () => { throw Object.assign(new Error("failed"), { code: "EAUTH" }); },
    close() {},
  }));
  assert.deepEqual(result, { configured: true, healthy: false, code: "EAUTH" });
});

await test("missing SMTP configuration blocks enrollment", async () => {
  const previous = process.env.EMAIL_SMTP_HOST;
  process.env.EMAIL_SMTP_HOST = "";
  try {
    await assert.rejects(
      service.requestEmailEnrollment(OWNER_ID, "owner@example.test", "192.0.2.14"),
      expectCode("SMTP_NOT_CONFIGURED"),
    );
  } finally {
    process.env.EMAIL_SMTP_HOST = previous;
  }
});

console.log("password recovery, replay protection, and sessions");
let recoveryCode = "";
let recoveryChallengeId = "";
await test("email OTP verifies once, resets password, and revokes sessions", async () => {
  await resetRecovery();
  const activeSession = await sessions.createSession({ ownerKey: OWNER_ID });
  const request = await service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.20", "owner", async (_channel, _destination, code) => { recoveryCode = code; });
  recoveryChallengeId = request.challengeId;
  const verified = await service.verifyPasswordRecoveryOtp(request.challengeId, recoveryCode, "192.0.2.20");
  await assert.rejects(
    service.verifyPasswordRecoveryOtp(request.challengeId, recoveryCode, "192.0.2.20"),
    expectCode("OTP_INVALID"),
  );
  const reset = await service.completePasswordRecovery({
    challengeId: request.challengeId,
    resetToken: verified.resetToken,
    newPassword: "Recovered-Owner-567!",
    confirmPassword: "Recovered-Owner-567!",
    ip: "192.0.2.20",
  });
  const owner = await db.owner.findUnique({ where: { id: OWNER_ID } });
  assert.equal(core.verifyPassword("Recovered-Owner-567!", owner.passwordHash), true);
  assert.equal(reset.revokedSessions, 1);
  assert.equal(await sessions.authenticateToken(activeSession.token), null);
});

await test("reset grant cannot be replayed", async () => {
  await assert.rejects(
    service.completePasswordRecovery({
      challengeId: recoveryChallengeId,
      resetToken: "invalid",
      newPassword: "Recovered-Owner-567!",
      confirmPassword: "Recovered-Owner-567!",
      ip: "192.0.2.20",
    }),
    expectCode("RESET_GRANT_INVALID"),
  );
});

await test("concurrent OTP verification has exactly one winner", async () => {
  await resetRecovery();
  const request = await service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.21", "owner", async (_channel, _destination, code) => { recoveryCode = code; });
  const results = await Promise.allSettled([
    service.verifyPasswordRecoveryOtp(request.challengeId, recoveryCode, "192.0.2.21"),
    service.verifyPasswordRecoveryOtp(request.challengeId, recoveryCode, "192.0.2.21"),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
});

await test("concurrent OTP requests deliver at most one code", async () => {
  await resetRecovery();
  let sends = 0;
  const sender = async () => { sends++; };
  await Promise.all([
    service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.22", "owner", sender),
    service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.23", "owner", sender),
    service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.24", "owner", sender),
  ]);
  assert.equal(sends, 1);
  assert.equal(await db.recoveryChallenge.count({ where: { purpose: "PASSWORD_RESET", consumedAt: null } }), 1);
});

await test("failed delivery returns a decoy and consumes the stored challenge", async () => {
  await resetRecovery();
  const response = await service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.25", "owner", async () => { throw new Error("mock SMTP failure"); });
  assert.equal(await db.recoveryChallenge.findUnique({ where: { id: response.challengeId } }), null);
  const challenge = await db.recoveryChallenge.findFirst({ where: { purpose: "PASSWORD_RESET" } });
  assert.ok(challenge.consumedAt);
  assert.notEqual(challenge.secretHash, "00000000");
});

await test("wrong owner identifier does not deliver or disclose a contact", async () => {
  await resetRecovery();
  let sends = 0;
  const response = await service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.26", "not-owner", async () => { sends++; });
  assert.match(response.challengeId, /^[0-9a-f-]{36}$/);
  assert.equal(sends, 0);
});

await test("recovery accepts the configured owner email identifier", async () => {
  await resetRecovery();
  let sent = false;
  const response = await service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.27", "OWNER@EXAMPLE.TEST", async () => { sent = true; });
  assert.equal(sent, true);
  assert.ok(await db.recoveryChallenge.findUnique({ where: { id: response.challengeId } }));
});

await test("owner request limit blocks delivery after five requests in the window", async () => {
  await resetRecovery();
  let sends = 0;
  const sender = async () => { sends++; };
  for (let index = 0; index < 6; index++) {
    await service.requestPasswordRecoveryOtp("EMAIL", `192.0.2.${30 + index}`, "owner", sender);
    await db.recoveryAudit.updateMany({ data: { createdAt: new Date(Date.now() - 61_000) } });
  }
  assert.equal(sends, 5);
});

await test("IP request limit prevents delivery despite changing unknown identifiers", async () => {
  await resetRecovery({ email: false, telegram: false });
  let sends = 0;
  for (let index = 0; index < 12; index++) {
    await service.requestPasswordRecoveryOtp("EMAIL", "192.0.2.40", `unknown-${index}`, async () => { sends++; });
  }
  assert.equal(sends, 0);
  const audit = await db.recoveryAudit.findMany({ where: { ipHash: { not: null } } });
  assert.ok(audit.length >= 10);
  assert.ok(await db.recoveryAudit.count({ where: { event: "RATE_LIMITED" } }) >= 2);
});

console.log("Telegram pairing and OTP");
await test("Telegram pairing binds only the private chat with the challenge", async () => {
  await resetRecovery({ email: false, telegram: false });
  process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret-0123456789-abcdefghijkl";
  process.env.OWNER_RECOVERY_PUBLIC_URL = "https://alpha.example.test";
  const pairing = await service.beginTelegramPairing(OWNER_ID, "192.0.2.50", async () => "alpha_recovery_bot");
  const token = new URL(pairing.botLink).searchParams.get("start");
  assert.ok(token);
  assert.equal(await service.bindTelegramPairing({ payload: token, chatId: "123456789", chatType: "group", ip: "192.0.2.50" }), false);
  assert.equal(await service.bindTelegramPairing({ payload: token, chatId: "123456789", chatType: "private", ip: "192.0.2.50" }), true);
  assert.equal(await service.bindTelegramPairing({ payload: token, chatId: "123456789", chatType: "private", ip: "192.0.2.50" }), false);
  const owner = await db.owner.findUnique({ where: { id: OWNER_ID } });
  assert.equal(owner.recoveryTelegramChatId, "123456789");
  assert.ok(owner.recoveryTelegramVerifiedAt);
});

await test("Telegram OTP request and verification use the verified private chat", async () => {
  await resetRecovery({ email: false, telegram: true });
  let code = "";
  const request = await service.requestPasswordRecoveryOtp("TELEGRAM", "192.0.2.51", "owner", async (channel, destination, sentCode) => {
    assert.equal(channel, "TELEGRAM");
    assert.equal(destination, "123456789");
    code = sentCode;
  });
  const verified = await service.verifyPasswordRecoveryOtp(request.challengeId, code, "192.0.2.51");
  assert.ok(verified.resetToken);
});

await test("Telegram pairing rejects missing configuration", async () => {
  const previousToken = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = "";
  try {
    await assert.rejects(
      service.beginTelegramPairing(OWNER_ID, "192.0.2.52", async () => "unused"),
      expectCode("TELEGRAM_NOT_CONFIGURED"),
    );
  } finally {
    process.env.TELEGRAM_BOT_TOKEN = previousToken;
  }
});

await test("Telegram Bot API delivery uses the official sendMessage endpoint", async () => {
  const requests = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, url: request.url, body: JSON.parse(body) });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const oldBase = process.env.TELEGRAM_API_BASE;
  process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${address.port}`;
  try {
    await delivery.sendRecoveryTelegram("123456789", "87654321", "PASSWORD_RESET");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, "POST");
    assert.match(requests[0].url, /\/bot[^/]+\/sendMessage$/);
    assert.equal(requests[0].body.chat_id, "123456789");
    assert.match(requests[0].body.text, /87654321/);
  } finally {
    process.env.TELEGRAM_API_BASE = oldBase;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

await test("Telegram Bot API rejects unstarted chats without claiming delivery", async () => {
  const server = createServer((_request, response) => {
    response.writeHead(403, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: false, error_code: 403, description: "Forbidden" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const oldBase = process.env.TELEGRAM_API_BASE;
  process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${address.port}`;
  try {
    await assert.rejects(
      delivery.sendRecoveryTelegram("123456789", "87654321", "PASSWORD_RESET"),
      (error) => error instanceof delivery.RecoveryDeliveryError && error.code === "TELEGRAM_BOT_NOT_STARTED",
    );
  } finally {
    process.env.TELEGRAM_API_BASE = oldBase;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

await db.$disconnect();
console.log("");
console.log(`OWNER RECOVERY TESTS: ${passed} passed, ${failed} failed`);
if (failed) {
  for (const failure of failures) console.log(`  FAILED: ${failure.name} — ${failure.message}`);
  process.exit(1);
}
