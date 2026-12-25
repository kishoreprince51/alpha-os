import assert from "node:assert/strict";

const testDatabase = process.env.TEST_DATABASE_URL ?? "";
const baseUrl = process.env.BASE_URL ?? "";
const setupToken = process.env.OWNER_SETUP_TOKEN ?? "";
if (!/test-owner-setup\.db(?:\?.*)?$/i.test(testDatabase)) {
  console.error("Refusing to run without an isolated test database named test-owner-setup.db.");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseUrl)) {
  console.error("Set BASE_URL to a local test server, e.g. http://127.0.0.1:3111.");
  process.exit(1);
}
if (setupToken.length < 32) {
  console.error("Set OWNER_SETUP_TOKEN to the same 32+ character test token configured on the test server.");
  process.exit(1);
}

process.env.DATABASE_URL = testDatabase;
const { db } = await import("../src/lib/db.ts");
await db.authSession.deleteMany({});
await db.recoveryChallenge.deleteMany({});
await db.recoveryAudit.deleteMany({});
await db.authEvent.deleteMany({});
await db.ownerRecoveryConfig.deleteMany({});
await db.ownerSecurityConfig.deleteMany({});
await db.ownerSetupLock.deleteMany({});
await db.owner.deleteMany({});

let passed = 0;
async function check(name, run) {
  await run();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function request(path, { method = "GET", body, cookie, redirect = "follow" } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method,
    redirect,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const owner = {
  setupToken,
  ownerName: "HTTP Integration Owner",
  email: "",
  username: "httpowner",
  password: "Http-Integration-Owner-42!",
  confirmPassword: "Http-Integration-Owner-42!",
  recoveryMethod: "EMAIL",
};

await check("fresh installation serves the dedicated setup page", async () => {
  const response = await request("/setup");
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Initialize owner access/);
  const state = await (await request("/api/auth/session")).json();
  assert.equal(state.data.setupRequired, true);
  assert.equal(state.data.setupLocked, false);
});

await check("valid setup creates one locked owner without authenticating", async () => {
  const response = await request("/api/auth/setup", { method: "POST", body: owner });
  assert.equal(response.status, 201);
  assert.deepEqual((await response.json()).data, { initialized: true, requiresSignIn: true });
  assert.equal(response.headers.get("set-cookie"), null);
});

await check("second setup attempt is denied and setup page redirects", async () => {
  const [setup, page] = await Promise.all([
    request("/api/auth/setup", { method: "POST", body: owner }),
    request("/setup", { redirect: "manual" }),
  ]);
  assert.equal(setup.status, 409);
  assert.equal(page.status, 307);
  assert.match(page.headers.get("location") ?? "", /\/login$/);
  const state = await (await request("/api/auth/session")).json();
  assert.equal(state.data.setupRequired, false);
  assert.equal(state.data.ownerExists, true);
  assert.equal(state.data.setupLocked, true);
});

await check("invalid credentials are rejected without a session", async () => {
  const response = await request("/api/auth/login", {
    method: "POST",
    body: { identifier: "httpowner", password: "Incorrect-Password-42!", rememberMe: false },
  });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("set-cookie"), null);
});

let persistentCookie = "";
await check("username sign-in issues a persistent HttpOnly SameSite cookie", async () => {
  const response = await request("/api/auth/login", {
    method: "POST",
    body: { identifier: "HTTPOwner", password: owner.password, rememberMe: true },
  });
  assert.equal(response.status, 200);
  const header = response.headers.get("set-cookie") ?? "";
  assert.match(header, /alpha_session=/);
  assert.match(header, /httponly/i);
  assert.match(header, /samesite=lax/i);
  assert.match(header, /max-age=/i);
  persistentCookie = header.split(";")[0];
  const account = await request("/api/auth/owner-settings", { cookie: persistentCookie });
  assert.equal(account.status, 200);
  const accountData = await account.json();
  assert.equal(accountData.data.owner.username, "httpowner");
  assert.equal(accountData.data.owner.email, null);
});

await check("in-app recovery settings encrypt secrets and return status only", async () => {
  const smtpPassword = "http-test-smtp-password";
  const botToken = "123456:abcdefghijklmnopqrstuvwxyzABCDE1234567890";
  const webhookSecret = "http-test-webhook-secret-0123456789-abcdef";
  const response = await request("/api/auth/recovery/config", {
    method: "PATCH",
    cookie: persistentCookie,
    body: {
      emailSmtpHost: "smtp.example.test",
      emailSmtpPort: 587,
      emailSmtpUser: "owner@example.test",
      emailSmtpPassword: smtpPassword,
      emailFrom: "owner@example.test",
      telegramBotToken: botToken,
      telegramWebhookSecret: webhookSecret,
      ownerRecoveryPublicUrl: "https://alpha.example.test",
    },
  });
  assert.equal(response.status, 200);
  const data = await response.text();
  assert.equal(data.includes(smtpPassword), false);
  assert.equal(data.includes(botToken), false);
  assert.equal(data.includes(webhookSecret), false);
  assert.match(data, /"configured":true/);
});

let transientCookie = "";
await check("non-remembered login uses a nonpersistent, 12-hour session", async () => {
  const response = await request("/api/auth/login", {
    method: "POST",
    body: { identifier: "httpowner", password: owner.password, rememberMe: false },
  });
  assert.equal(response.status, 200);
  const header = response.headers.get("set-cookie") ?? "";
  assert.match(header, /alpha_session=/);
  assert.match(header, /httponly/i);
  assert.doesNotMatch(header, /max-age=/i);
  transientCookie = header.split(";")[0];
  const session = await request("/api/auth/session", { cookie: transientCookie });
  assert.equal((await session.json()).data.authenticated, true);
});

await check("session management lists active sessions and revokes other devices", async () => {
  const listed = await request("/api/auth/sessions", { cookie: persistentCookie });
  assert.equal(listed.status, 200);
  const sessions = (await listed.json()).data.sessions;
  assert.equal(sessions.length, 2);
  assert.equal(sessions.filter((session) => session.current).length, 1);
  assert.ok(sessions.every((session) => session.id.length === 8));
  const revoked = await request("/api/auth/sessions", { method: "DELETE", cookie: persistentCookie });
  assert.equal(revoked.status, 200);
  assert.equal((await revoked.json()).data.revoked, 1);
  const transientApi = await request("/api/auth/owner-settings", { cookie: transientCookie });
  assert.equal(transientApi.status, 401);
});

await check("logout revokes the database session and protected pages reject stale cookies", async () => {
  const logout = await request("/api/auth/logout", { method: "POST", cookie: persistentCookie });
  assert.equal(logout.status, 200);
  const protectedApi = await request("/api/auth/owner-settings", { cookie: persistentCookie });
  assert.equal(protectedApi.status, 401);
  const protectedPage = await request("/", { cookie: persistentCookie, redirect: "manual" });
  assert.equal(protectedPage.status, 307);
  assert.match(protectedPage.headers.get("location") ?? "", /\/login$/);
});

console.log("");
console.log(`OWNER SETUP HTTP TESTS: ${passed} passed`);
