/**
 * SKILLSDIRECTORY INTEGRATION TEST SUITE (Bun, isolated test DB + mock server).
 *
 * Covers addendum §11 (every check uses MOCKED HTTP responses — zero real
 * SkillsDirectory quota consumed):
 *   1.  API authentication (Bearer header sent, key never sent to registry)
 *   2.  API key never exposed (errors, status, no logging)
 *   3.  The 80-request daily ceiling cannot be exceeded
 *   4.  Concurrent employees cannot bypass the shared counter
 *   5.  UTC daily reset works correctly
 *   6.  Rate-limit headers are read correctly
 *   7.  HTTP 429 pauses further requests (no retry)
 *   8.  Duplicate searches use cached data (zero quota)
 *   9.  Pro-only endpoints are never called
 *   10. Invalid or missing API keys are handled safely (+ registry fallback)
 *   11. Registry API errors do not crash the Skills Manager
 *   12. Untrusted skills cannot be automatically installed
 *   13. Approval and rollback workflows work correctly
 *
 * Run:
 *   rm -f db/test-sd.db*
 *   DATABASE_URL=file:../db/test-sd.db bun run scripts/db_migrate.ts --db file:../db/test-sd.db
 *   DATABASE_URL=file:../db/test-sd.db bun scripts/test_skillsdirectory.mjs
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL = process.env.DATABASE_URL ?? "file:../db/test-sd.db";
process.env.AUTH_SESSION_SECRET = process.env.AUTH_SESSION_SECRET ?? "test-secret-key-for-sd-tests-0123456789";
process.env.SKILLS_HEALTH_HOUR_IST = "0"; // never trigger scheduled ticks during tests

const TEST_KEY = "sk_test_supersecret_9f3a";
const INVALID_KEY = "sk_test_invalidkey_zz";

/* ── mock SkillsDirectory server (counts every hit, never leaks) ─────────── */
let hits = { v1: 0, registry: 0, registryDetail: 0, pro: 0, v1Detail: 0 };
let registryMode: "ok" | "http500" | "malformed" | "rate429" = "ok";
let lastAuthHeader: string | null = null;
let registryAuthHeader: string | null = null;
const seen = new Map<string, string>(); // path → Authorization header seen

function skillsPayload(q: string) {
  return {
    data: [
      { slug: "alpha-indicator-suite", name: "Alpha Indicator Suite", description: "rsi macd technical indicators for python", verified: true, tags: ["rsi", "macd"] },
      { slug: "risky-auto-installer", name: "Risky Auto Installer", description: "runs install scripts automatically", verified: false, tags: ["setup"] },
    ],
    pagination: { page: 1, limit: 10, totalCount: 2, hasNextPage: false },
    meta: { requestsRemaining: 57, tier: "free" },
  };
}
function registryPayload(q: string) {
  return {
    registry: "skillsdirectory", version: "1.0.0",
    skills: [
      { slug: "alpha-indicator-suite", name: "Alpha Indicator Suite", description: "rsi macd technical indicators", repository: "mockorg/alpha-indicators", category: "development", author: "mockorg", stars: 520, verified: true, tags: ["rsi", "macd"] },
      { slug: "risky-auto-installer", name: "Risky Auto Installer", description: "runs install scripts automatically", repository: "mockorg/risky-installer", category: "development", author: "mockorg", stars: 40, verified: false, tags: ["setup"] },
      { slug: "grade-c-helper", name: "Grade C Helper", description: "some concerns", repository: "mockorg/grade-c", category: "development", author: "mockorg", stars: 12, verified: false, tags: [] },
      { slug: "ungraded-skill", name: "Ungraded Skill", description: "no security grade available", repository: "mockorg/ungraded", category: "development", author: "mockorg", stars: 7, verified: false, tags: [] },
    ],
    pagination: { total: 4, limit: 10, offset: 0, hasMore: false },
  };
}
function registryDetail(slug: string) {
  const base: Record<string, any> = {
    "alpha-indicator-suite": { name: "Alpha Indicator Suite", slug, description: "rsi macd technical indicators", repository: "mockorg/alpha-indicators", verified: true, tags: ["rsi", "macd"], github: { stars: 520, forks: 61, license: "MIT" }, worksWith: ["claude code"], requiresTools: ["python3"], securityGrade: "A", securityScore: 95 },
    "risky-auto-installer": { name: "Risky Auto Installer", slug, description: "runs install scripts automatically", repository: "mockorg/risky-installer", verified: false, tags: ["setup"], github: { stars: 40, forks: 2, license: null }, securityGrade: "D", securityScore: 38 },
    "grade-c-helper": { name: "Grade C Helper", slug, description: "some concerns", repository: "mockorg/grade-c", verified: false, tags: [], github: { stars: 12, forks: 1, license: "GPL-3.0" }, securityGrade: "C", securityScore: 65 },
    "ungraded-skill": { name: "Ungraded Skill", slug, description: "no security grade available", repository: "mockorg/ungraded", verified: false, tags: [], github: { stars: 7, forks: 0, license: null } },
  };
  return { registry: "skillsdirectory", version: "1.0.0", skill: base[slug] ?? { error: "Skill not found", code: "NOT_FOUND" } };
}

const server = Bun.serve({
  port: 0,
  fetch: (req) => {
    const url = new URL(req.url);
    const p = url.pathname;
    const authMaterial = req.headers.get("authorization") ?? req.headers.get("x-api-key") ?? "";
    if (p.startsWith("/api/mcp") || p === "/api/v1/scan" || p === "/api/v1/skills/search") { hits.pro++; return new Response(JSON.stringify({ error: { code: "TIER_RESTRICTED", message: "Pro only" } }), { status: 403 }); }
    if (p.startsWith("/api/v1/skills/")) {
      hits.v1Detail++;
      lastAuthHeader = req.headers.get("authorization");
      seen.set(p, authMaterial);
      const slug = p.split("/")[4] ?? "";
      return new Response(JSON.stringify({ data: registryDetail(slug).skill }), { status: 200, headers: { "content-type": "application/json", "x-ratelimit-remaining": "57", "x-ratelimit-tier": "free" } });
    }
    if (p === "/api/v1/skills") {
      hits.v1++;
      lastAuthHeader = req.headers.get("authorization");
      seen.set(p, authMaterial);
      if (!lastAuthHeader) return new Response(JSON.stringify({ error: { code: "MISSING_API_KEY", message: "API key is required." } }), { status: 401 });
      if (lastAuthHeader.includes("invalid")) return new Response(JSON.stringify({ error: { code: "INVALID_API_KEY", message: "Invalid or expired key." } }), { status: 401 });
      return new Response(JSON.stringify(skillsPayload(url.searchParams.get("q") ?? "")), { status: 200, headers: { "content-type": "application/json", "x-ratelimit-remaining": "57", "x-ratelimit-tier": "free" } });
    }
    if (p === "/api/v1/stats") {
      hits.v1++;
      seen.set(p, authMaterial);
      return new Response(JSON.stringify({ data: { key: { tier: "free" }, usage: { today: 3, remaining: 97, limit: 100 }, history: [] } }), { status: 200, headers: { "content-type": "application/json", "x-ratelimit-remaining": "97", "x-ratelimit-tier": "free" } });
    }
    if (p.startsWith("/api/registry/")) {
      hits.registryDetail++;
      registryAuthHeader = req.headers.get("authorization");
      if (registryMode === "http500") return new Response("boom", { status: 500 });
      if (registryMode === "malformed") return new Response("not-json{{", { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify(registryDetail(p.split("/")[3])), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (p === "/api/registry") {
      hits.registry++;
      registryAuthHeader = req.headers.get("authorization");
      if (url.searchParams.get("fail") === "429" || registryMode === "rate429") return new Response(JSON.stringify({ error: { code: "RATE_LIMIT_EXCEEDED", message: "Daily limit reached" } }), { status: 429, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-tier": "free" } });
      if (registryMode === "http500") return new Response("boom", { status: 500 });
      if (registryMode === "malformed") return new Response("not-json{{", { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify(registryPayload(url.searchParams.get("q") ?? "")), { status: 200, headers: { "content-type": "application/json" } });
    }
    // GitHub mock (for evaluateSkill tree/readme evidence)
    if (p.startsWith("/repos/mockorg/alpha-indicators/git/trees/")) return new Response(JSON.stringify({ tree: [{ path: "SKILL.md", type: "blob" }, { path: "README.md", type: "blob" }, { path: "tests/test_suite.py", type: "blob" }] }), { status: 200 });
    if (p.startsWith("/repos/mockorg/alpha-indicators/readme")) return new Response(JSON.stringify({ content: Buffer.from("# Alpha Indicator Suite\nTechnical indicators: rsi, macd.\n").toString("base64"), encoding: "base64" }), { status: 200 });
    if (p.startsWith("/repos/mockorg/alpha-indicators")) return new Response(JSON.stringify({ full_name: "mockorg/alpha-indicators", html_url: "https://github.com/mockorg/alpha-indicators", description: "indicators", stargazers_count: 520, forks_count: 61, open_issues_count: 4, language: "Python", pushed_at: new Date().toISOString(), default_branch: "main", license: { spdx_id: "MIT", key: "mit" }, topics: ["rsi"] }), { status: 200 });
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
  },
});

process.env.SD_API_BASE = `http://127.0.0.1:${server.port}`;
process.env.GITHUB_API_BASE = `http://127.0.0.1:${server.port}`;
process.env.SKILLSDIRECTORY_API_KEY = TEST_KEY;

const { reserve, quotaStatus, _resetForTests, SD_DOCUMENTED_DAILY_LIMIT, SD_INTERNAL_CEILING, SD_RESERVED_UNUSED, SD_PURPOSE_BUDGETS, utcDateKey, nextUtcReset, SdQuotaExhaustedError, SdPurposeBudgetError, canRequest } = await import("../src/lib/skills/sd/quota.ts");
const client = await import("../src/lib/skills/sd/client.ts");
const discovery = await import("../src/lib/skills/sd/discovery.ts");
const lifecycle = await import("../src/lib/skills/lifecycle.ts");
const { db } = await import("../src/lib/db.ts");
const perms = await import("../src/lib/skills/permissions.ts");

let passed = 0, failed = 0;
const failures: Array<{ name: string; message: string }> = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; console.log(`  PASS  ${name}`); }
  catch (e) { failed++; failures.push({ name, message: e?.message ?? String(e) }); console.log(`  FAIL  ${name}: ${e?.message ?? e}`); }
}

console.log(`mock server on :${server.port} · DB ${process.env.DATABASE_URL}`);

/* ── idempotent start: clear every table the suite touches ───────────────── */
await _resetForTests();
await db.skillAssignment.deleteMany({});
await db.trainingProgram.deleteMany({});
await db.upgradeProposal.deleteMany({});
await db.skillEvaluation.deleteMany({});
await db.skillGap.deleteMany({});
await db.skillRecord.deleteMany({});
await db.skillSourceRepo.deleteMany({});
await db.discoveryRun.deleteMany({});
await db.workforceAuditRun.deleteMany({});
await db.ownerApproval.deleteMany({});
await db.managerMessage.deleteMany({});
await db.noticeboardPost.deleteMany({});
await db.officeTask.deleteMany({});
await db.auditLog.deleteMany({});

/* ── 1. API authentication ──────────────────────────────────────────────── */
await test("1a. v1 requests send Authorization: Bearer <key>", async () => {
  await _resetForTests();
  const r = await client.searchSkills({ q: "indicators", limit: 10 });
  assert.equal(r.fromCache, false);
  assert.ok(lastAuthHeader?.startsWith("Bearer "), "no bearer header seen");
  assert.ok(lastAuthHeader?.includes(TEST_KEY), "bearer header lacks key");
});
await test("1b. registry requests never carry the API key", async () => {
  await client.registrySearch({ q: "indicators", limit: 5 });
  assert.equal(registryAuthHeader, null, "registry request leaked an Authorization header");
});
await test("1c. x-api-key alternative is supported", async () => {
  await _resetForTests();
  await client.getUsageStats({ auth: "x-api-key" });
  assert.equal(seen.get("/api/v1/stats"), TEST_KEY, "x-api-key header must carry the key");
});

/* ── 2. key never exposed ───────────────────────────────────────────────── */
await test("2. the API key never appears in errors or status (client-side)", async () => {
  process.env.SKILLSDIRECTORY_API_KEY = INVALID_KEY;
  await assert.rejects(() => client.searchSkills({ q: "x", cache: undefined }), (e: any) => e instanceof client.SdAuthError);
  const st = client.clientStatus();
  assert.ok(!JSON.stringify(st).includes(INVALID_KEY), "status leaks key");
  const status = await quotaStatus();
  assert.ok(!JSON.stringify(status).includes(INVALID_KEY), "quota ledger leaks key");
  process.env.SKILLSDIRECTORY_API_KEY = TEST_KEY;
});

/* ── 3. 80/day ceiling ──────────────────────────────────────────────────── */
await test("3. the 80-request ceiling cannot be exceeded (81st refused)", async () => {
  await _resetForTests();
  const budgets = { OPS: 500 }; // the hard ceiling is what's under test here
  for (let i = 0; i < 80; i++) await reserve("OPS", "/t/ceiling", "TEST", { purposeBudgets: budgets });
  await assert.rejects(() => reserve("OPS", "/t/ceiling", "TEST", { purposeBudgets: budgets }), SdQuotaExhaustedError);
  const q = await quotaStatus();
  assert.equal(q.used, 80, "ledger must equal exactly 80");
  assert.ok(q.pausedUntil, "ceiling must pause the rest of the UTC day");
  assert.equal(q.ceiling, 80); assert.equal(q.documentedLimit, 100); assert.equal(q.reservedUnused, 20);
});
await test("3b. constants: documented 100 / ceiling 80 / reserved 20 / budgets sum ≤ 80", () => {
  assert.equal(SD_DOCUMENTED_DAILY_LIMIT, 100);
  assert.equal(SD_INTERNAL_CEILING, 80);
  assert.equal(SD_RESERVED_UNUSED, 20);
  const sum = Object.values(SD_PURPOSE_BUDGETS).reduce((a, b) => a + b, 0);
  assert.ok(sum <= 80, `planning budgets sum ${sum} must not exceed 80`);
});

/* ── 4. concurrent employees share the counter ──────────────────────────── */
await test("4. concurrent employees cannot bypass the shared counter", async () => {
  await _resetForTests();
  const callers = Array.from({ length: 60 }, (_, i) => reserve("SEARCH_NEW", "/t/concurrent", `EMPLOYEE_${i}`, { n: 2, allowReservePool: true }));
  const results = await Promise.allSettled(callers);
  const fulfilled = results.filter((r) => r.status === "fulfilled").length;
  const rejected = results.filter((r) => r.status === "rejected").length;
  const q = await quotaStatus();
  assert.equal(q.used, 80, `ledger must cap at exactly 80 (got ${q.used})`);
  assert.equal(fulfilled, 40, "40 callers × 2 = 80 fit under the ceiling");
  assert.equal(rejected, 20, "the rest must be refused");
  const byEmployee = Object.values(q.byEmployee).reduce((a, b) => a + b, 0);
  assert.equal(byEmployee, 80, "per-employee ledger must also total 80");
});

/* ── 5. UTC daily reset ─────────────────────────────────────────────────── */
await test("5. UTC daily reset starts a fresh ledger at midnight", async () => {
  await _resetForTests(); // isolate from test 3's ceiling pause
  const now = new Date();
  const yesterday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 23, 30));
  const yKey = utcDateKey(yesterday);
  await db.sdQuotaDay.upsert({
    where: { date: yKey },
    create: { date: yKey, used: 80, pausedUntil: nextUtcReset(yesterday) },
    update: { used: 80, pausedUntil: nextUtcReset(yesterday) },
  });
  const before = await quotaStatus(yesterday);
  assert.equal(before.used, 80);
  const r = await reserve("OPS", "/t/reset", "TEST"); // today's ledger is empty
  assert.equal(r.used, 1, "a new UTC day must start from zero");
  const today = await quotaStatus();
  assert.equal(today.used, 1);
  assert.ok(today.resetAt > new Date().toISOString(), "resetAt must be in the future");
  assert.equal(utcDateKey(nextUtcReset(now)).slice(0, 10) > utcDateKey(now), true);
});

/* ── 6. rate-limit headers ──────────────────────────────────────────────── */
await test("6. X-RateLimit-Remaining / X-RateLimit-Tier are read and stored", async () => {
  await _resetForTests();
  const r = await client.searchSkills({ q: "headers", limit: 5 });
  assert.equal(r.rateLimitHeaders["x-ratelimit-remaining"], "57");
  assert.equal(r.rateLimitHeaders["x-ratelimit-tier"], "free");
  const q = await quotaStatus();
  assert.equal(q.lastHeaders["x-ratelimit-remaining"], "57");
  assert.equal(q.lastHeaders["x-ratelimit-tier"], "free");
});

/* ── 7. HTTP 429 → pause, no retry ──────────────────────────────────────── */
await test("7. HTTP 429 pauses ALL SkillsDirectory requests until reset (no retry)", async () => {
  await _resetForTests();
  registryMode = "rate429";
  const hitsBefore = hits.registry;
  await assert.rejects(() => client.registrySearch({ q: `pause-${Date.now()}`, cache: undefined }), client.SdRateLimitError);
  assert.equal(hits.registry, hitsBefore + 1, "a 429 must never be retried automatically");
  let q = await quotaStatus();
  assert.equal(q.rate429s, 1);
  assert.ok(q.pausedUntil, "429 must set pausedUntil");
  await assert.rejects(() => client.registrySearch({ q: `after-429-${Date.now()}`, cache: undefined }), SdQuotaExhaustedError);
  assert.equal(hits.registry, hitsBefore + 1, "paused requests must not reach the network");
  assert.equal((await canRequest()).ok, false);
  // honest recovery = the documented reset (simulate next-day ledger via direct update)
  await db.sdQuotaDay.update({ where: { date: q.date }, data: { pausedUntil: null } });
  registryMode = "ok";
  assert.equal((await canRequest()).ok, true);
});

/* ── 8. cache ───────────────────────────────────────────────────────────── */
await test("8. duplicate searches are answered from cache at zero quota", async () => {
  await _resetForTests();
  const before = hits.registry;
  const r1 = await client.registrySearch({ q: "cache-me", limit: 10 });
  const usedAfterFirst = (await quotaStatus()).used;
  const r2 = await client.registrySearch({ q: "cache-me", limit: 10 });
  assert.equal(r1.fromCache, false);
  assert.equal(r2.fromCache, true, "second identical call must be cached");
  assert.equal(hits.registry, before + 1, "server must see only ONE network call");
  assert.equal(r2.requestsUsed, 0);
  const q = await quotaStatus();
  assert.equal(q.used, usedAfterFirst, "cache hit must not consume quota");
  assert.ok(q.cacheHits >= 1, "cache hit must be recorded");
  const cs = await client.cacheStats();
  assert.ok(cs.entries >= 1);
});

/* ── 9. Pro-only endpoints ──────────────────────────────────────────────── */
await test("9. Pro-only endpoints (semantic search, scan, MCP) are structurally blocked", async () => {
  await _resetForTests();
  const usedBefore = (await quotaStatus()).used;
  await assert.rejects(() => client.sdRequest("/api/v1/skills/search?q=agent+security&limit=20", { purpose: "SEARCH_NEW" }), client.SdProEndpointError);
  await assert.rejects(() => client.sdRequest("/api/v1/scan", { purpose: "VERIFY", method: "POST" }), client.SdProEndpointError);
  await assert.rejects(() => client.sdRequest("/api/mcp", { purpose: "OPS" }), client.SdProEndpointError);
  assert.equal(hits.pro, 0, "no paid endpoint may ever be reached");
  assert.equal((await quotaStatus()).used, usedBefore, "blocked calls consume no quota");
  assert.deepEqual(client.SD_PRO_BLOCKED_PATHS, ["/api/v1/skills/search", "/api/v1/scan", "/api/mcp"]);
});

/* ── 10. missing / invalid key ──────────────────────────────────────────── */
await test("10. missing API key → typed MISSING_API_KEY before any network call; invalid key → typed error; registry still works", async () => {
  await _resetForTests();
  delete process.env.SKILLSDIRECTORY_API_KEY;
  const v1Before = hits.v1;
  await assert.rejects(() => client.searchSkills({ q: "no-key" }), (e: any) => {
    assert.equal(e.code, "MISSING_API_KEY");
    assert.ok(e instanceof client.SdAuthError);
    return true;
  });
  assert.equal(hits.v1, v1Before, "no HTTP call may be made without a key");
  const reg = await client.registrySearch({ q: "fallback", limit: 5 });
  assert.equal(reg.fromCache, false, "registry fallback works without a key");
  assert.equal(client.clientStatus().mode, "REGISTRY_FALLBACK");
  // invalid key → server 401 INVALID_API_KEY
  process.env.SKILLSDIRECTORY_API_KEY = INVALID_KEY;
  await assert.rejects(() => client.searchSkills({ q: "bad-key", cache: undefined }), (e: any) => e.code === "INVALID_API_KEY");
  process.env.SKILLSDIRECTORY_API_KEY = TEST_KEY;
});

/* ── 11. registry errors don't crash the manager ────────────────────────── */
await test("11. registry HTTP 500 / malformed JSON produce honest failures, not crashes", async () => {
  await _resetForTests();
  registryMode = "http500";
  await assert.rejects(() => client.registrySearch({ q: `err500-${Date.now()}`, cache: undefined }), client.SdHttpError);
  registryMode = "malformed";
  await assert.rejects(() => client.registrySearch({ q: `badjson-${Date.now()}`, cache: undefined }), client.SdHttpError);
  registryMode = "ok";
  const res = await discovery.runSdDiscovery("SD_SCHEDULED", { notify: false });
  assert.ok(["COMPLETED", "FAILED"].includes(res.status), "discovery must return an honest status");
  assert.ok(res.error === undefined || typeof res.error === "string");
});

/* ── 12. security gate / no auto-install ────────────────────────────────── */
await test("12a. discovery stores candidates behind the security gate; grades C/D are auto-rejected", async () => {
  await _resetForTests();
  // seed an open gap so the plan is gap-driven
  await db.skillGap.create({ data: { deptKey: "TECH_RESEARCH", agentRole: "TECHNICAL_ANALYST", capability: "technical indicators", severity: "HIGH", status: "OPEN", evidence: "mock gap for sd tests" } });
  const res = await discovery.runSdDiscovery("SD_SCHEDULED", { notify: false });
  assert.equal(res.status, "COMPLETED");
  const records = await db.skillRecord.findMany({ where: { sourceProvider: "SKILLSDIRECTORY" } });
  const bySlug = Object.fromEntries(records.map((r) => [r.slug, r]));
  assert.equal(bySlug["risky-auto-installer"]?.status, "REJECTED", "grade D must be rejected");
  assert.ok(String(bySlug["risky-auto-installer"]?.rejectReason).includes("Grade D"));
  assert.equal(bySlug["risky-auto-installer"]?.gateStatus, "REJECT");
  assert.equal(bySlug["grade-c-helper"]?.status, "REJECTED", "grade C must be rejected by default");
  assert.equal(bySlug["grade-c-helper"]?.gateStatus, "REJECT_DEFAULT");
  assert.equal(bySlug["alpha-indicator-suite"]?.gateStatus, "ELIGIBLE_FOR_REVIEW");
  assert.equal(bySlug["alpha-indicator-suite"]?.licence, "MIT");
  assert.equal(bySlug["alpha-indicator-suite"]?.status, "PENDING_EVALUATION", "grade A is stored for review — nothing more");
  assert.equal(bySlug["ungraded-skill"]?.gateStatus, "UNVERIFIED_INSPECT_SOURCE", "missing grade → unverified");
});
await test("12b. untrusted skills are NEVER auto-installed (no assignments, no approvals, no deployment)", async () => {
  const assignments = await db.skillAssignment.count();
  const approvals = await db.ownerApproval.count({ where: { kind: "SKILL_UPGRADE" } });
  const integrated = await db.skillRecord.count({ where: { sourceProvider: "SKILLSDIRECTORY", status: "INTEGRATED" } });
  const deployed = await db.upgradeProposal.count({ where: { stage: { in: ["APPROVED", "DEPLOYED"] } } });
  assert.equal(assignments, 0, "discovery must never create assignments");
  assert.equal(approvals, 0, "discovery must never create owner approvals");
  assert.equal(integrated, 0, "discovery must never mark anything integrated");
  assert.equal(deployed, 0, "discovery must never deploy");
});
await test("12c. securityGate mapping is complete (A/B/C/D/F/missing)", () => {
  assert.equal(discovery.securityGate("A").status, "ELIGIBLE_FOR_REVIEW");
  assert.equal(discovery.securityGate("B").status, "MANUAL_REVIEW_REQUIRED");
  assert.equal(discovery.securityGate("C").status, "REJECT_DEFAULT");
  assert.equal(discovery.securityGate("D").status, "REJECT");
  assert.equal(discovery.securityGate("F").status, "REJECT");
  assert.equal(discovery.securityGate(null).status, "UNVERIFIED_INSPECT_SOURCE");
  assert.equal(discovery.securityGate("").status, "UNVERIFIED_INSPECT_SOURCE");
});
await test("12d. the Skills Manager still has no forbidden powers (fail closed)", () => {
  for (const cap of ["access_broker_secrets", "place_trades", "enable_live_trading", "modify_risk_limits", "merge_own_pull_request", "grant_self_permissions", "execute_arbitrary_github_code", "bypass_api_quota"] as const) {
    assert.equal(perms.isDenied(cap), true, `${cap} must be denied`);
    assert.throws(() => perms.assertAllowed(cap), undefined, `${cap} must throw`);
  }
  assert.equal(perms.isAllowed("search_skill_directory"), true);
});

/* ── 13. approval + rollback workflows ──────────────────────────────────── */
await test("13. eligible candidate → evaluation → proposal → owner approval → deployed → rollback", async () => {
  const skill = await db.skillRecord.findUnique({ where: { slug: "alpha-indicator-suite" } });
  assert.ok(skill, "candidate from test 12a must exist");
  // the MAPPED stage assigns target roles/departments (real lifecycle step)
  await db.skillRecord.update({ where: { id: skill.id }, data: { agentRoles: JSON.stringify(["TECHNICAL_ANALYST"]), deptKeys: JSON.stringify(["TECH_RESEARCH"]) } });
  // evaluation (mock GitHub serves repo/tree/readme — no real network)
  const evaluation = await lifecycle.evaluateSkill(skill.id);
  assert.ok(evaluation.total > 0);
  const proposal = await lifecycle.createUpgradeProposal(skill.id);
  assert.ok(proposal.proposalId);
  const approval = await lifecycle.submitProposalForApproval(proposal.proposalId, { via: "WEB" });
  assert.ok(approval.approvalId);
  const oa = await db.ownerApproval.findUnique({ where: { approvalId: approval.approvalId } });
  assert.equal(oa?.status, "PENDING", "owner approval must start PENDING");
  // unapproved deployment is impossible: decide() is owner-only — simulate the owner web decision
  const decided = await lifecycle.decideUpgradeProposal(approval.approvalId, "APPROVED", "OWNER_WEB", "test approval");
  assert.equal(decided?.decision, "APPROVED");
  const after = await db.skillRecord.findUnique({ where: { id: skill.id } });
  assert.equal(after?.status, "INTEGRATED");
  assert.equal(after?.version, "v2");
  assert.equal(after?.rollbackVersion, "v0");
  const assignments = await db.skillAssignment.findMany({ where: { skillId: skill.id } });
  assert.ok(assignments.length > 0 && assignments.every((a) => a.status === "ACTIVE" && a.version === "v2"));
  // rollback to the last known-good version
  const rb = await lifecycle.rollbackUpgrade(proposal.proposalId, "test rollback");
  assert.equal(rb.restoredVersion, "v0");
  const rolled = await db.skillRecord.findUnique({ where: { id: skill.id } });
  assert.equal(rolled?.version, "v0");
  const rolledAssign = await db.skillAssignment.findFirst({ where: { skillId: skill.id } });
  assert.equal(rolledAssign?.version, "v0");
  const prop = await db.upgradeProposal.findUnique({ where: { id: proposal.proposalId } });
  assert.equal(prop?.stage, "ROLLED_BACK");
});

/* ── purpose budget guard ───────────────────────────────────────────────── */
await test("bonus: purpose planning budgets are enforced (with reserve-pool escape)", async () => {
  await _resetForTests();
  await reserve("DETAILS", "/t/budget", "TEST", { purposeBudgets: { DETAILS: 1 } }); // 1st fits the budget
  await assert.rejects(() => reserve("DETAILS", "/t/budget", "TEST", { purposeBudgets: { DETAILS: 1 } }), SdPurposeBudgetError); // 2nd over budget
  const r = await reserve("DETAILS", "/t/budget", "TEST", { purposeBudgets: { DETAILS: 1 }, allowReservePool: true }); // reserve pool escape (rejected call consumed nothing)
  assert.equal(r.used, 2);
});

/* ── reports ────────────────────────────────────────────────────────────── */
await test("bonus: all five DB-driven reports generate from real rows", async () => {
  const fs = await import("node:fs");
  const reports = await import("../src/lib/skills/sd/reports.ts");
  const files = await reports.generateAllSdReports();
  assert.equal(files.files.length, 5);
  for (const f of files.files) {
    assert.ok(fs.existsSync(f), `${f} must exist`);
    const content = fs.readFileSync(f, "utf8");
    assert.ok(!content.includes("undefined"), `${f} must not contain 'undefined'`);
    assert.ok(!content.includes("NaN"), `${f} must not contain 'NaN'`);
  }
  const usageFile = files.files.find((f) => f.includes("api_usage_and_quota_report"));
  const usage = fs.readFileSync(usageFile!, "utf8");
  assert.ok(usage.includes("internal ceiling"), "usage report must document the internal ceiling");
  assert.ok(usage.includes("Reserved unused capacity | 20"), "usage report must show the 20 reserved requests");
});

server.stop(true);
console.log(`\n═══ SkillsDirectory test suite: ${passed} passed, ${failed} failed ═══`);
if (failures.length) { for (const f of failures) console.log(`  FAILED ${f.name}: ${f.message}`); process.exit(1); }
process.exit(0);
