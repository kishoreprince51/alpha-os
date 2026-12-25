/**
 * Auth subsystem test (Bun, no running server required).
 *
 * Covers the real modules used in production:
 *   src/lib/auth-core.ts      scrypt hashing, password policy, cookie signing,
 *                             constant-time comparison, attempt limiter
 *   src/lib/auth-edge.ts      WebCrypto session-cookie verification (proxy)
 *   src/lib/auth-sessions.ts  DB session lifecycle: create, authenticate, revoke,
 *                             expiry, password rotation, purge, audit
 *
 * Run:  bun run scripts/test_auth.mjs   (after db_migrate on the test DB)
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "file:../db/test-auth.db";
process.env.AUTH_SESSION_SECRET = process.env.AUTH_SESSION_SECRET?.length >= 16
  ? process.env.AUTH_SESSION_SECRET
  : "test-secret-key-for-auth-unit-tests-0123456789";

const core = await import("../src/lib/auth-core.ts");
const edge = await import("../src/lib/auth-edge.ts");
const sessions = await import("../src/lib/auth-sessions.ts");
const { db } = await import("../src/lib/db.ts");

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (e) {
    failed++;
    failures.push({ name, message: e?.message ?? String(e) });
    console.log(`  FAIL  ${name}: ${e?.message ?? e}`);
  }
}

const SECRET = process.env.AUTH_SESSION_SECRET;
const OWNER_ID = "singleton";

/* ── clean slate: remove owner + sessions (test DB only) ─────────────────── */
await db.authSession.deleteMany({});
await db.ownerSecurityConfig.deleteMany({});
await db.authEvent.deleteMany({ where: { kind: { in: ["LOGIN_OK", "LOGIN_DENIED", "OWNER_BOOTSTRAPPED", "LOGOUT", "PASSWORD_CHANGED", "RATE_LIMITED"] } } });
await db.owner.deleteMany({});

console.log("password hashing");
await test("hash/verify roundtrip", () => {
  const hash = core.hashPassword("Correct-Horse-42!");
  assert.ok(hash.startsWith("scrypt$32768$8$1$"), hash.slice(0, 30));
  assert.equal(core.verifyPassword("Correct-Horse-42!", hash), true);
});
await test("wrong password is rejected", () => {
  const hash = core.hashPassword("Correct-Horse-42!");
  assert.equal(core.verifyPassword("wrong-password", hash), false);
});
await test("malformed stored hash never throws", () => {
  assert.equal(core.verifyPassword("x", ""), false);
  assert.equal(core.verifyPassword("x", "not-a-hash"), false);
  assert.equal(core.verifyPassword("x", "scrypt$1$1$1$zz$zz"), false);
  assert.equal(core.verifyPassword("x", "scrypt$999999999$1$1$00$00"), false);
});
await test("hash is salted (two hashes differ)", () => {
  assert.notEqual(core.hashPassword("Same-Pass-123!"), core.hashPassword("Same-Pass-123!"));
});

console.log("password policy");
await test("rejects short / single-class / repeated passwords", () => {
  assert.equal(core.validatePasswordPolicy("short").ok, false);
  assert.equal(core.validatePasswordPolicy("aaaaaaaaaaaaaaaa").ok, false);
  assert.equal(core.validatePasswordPolicy("alllowercaseletters").ok, false);
  assert.equal(core.validatePasswordPolicy("").ok, false);
  assert.equal(core.validatePasswordPolicy(null).ok, false);
});
await test("accepts 12+ chars with 3 classes", () => {
  assert.equal(core.validatePasswordPolicy("abcd-EFGH-1234").ok, true);
  assert.equal(core.validatePasswordPolicy("Correct-Horse-42!").ok, true);
});
await test("rejects over-long passwords", () => {
  assert.equal(core.validatePasswordPolicy("Aa1!" + "x".repeat(200)).ok, false);
});

console.log("session token + cookie signing");
const token = core.newSessionToken();
const expSeconds = Math.floor(Date.now() / 1000) + 3600;
const signed = core.signSessionValue(token, expSeconds, SECRET);
await test("token is 256-bit base64url and unique", () => {
  assert.ok(token.length >= 40);
  assert.notEqual(core.newSessionToken(), core.newSessionToken());
});
await test("signed value verifies", () => {
  assert.equal(core.verifySessionValue(signed, SECRET), true);
});
await test("tampered token fails", () => {
  const parts = signed.split(".");
  const tampered = [parts[0].slice(0, -2) + "xx", parts[1], parts[2]].join(".");
  assert.equal(core.verifySessionValue(tampered, SECRET), false);
});
await test("expired value fails", () => {
  const old = core.signSessionValue(token, Math.floor(Date.now() / 1000) - 10, SECRET);
  assert.equal(core.verifySessionValue(old, SECRET), false);
});
await test("wrong secret fails", () => {
  assert.equal(core.verifySessionValue(signed, "another-secret-key-abcdef"), false);
});
await test("unsigned cookie fails when a secret is configured", () => {
  assert.equal(core.verifySessionValue(token, SECRET), false);
});
await test("timingSafeEqualString: equal true, different false", () => {
  assert.equal(core.timingSafeEqualString("abc", "abc"), true);
  assert.equal(core.timingSafeEqualString("abc", "abd"), false);
  assert.equal(core.timingSafeEqualString("abc", "ab"), false);
});

console.log("edge verification (WebCrypto)");
await test("edge verifier accepts a valid cookie", async () => {
  assert.equal(await edge.verifySessionCookieEdge(signed, SECRET), true);
});
await test("edge verifier rejects tampering / expiry / unsigned", async () => {
  const parts = signed.split(".");
  assert.equal(await edge.verifySessionCookieEdge([parts[0] + "x", parts[1], parts[2]].join("."), SECRET), false);
  assert.equal(await edge.verifySessionCookieEdge(core.signSessionValue(token, Math.floor(Date.now() / 1000) - 5, SECRET), SECRET), false);
  assert.equal(await edge.verifySessionCookieEdge(token, SECRET), false);
  assert.equal(await edge.verifySessionCookieEdge("", SECRET), false);
});

console.log("attempt limiter");
await test("blocks after max failures, resets afterwards", () => {
  const limiter = new core.AttemptLimiter(3, 60_000);
  for (let i = 0; i < 3; i++) {
    assert.equal(limiter.check("k").allowed, true);
    limiter.recordFailure("k");
  }
  const blocked = limiter.check("k");
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec > 0 && blocked.retryAfterSec <= 60);
  limiter.reset("k");
  assert.equal(limiter.check("k").allowed, true);
});
await test("limiter keys are independent", () => {
  const limiter = new core.AttemptLimiter(1, 60_000);
  limiter.recordFailure("a");
  assert.equal(limiter.check("a").allowed, false);
  assert.equal(limiter.check("b").allowed, true);
});

console.log("database session lifecycle");
await db.owner.create({ data: { id: OWNER_ID, passwordHash: core.hashPassword("Initial-Pass-123!") } });

const created = await sessions.createSession({ ownerKey: OWNER_ID, ip: "127.0.0.1", userAgent: "test-agent" });
await test("createSession returns a token and persists its hash", async () => {
  assert.ok(created.token.length >= 40);
  const row = await db.authSession.findUnique({ where: { id: created.id } });
  assert.ok(row, "session row exists");
  assert.equal(row.id, core.sha256Hex(created.token));
  assert.equal(row.revokedAt, null);
  assert.ok(row.expiresAt.getTime() > Date.now());
  assert.ok(row.absoluteExpiresAt.getTime() > row.expiresAt.getTime());
});
await test("authenticateToken accepts the raw token", async () => {
  const auth = await sessions.authenticateToken(created.token);
  assert.ok(auth);
  assert.equal(auth.ownerKey, OWNER_ID);
});
await test("remember-me controls cookie persistence policy", async () => {
  const temporary = await sessions.createSession({ ownerKey: OWNER_ID, rememberMe: false });
  const row = await db.authSession.findUnique({ where: { id: temporary.id } });
  assert.equal(row.rememberMe, false);
  assert.ok(row.absoluteExpiresAt.getTime() - Date.now() <= 12 * 60 * 60_000);
  await sessions.revokeToken(temporary.token, "TEST");
});
await test("owner idle-session policy is applied and tightened against existing sessions", async () => {
  await db.ownerSecurityConfig.create({
    data: { id: "singleton", sessionIdleHours: 1, sessionAbsoluteDays: 2 },
  });
  const constrained = await sessions.createSession({ ownerKey: OWNER_ID, rememberMe: true });
  const row = await db.authSession.findUnique({ where: { id: constrained.id } });
  assert.ok(row.expiresAt.getTime() - Date.now() <= 60 * 60_000);
  assert.ok(row.absoluteExpiresAt.getTime() - Date.now() <= 2 * 86_400_000);
  await db.authSession.update({
    where: { id: constrained.id },
    data: { lastSeenAt: new Date(Date.now() - 2 * 60 * 60_000) },
  });
  assert.equal(await sessions.authenticateToken(constrained.token), null);
  await db.ownerSecurityConfig.delete({ where: { id: "singleton" } });
});
await test("authenticateToken rejects garbage", async () => {
  assert.equal(await sessions.authenticateToken(""), null);
  assert.equal(await sessions.authenticateToken("short"), null);
  assert.equal(await sessions.authenticateToken(core.newSessionToken()), null);
});
await test("revokeToken ends the session", async () => {
  assert.equal(await sessions.revokeToken(created.token, "LOGOUT"), true);
  assert.equal(await sessions.authenticateToken(created.token), null);
  assert.equal(await sessions.revokeToken(created.token, "LOGOUT"), false);
});

const expiring = await sessions.createSession({ ownerKey: OWNER_ID });
await test("expired session is rejected and marked EXPIRED", async () => {
  await db.authSession.update({
    where: { id: expiring.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(await sessions.authenticateToken(expiring.token), null);
  const row = await db.authSession.findUnique({ where: { id: expiring.id } });
  assert.equal(row.revokedAt !== null, true);
  assert.equal(row.revokeReason, "EXPIRED");
});

await test("revokeAllForOwner revokes every active session", async () => {
  const a = await sessions.createSession({ ownerKey: OWNER_ID });
  const b = await sessions.createSession({ ownerKey: OWNER_ID });
  const n = await sessions.revokeAllForOwner(OWNER_ID, null, "ADMIN");
  assert.ok(n >= 2);
  assert.equal(await sessions.authenticateToken(a.token), null);
  assert.equal(await sessions.authenticateToken(b.token), null);
});

await test("changeOwnerPassword rotates the hash and revokes other sessions", async () => {
  const keep = await sessions.createSession({ ownerKey: OWNER_ID });
  const other = await sessions.createSession({ ownerKey: OWNER_ID });
  const newHash = core.hashPassword("New-Password-999!");
  const res = await sessions.changeOwnerPassword(OWNER_ID, newHash, keep.id);
  assert.ok(res.revokedSessions >= 1);
  const owner = await db.owner.findUnique({ where: { id: OWNER_ID } });
  assert.equal(owner.passwordHash, newHash);
  assert.equal(core.verifyPassword("New-Password-999!", owner.passwordHash), true);
  assert.ok(await sessions.authenticateToken(keep.token), "kept session still valid");
  assert.equal(await sessions.authenticateToken(other.token), null);
});

await test("countActiveSessions reflects reality", async () => {
  const before = await sessions.countActiveSessions(OWNER_ID);
  const s = await sessions.createSession({ ownerKey: OWNER_ID });
  const after = await sessions.countActiveSessions(OWNER_ID);
  assert.equal(after, before + 1);
  await sessions.revokeToken(s.token, "TEST");
  assert.equal(await sessions.countActiveSessions(OWNER_ID), before);
});

await test("purgeExpiredSessions removes long-dead rows", async () => {
  const s = await sessions.createSession({ ownerKey: OWNER_ID });
  await db.authSession.update({
    where: { id: s.id },
    data: { absoluteExpiresAt: new Date(Date.now() - 3 * 24 * 3600 * 1000) },
  });
  const purged = await sessions.purgeExpiredSessions();
  assert.ok(purged >= 1);
  assert.equal(await db.authSession.findUnique({ where: { id: s.id } }), null);
});

await test("auditAuth writes an AuthEvent row", async () => {
  const before = await db.authEvent.count({ where: { kind: "LOGIN_OK" } });
  await sessions.auditAuth("LOGIN_OK", "unit-test login", "127.0.0.1");
  const after = await db.authEvent.count({ where: { kind: "LOGIN_OK" } });
  assert.equal(after, before + 1);
});

await db.$disconnect();

console.log("");
console.log(`════════════════════════════════════════════════`);
console.log(`  AUTH TESTS: ${passed} passed, ${failed} failed`);
console.log(`════════════════════════════════════════════════`);
if (failed) {
  for (const f of failures) console.log(`  FAILED: ${f.name} — ${f.message}`);
  process.exit(1);
}
