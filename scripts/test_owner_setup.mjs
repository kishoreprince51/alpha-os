import assert from "node:assert/strict";

const databaseUrl = process.env.TEST_DATABASE_URL ?? "";
if (!/test-owner-setup\.db(?:\?.*)?$/i.test(databaseUrl)) {
  console.error("Refusing to run without an isolated test database named test-owner-setup.db.");
  process.exit(1);
}

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = databaseUrl;
process.env.AUTH_SESSION_SECRET = "test-only-owner-setup-secret-key-0123456789";
process.env.RATE_LIMIT_TRUST_PROXY = "1";

const route = await import("../src/app/api/auth/setup/route.ts");
const { db } = await import("../src/lib/db.ts");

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

async function cleanTestOwner() {
  await db.recoveryChallenge.deleteMany({});
  await db.recoveryAudit.deleteMany({});
  await db.authSession.deleteMany({});
  const tables = await db.$queryRawUnsafe("SELECT name FROM sqlite_master WHERE type='table'");
  const names = new Set(tables.map((table) => String(table.name)));
  if (names.has("OwnerSetupLock")) await db.$executeRawUnsafe('DELETE FROM "OwnerSetupLock"');
  if (names.has("OwnerRecoveryConfig")) await db.$executeRawUnsafe('DELETE FROM "OwnerRecoveryConfig"');
  await db.owner.deleteMany({});
}

function requestBody(overrides = {}) {
  return {
    setupToken: process.env.OWNER_SETUP_TOKEN,
    ownerName: "Alpha Owner",
    email: "owner@example.test",
    username: "alphaowner",
    password: "Correct-Horse-42!",
    confirmPassword: "Correct-Horse-42!",
    recoveryMethod: "EMAIL",
    ...overrides,
  };
}

async function postSetup(body, ip = "192.0.2.100") {
  try {
    const response = await route.POST(new Request("http://localhost/api/auth/setup", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": ip,
      },
      body: JSON.stringify(body),
    }));
    return { status: response.status, body: await response.json(), headers: response.headers };
  } catch (error) {
    return { status: 0, error };
  }
}

await cleanTestOwner();

await test("setup fails closed when the operator token is not configured", async () => {
  delete process.env.OWNER_SETUP_TOKEN;
  const result = await postSetup(requestBody(), "192.0.2.101");
  assert.equal(result.status, 503);
  assert.equal(await db.owner.count(), 0);
});

await test("an invalid setup token cannot create the owner", async () => {
  process.env.OWNER_SETUP_TOKEN = "a-valid-test-setup-token-with-more-than-32-characters";
  const result = await postSetup(requestBody({ setupToken: "incorrect-token" }), "192.0.2.102");
  assert.equal(result.status, 403);
  assert.equal(await db.owner.count(), 0);
});

await test("password policy and confirmation are enforced before initialization", async () => {
  const weak = await postSetup(requestBody({ password: "weak", confirmPassword: "weak" }), "192.0.2.103");
  assert.equal(weak.status, 422);
  const mismatch = await postSetup(requestBody({ confirmPassword: "Different-Password-42!" }), "192.0.2.104");
  assert.equal(mismatch.status, 422);
  assert.equal(await db.owner.count(), 0);
});

await test("owner initialization does not require an email address or SMTP setup", async () => {
  const result = await postSetup(requestBody({ email: "" }), "192.0.2.109");
  assert.equal(result.status, 201);
  const owner = await db.owner.findUnique({ where: { id: "singleton" } });
  assert.equal(owner.email, null);
  assert.equal(owner.recoveryEmail, null);
  await cleanTestOwner();
});

await test("concurrent valid requests create exactly one owner without a session", async () => {
  const results = await Promise.all([
    postSetup(requestBody({ username: "alphaowner" }), "192.0.2.105"),
    postSetup(requestBody({ username: "anotherowner", email: "other@example.test" }), "192.0.2.106"),
  ]);
  assert.equal(results.filter((result) => result.status === 201 && result.body?.ok).length, 1);
  assert.equal(results.filter((result) => result.status === 409).length, 1);
  assert.equal(results.some((result) => result.headers?.has("set-cookie")), false);
  assert.equal(await db.owner.count(), 1);
  const owner = await db.owner.findUnique({ where: { id: "singleton" } });
  assert.ok(["alphaowner", "anotherowner"].includes(owner.username));
  assert.ok(["owner@example.test", "other@example.test"].includes(owner.email));
  assert.equal(owner.recoveryEmailVerifiedAt, null);
});

await test("setup remains locked after owner initialization", async () => {
  const result = await postSetup(requestBody({ username: "thirdowner" }), "192.0.2.107");
  assert.equal(result.status, 409);
  assert.equal(await db.owner.count(), 1);
});

await test("recovery credentials are encrypted at rest and never returned by status", async () => {
  const config = await import("../src/lib/auth/recovery-config.ts");
  const smtpPassword = "test-only-smtp-password";
  const botToken = "123456:abcdefghijklmnopqrstuvwxyzABCDE1234567890";
  const webhookSecret = "test-only-webhook-secret-0123456789-abcd";
  await config.saveRecoveryRuntimeConfig({
    emailSmtpHost: "smtp.example.test",
    emailSmtpPort: 587,
    emailSmtpUser: "owner@example.test",
    emailSmtpPassword: smtpPassword,
    emailFrom: "owner@example.test",
    telegramBotToken: botToken,
    telegramWebhookSecret: webhookSecret,
    ownerRecoveryPublicUrl: "https://alpha.example.test",
  });
  const stored = await db.ownerRecoveryConfig.findUnique({ where: { id: "singleton" } });
  assert.ok(stored.emailSmtpPasswordCiphertext);
  assert.ok(stored.telegramBotTokenCiphertext);
  assert.ok(stored.telegramWebhookSecretCiphertext);
  assert.equal(stored.emailSmtpPasswordCiphertext.includes(smtpPassword), false);
  assert.equal(stored.telegramBotTokenCiphertext.includes(botToken), false);
  const runtime = await config.getRecoveryRuntimeConfig();
  assert.equal(runtime.emailSmtpPassword, smtpPassword);
  assert.equal(runtime.telegramBotToken, botToken);
  const status = await config.getRecoveryConfigStatus();
  assert.equal(status.smtp.configured, true);
  assert.equal(status.telegram.configured, true);
  assert.equal(JSON.stringify(status).includes(smtpPassword), false);
  assert.equal(JSON.stringify(status).includes(botToken), false);
  assert.equal(JSON.stringify(status).includes(webhookSecret), false);
});

await test("the setup lock remains after an owner row is removed", async () => {
  await db.owner.deleteMany({});
  const result = await postSetup(requestBody(), "192.0.2.108");
  assert.equal(result.status, 409);
  assert.equal(await db.owner.count(), 0);
});

await test("a pre-existing owner gains a durable lock before any later deletion", async () => {
  const { getOwnerInitializationState } = await import("../src/lib/auth/owner-state.ts");
  await cleanTestOwner();
  await db.owner.create({
    data: {
      id: "singleton",
      passwordHash: "legacy-test-only",
      username: "legacyowner",
    },
  });
  assert.deepEqual(await getOwnerInitializationState(), { ownerExists: true, setupLocked: true });
  await db.owner.delete({ where: { id: "singleton" } });
  assert.deepEqual(await getOwnerInitializationState(), { ownerExists: false, setupLocked: true });
  const result = await postSetup(requestBody(), "192.0.2.110");
  assert.equal(result.status, 409);
});

await cleanTestOwner();
await db.$disconnect();

console.log("");
console.log(`OWNER SETUP TESTS: ${passed} passed, ${failed} failed`);
if (failed) {
  for (const failure of failures) console.log(`  FAILED: ${failure.name} — ${failure.message}`);
  process.exit(1);
}
