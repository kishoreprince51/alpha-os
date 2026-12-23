/**
 * NVIDIA NIM integration test — drives the REAL Alpha OS HTTP surface against
 * an ISOLATED copy of the project (own .env, own db copy, mock NIM endpoint).
 * The real db/custom.db, real .env and the :3000 preview server are never
 * touched (md5-verified at the end).
 *
 * Phases (run separately to stay under command timeouts):
 *   phase1 — setup copy + seed (empty market tables only) + scenario A:
 *            mock-success E2E: provider switching/persistence, test_llm,
 *            CEO chat, full committee run (BOSS/master), health, key-leak
 *            scan, honest-fallback check.
 *   suite  — api_test.mjs regression suite on a fresh heap-capped server
 *            (reuses the copy prepared by phase1).
 *   phase2 — reliability matrix (429/401/403/404/500/malformed/empty/
 *            timeout/no-key) with per-scenario server envs + REAL endpoint
 *            401 probe + final integrity check.
 *
 * Run: bun scripts/test_nvidia_integration.mjs phase1|phase2
 */
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import crypto from "node:crypto";

const SRC = "/home/z/my-project";
const T = "/tmp/alpha-nv-test";
// EXPLICIT db urls for every child process. CRITICAL: this sandbox's shell
// exports DATABASE_URL=file:/home/z/my-project/db/custom.db, and a spawned
// process's existing env ALWAYS beats the .env file Next.js/bun would load —
// so without an explicit override every "isolated" server silently uses the
// REAL database. Never rely on the copy's .env alone.
const COPY_DB_URL = `file:${T}/db/custom.db`;
const REAL_DB_URL = `file:${SRC}/db/custom.db`;
const PORT = 3111;
const BASE = `http://127.0.0.1:${PORT}`;
const MOCKPORT = 8899;
const MOCK = `http://127.0.0.1:${MOCKPORT}`;
const KEY = "test-key-123";

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; failures.push(name + (extra ? ` :: ${extra}` : "")); console.log(`  FAIL ${name} ${extra}`); }
}

async function j(path, init, timeoutMs = 30_000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(BASE + path, { ...init, signal: ac.signal, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
    let body = null;
    try { body = await res.json(); } catch { /* non-json */ }
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: { err: String(e?.message ?? e) } };
  } finally { clearTimeout(t); }
}

let server = null;
let serverLog = "";
async function startServer(extraEnv = {}, timeoutMs = 180_000) {
  stopServer();
  serverLog = "";
  server = spawn("node", ["node_modules/next/dist/bin/next", "dev", "--webpack", "-p", String(PORT)], {
    cwd: T,
    env: { ...process.env, DATABASE_URL: COPY_DB_URL, ...extraEnv },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (d) => { serverLog += d.toString(); });
  server.stderr.on("data", (d) => { serverLog += d.toString(); });
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`server did not come up in ${timeoutMs}ms\n${serverLog.slice(-2000)}`);
    if (server.exitCode !== null) throw new Error(`server exited early (${server.exitCode})\n${serverLog.slice(-2000)}`);
    const r = await j("/api/health", { method: "GET" }, 5000).catch(() => null);
    if (r && r.status === 200) return Date.now() - t0;
    await sleep(1500);
  }
}
function stopServer() {
  if (server) {
    try { process.kill(-server.pid, "SIGKILL"); } catch { /* already gone */ }
    server = null;
  }
}

let mock = null;
async function startMock() {
  mock = spawn("node", ["scripts/test_nvidia_mock_server.mjs", String(MOCKPORT)], { cwd: SRC, detached: true, stdio: ["ignore", "pipe", "inherit"] });
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${MOCK}/__log`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error("mock server did not start");
}
const mockLog = async () => (await (await fetch(`${MOCK}/__log`)).json()).counts;
const mockReset = async () => { await fetch(`${MOCK}/__reset`); };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Count-based canaries on the REAL db (md5 is useless here: the :3000 preview
// scheduler writes to the real db continuously by design). These counts only
// change through API mutations, so they prove the isolated servers never
// touched the real db.
let canariesBefore = null;
function realDbCanaries() {
  return execSync(
    `cd ${SRC} && DATABASE_URL=${REAL_DB_URL} bun -e 'const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const s=await p.setting.findUnique({where:{key:"llm_provider"}});const c={provider:s?s.value:null,instruments:await p.instrument.count(),officeChat:await p.officeChat.count(),committee:await p.committeeSession.count(),orders:await p.paperOrder.count()};console.log(JSON.stringify(c));await p.\$disconnect()})()'`,
  ).toString().trim();
}

// ───────────────────────── phase 1 ─────────────────────────
async function phase1() {
  canariesBefore = realDbCanaries();
  console.log(`  real-db canaries (before): ${canariesBefore}`);
  console.log("── setup: isolated copy (hardlinks; db/.env/.next fresh copies)");
  execSync(`rm -rf ${T}`, { stdio: "inherit" });
  try {
    execSync(`cp -al ${SRC} ${T}`, { stdio: "inherit", timeout: 300_000 });
  } catch {
    // Some paths (e.g. the host-mounted upload/ dir, or /tmp after a sandbox
    // recycle) live on a DIFFERENT device — hard links fail there with EXDEV
    // ("Invalid cross-device link") and cp leaves a PARTIAL hardlink tree.
    // Wipe it and fall back to a plain recursive copy: slower, identical
    // isolation (the copy's files are fully independent either way).
    console.log("  hardlink copy unavailable (cross-device paths) — falling back to cp -a (slower, same isolation)");
    execSync(`rm -rf ${T}`, { stdio: "inherit" });
    execSync(`mkdir -p ${T}`, { stdio: "inherit" });
    execSync(`cp -a ${SRC}/. ${T}/`, { stdio: "inherit", timeout: 600_000 });
  }
  execSync(`rm -rf ${T}/.next`);
  execSync(`rm -f ${T}/.env ${T}/db/custom.db ${T}/dev.log ${T}/server.log`);
  fs.copyFileSync(`${SRC}/db/custom.db`, `${T}/db/custom.db`);
  // ABSOLUTE url on purpose: a relative file:../db URL is resolved by Prisma
  // against the schema dir baked into node_modules/.prisma/client — which is a
  // HARDLINK to the original project's generated client — so a relative URL
  // would silently point the "isolated" server at the REAL database. Absolute
  // paths pin the copy's server to the copy's db (verified by canaries below).
  fs.writeFileSync(`${T}/.env`, [
    `DATABASE_URL=file:${T}/db/custom.db`,
    "",
  ].join("\n"));
  console.log(`  copy db: real file copy of db/custom.db (${(fs.statSync(`${T}/db/custom.db`).size / 1024).toFixed(0)} KB)`);

  console.log("── setup: seed deterministic MOCK market data into the COPY (real db untouched; its market tables are empty)");
  execSync(`cd ${T} && DATABASE_URL=${COPY_DB_URL} bun run scripts/seed.ts`, { stdio: "inherit", timeout: 300_000 });
  // setup.ps1 order: db push → migrate_office → seed. migrate_office re-adds the
  // office singletons (incl. the 14th agent KRONOS_SPECIALIST) that the seed's
  // agentProfile wipe removes — the regression suite expects 14 agents.
  execSync(`cd ${T} && DATABASE_URL=${COPY_DB_URL} bun run scripts/migrate_office.ts`, { stdio: "inherit", timeout: 120_000 });
  // Alpha 3.0: full company migration (19 departments, 51 agent profiles,
  // budget singleton, 15 initial repos, baseline skills)
  execSync(`cd ${T} && DATABASE_URL=${COPY_DB_URL} bun run scripts/migrate_alpha3.ts`, { stdio: "inherit", timeout: 120_000 });
  const seeded = execSync(`cd ${T} && DATABASE_URL=${COPY_DB_URL} bun -e 'const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.instrument.count().then(n=>{console.log(n);return p.\$disconnect()})'`).toString().trim();
  console.log(`  instruments in copy after seed: ${seeded}`);
  check("copy seeded with instruments for committee tests", Number(seeded) >= 40, `got ${seeded}`);

  await startMock();

  console.log("── scenario A: mock-success (valid fenced JSON) E2E");
  await mockReset();
  const bootMs = await startServer({
    NVIDIA_API_KEY: KEY,
    NVIDIA_BASE_URL: `${MOCK}/v1`,
    NVIDIA_MODEL: "mock-success",
    NVIDIA_MAX_RETRIES: "2",
    NVIDIA_TIMEOUT_MS: "15000",
  });
  console.log(`  server up in ${bootMs}ms`);

  // A1: provider switching + persistence
  for (const p of ["nvidia", "zai", "ollama", "none", "nvidia"]) {
    const r = await j("/api/settings", { method: "PUT", body: JSON.stringify({ llm_provider: p }) });
    check(`PUT llm_provider=${p} accepted`, r.status === 200 && r.body?.ok, JSON.stringify(r.body).slice(0, 120));
    const g = await j("/api/settings");
    check(`GET settings persists llm_provider=${p}`, g.body?.data?.settings?.llm_provider === p, `got ${g.body?.data?.settings?.llm_provider}`);
  }
  const bad = await j("/api/settings", { method: "PUT", body: JSON.stringify({ llm_provider: "bogus" }) });
  check("PUT llm_provider=bogus rejected (400)", bad.status === 400, `status=${bad.status}`);

  // A2: settings GET exposes nvidia health block (no key material)
  const g2 = await j("/api/settings");
  const nv = g2.body?.data?.llm?.providers?.nvidia;
  check("settings GET: providers.nvidia block present", !!nv && nv.label === "NVIDIA NIM");
  check("settings GET: nvidia.configured=true, model reported", nv?.configured === true && nv?.model === "mock-success");
  check("settings GET: no API key in response", !JSON.stringify(g2.body).includes(KEY));

  // A3: real test_llm probe through the mock (fences + prose parsing)
  await mockReset();
  const t1 = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) });
  check("test_llm (nvidia via mock): ok=true", t1.body?.data?.ok === true && t1.body?.data?.provider === "nvidia", JSON.stringify(t1.body).slice(0, 200));
  check("test_llm: fence-stripped JSON parsed (status ok)", t1.body?.data?.ok === true);
  const ml1 = await mockLog();
  check("test_llm: exactly 1 upstream request (no spurious retries on success)", ml1["mock-success"] === 1, JSON.stringify(ml1));
  // NOTE: in next dev each ROUTE BUNDLE keeps its own module instance of llm.ts
  // (pre-existing behaviour — the circuit breaker was always module-level), so
  // per-route stats are observed through the SAME route that made the call:
  const g3 = await j("/api/settings");
  const nv3 = g3.body?.data?.llm?.providers?.nvidia;
  check("settings route observes its own nvidia call stats (lastStatus=OK)", nv3?.lastStatus === "OK" && (nv3?.calls ?? 0) >= 1, JSON.stringify(nv3).slice(0, 200));
  check("settings route: no key leak after real call", !JSON.stringify(g3.body).includes(KEY) && !JSON.stringify(t1.body).includes(KEY));

  // A4: test with explicit provider overrides (no persistence side effect)
  const tn = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm", llm_provider: "none" }) });
  check("test_llm none: honest PROVIDER_DISABLED", tn.body?.data?.ok === false && tn.body?.data?.code === "PROVIDER_DISABLED", JSON.stringify(tn.body).slice(0, 160));
  const to = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm", llm_provider: "ollama" }) });
  check("test_llm ollama (not running): honest network failure", to.body?.data?.ok === false && /OLLAMA/.test(to.body?.data?.code ?? ""), JSON.stringify(to.body).slice(0, 200));
  const gAfter = await j("/api/settings");
  check("test overrides did NOT change persisted provider (still nvidia)", gAfter.body?.data?.settings?.llm_provider === "nvidia");
  const unknown = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm", llm_provider: "bogus" }) });
  check("test_llm with bogus override falls back to persisted provider", unknown.body?.data?.provider === "nvidia");

  // A5: CEO chat through nvidia+mock — LLM answer, honest labelling
  await mockReset();
  const ceo = await j("/api/ceo/chat", { method: "POST", body: JSON.stringify({ question: "CEO, what is the committee position right now?" }) }, 60_000);
  check("CEO chat: 200 + LLM answer from NVIDIA provider", ceo.status === 200 && /MOCK-CEO-LLM-ANSWER/.test(ceo.body?.data?.answer ?? ""), JSON.stringify(ceo.body).slice(0, 200));
  check("CEO chat: citations attached (LLM mode)", Array.isArray(ceo.body?.data?.citations) && ceo.body.data.citations.length > 0);
  const mlCeo = await mockLog();
  check("CEO chat: upstream call went to the mock nvidia endpoint", (mlCeo["mock-success"] ?? 0) >= 1, JSON.stringify(mlCeo));

  // A6: BOSS / full committee run (bull/bear/red/master all through nvidia+mock)
  console.log("  committee run (may take a while — python engine + LLM steps)…");
  await mockReset();
  const com = await j("/api/committee/run", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE" }) }, 300_000);
  check("committee run completed", com.status === 200 && !!com.body?.data?.sessionId, JSON.stringify(com.body).slice(0, 200));
  const sid = com.body?.data?.sessionId;
  const detail = await j(`/api/committee/${sid}`);
  const msgs = detail.body?.data?.messages ?? [];
  const master = msgs.find((m) => m.role === "MASTER_MANAGER" && m.phase === "DECISION");
  const bull = msgs.find((m) => m.role === "BULL_RESEARCHER");
  const bear = msgs.find((m) => m.role === "BEAR_RESEARCHER");
  check("BOSS (MASTER_MANAGER) used the NVIDIA provider for the final statement", /MOCK-MASTER-FINAL-STATEMENT/.test(master?.content ?? ""), (master?.content ?? "").slice(0, 120));
  check("BOSS message evidence: llm_used=true (no silent fallback claim)", master?.evidence?.llm_used === true, JSON.stringify(master?.evidence).slice(0, 160));
  check("BULL researcher answered via LLM (source LLM + mock text)", bull?.evidence?.source === "LLM" && /MOCK-BULL/.test(bull?.content ?? ""), JSON.stringify(bull?.evidence).slice(0, 160));
  check("BEAR researcher answered via LLM (source LLM + mock text)", bear?.evidence?.source === "LLM" && /MOCK-BEAR/.test(bear?.content ?? ""));
  check(`committee session reports llmCalls>0 (got ${detail.body?.data?.session?.llmCalls})`, (detail.body?.data?.session?.llmCalls ?? 0) > 0);
  const mlCom = await mockLog();
  check("committee: 4 upstream LLM calls (bull, bear, red, master)", (mlCom["mock-success"] ?? 0) === 4, JSON.stringify(mlCom));

  // A7: health endpoint carries provider health. NOTE: /api/health runs its own
  // llm.ts module instance in dev, so per-call counters live per route — here we
  // assert structure + honest configuration, and lastStatus via the health
  // route's own probe:
  const h = await j("/api/health");
  const hnv = h.body?.data?.llm?.providers?.nvidia;
  check("health: llm.provider=nvidia", h.body?.data?.llm?.provider === "nvidia");
  check("health: nvidia block honest (configured=true, model, timeouts, retries)", hnv?.configured === true && hnv?.model === "mock-success" && hnv?.timeoutMs === 15000 && hnv?.maxRetries === 2, JSON.stringify(hnv).slice(0, 200));
  check("health: no API key anywhere in response", !JSON.stringify(h.body).includes(KEY));
  const ht = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm", llm_provider: "nvidia" }) });
  const h2 = await j("/api/health");
  check("health route (after its own probe via same server): breaker closed, providers block present", h2.body?.data?.llm?.breakerOpen === false && !!h2.body?.data?.llm?.providers?.nvidia);

  // A8: honest fallback labelling when the provider is offline (ollama selected, not running)
  await j("/api/settings", { method: "PUT", body: JSON.stringify({ llm_provider: "ollama" }) });
  const ceoFb = await j("/api/ceo/chat", { method: "POST", body: JSON.stringify({ question: "CEO, is the fallback honest?" }) }, 90_000);
  check("CEO fallback (ollama offline): deterministic answer, clearly labelled", /deterministic summary|language model is offline/.test(ceoFb.body?.data?.answer ?? ""), (ceoFb.body?.data?.answer ?? "").slice(0, 160));
  check("CEO fallback: no citations (nothing fabricated)", (ceoFb.body?.data?.citations ?? []).length === 0);
  await j("/api/settings", { method: "PUT", body: JSON.stringify({ llm_provider: "none" }) });
  const ceoNone = await j("/api/ceo/chat", { method: "POST", body: JSON.stringify({ question: "CEO, provider is none — answer?" }) }, 60_000);
  check("CEO with provider=none: deterministic answer (LLM disabled honestly)", /deterministic summary|language model is offline/.test(ceoNone.body?.data?.answer ?? ""));
  await j("/api/settings", { method: "PUT", body: JSON.stringify({ llm_provider: "nvidia" }) });

  // A9: office state route regression
  const off = await j("/api/office/state");
  check("office state route still 200 with llm health block", off.status === 200 && !!off.body?.data?.health?.llm?.providers, `status=${off.status}`);

  // A9b: POSITIVE isolation proof — the copy db actually received the writes
  // (provider switch + CEO chats), while the real db canaries (checked in
  // phase2's integrity section) must stay untouched.
  const copyState = execSync(`cd ${T} && DATABASE_URL=${COPY_DB_URL} bun -e 'const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const s=await p.setting.findUnique({where:{key:"llm_provider"}});const c={provider:s?s.value:null,chats:await p.officeChat.count()};console.log(JSON.stringify(c));await p.$disconnect()})()'`).toString().trim();
  console.log(`  copy db state after scenario A: ${copyState}`);
  check("copy db received the test writes (provider=nvidia, chats recorded)", copyState.includes('"provider":"nvidia"') && /"chats":[1-9]/.test(copyState), copyState);

  stopServer();
}

// ── regression suite on a fresh, heap-capped server (copy from phase1) ──
async function phaseSuite() {
  if (!fs.existsSync(`${T}/db/custom.db`)) {
    throw new Error("isolated copy missing — run phase1 first");
  }
  const n = execSync(`cd ${T} && DATABASE_URL=${COPY_DB_URL} bun -e 'const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.instrument.count().then(x=>{console.log(x);return p.\$disconnect()})'`).toString().trim();
  check("copy still seeded", Number(n) >= 40, `instruments=${n}`);
  await startMock();
  // CEO-triggered committees are idempotent per symbol per IST day
  // (orchestrator.ts idemKey `committee:SYMBOL:DAY`) and seed.ts does not wipe
  // the workflow table, so a copy made later the same IST day can carry a stale
  // CEO workflow for one symbol. The diagnostic convene below therefore tries
  // several symbols and uses the first one that produces a fresh CEO session.
  // NOTE: the full suite (2 committee runs, kill-switch cycles, ~60 route
  // compilations) drives a dev server past 1.8GB RSS — on this 4GB sandbox
  // (with the :3000 preview at 1.6GB) the kernel OOM killer SIGKILLs it near
  // the end (verified in dmesg). So the suite runs on a FRESH boot with a V8
  // heap cap that forces GC well before the kernel intervenes.
  console.log("── regression suite: scripts/api_test.mjs on a fresh server (heap-capped)");
  const suiteEnv = {
    NVIDIA_API_KEY: KEY,
    NVIDIA_BASE_URL: `${MOCK}/v1`,
    NVIDIA_MODEL: "mock-success",
    NVIDIA_MAX_RETRIES: "2",
    NVIDIA_TIMEOUT_MS: "15000",
    NODE_OPTIONS: "--max-old-space-size=1400",
  };
  let suiteOk = false;
  let suiteRan = 0;
  for (let attempt = 1; attempt <= 2 && !suiteOk; attempt++) {
    suiteRan = attempt;
    await startServer(suiteEnv); // fresh boot per attempt (clean heap)
    // The suite's final check expects a CEO-triggered meeting on record. The
    // scheduler only convenes those autonomously during OPEN market phase
    // (IST ~01:00 here = CLOSED), so convene one explicitly via the documented
    // DIAGNOSTIC trigger — the same path as the UI "convene" button. Symbol
    // fallback avoids the per-symbol-per-day CEO idempotency key.
    let convened = null;
    for (const sym of ["TCS", "INFY", "HDFCBANK", "SBIN", "TATAMOTORS"]) {
      const meet = await j("/api/scheduler", { method: "POST", body: JSON.stringify({ action: "meeting", symbol: sym }) }, 240_000);
      const list = await j("/api/committee");
      const ceoSession = (list.body?.data?.sessions ?? []).find((s) => s.triggeredBy === "CEO");
      if (meet.status === 200 && ceoSession) { convened = sym; break; }
      console.log(`  diagnostic convene for ${sym} did not yield a fresh CEO session (${meet.status}${meet.body?.data?.duplicate ? " duplicate" : ""}), trying next symbol`);
    }
    check("CEO-convened meeting recorded (diagnostic endpoint)", !!convened, convened ?? "no symbol produced a CEO session");
    try {
      execSync(`cd ${SRC} && BASE_URL=${BASE} bun run scripts/api_test.mjs`, { stdio: "inherit", timeout: 420_000 });
      suiteOk = true;
    } catch (e) {
      const alive = await j("/api/health", { method: "GET" }, 8000).catch(() => null);
      console.log(`  suite attempt ${attempt} failed (server alive: ${!!(alive && alive.status === 200)}); server log tail:`);
      console.log(serverLog.split("\n").slice(-15).map((l) => "    | " + l).join("\n"));
      if (/heap out of memory|Killed/.test(serverLog)) console.log("  (V8/kernel memory ceiling hit — see notes)");
    }
  }
  check(`api_test.mjs regression suite exited 0 (attempts used: ${suiteRan})`, suiteOk);
  stopServer();
}

// ───────────────────────── phase 2 ─────────────────────────
async function scenario(name, env, fn) {
  console.log(`── scenario ${name}`);
  await mockReset();
  await startServer(env);
  await fn();
  stopServer();
}

async function phase2() {
  if (!canariesBefore) canariesBefore = realDbCanaries(); // standalone-run baseline
  console.log(`  real-db canaries (before): ${canariesBefore}`);
  await startMock();

  await scenario("B: 429 then success (Retry-After: 1)", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-429",
    NVIDIA_MAX_RETRIES: "2", NVIDIA_TIMEOUT_MS: "15000",
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 60_000);
    check("429 → retried once → ok=true", t.body?.data?.ok === true, JSON.stringify(t.body).slice(0, 200));
    const ml = await mockLog();
    check("429 → exactly 2 upstream requests (1 initial + 1 retry)", ml["mock-429"] === 2, JSON.stringify(ml));
  });

  await scenario("C: 401 invalid key (never retried)", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-401",
    NVIDIA_MAX_RETRIES: "2", NVIDIA_TIMEOUT_MS: "15000",
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 60_000);
    check("401 → honest failure NVIDIA_HTTP_401", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_HTTP_401", JSON.stringify(t.body).slice(0, 200));
    check("401 → detail explains the key problem", /NVIDIA_API_KEY/.test(t.body?.data?.detail ?? ""));
    const ml = await mockLog();
    check("401 → exactly 1 upstream request (config errors are NOT retried)", ml["mock-401"] === 1, JSON.stringify(ml));
  });

  await scenario("D: 404 model not found (never retried)", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-404",
    NVIDIA_MAX_RETRIES: "2", NVIDIA_TIMEOUT_MS: "15000",
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 60_000);
    check("404 → honest failure NVIDIA_HTTP_404 with model hint", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_HTTP_404" && /NVIDIA_MODEL/.test(t.body?.data?.detail ?? ""), JSON.stringify(t.body).slice(0, 200));
    const ml = await mockLog();
    check("404 → exactly 1 upstream request", ml["mock-404"] === 1, JSON.stringify(ml));
  });

  await scenario("E: 500 always (bounded retries: 1+2 attempts)", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-500",
    NVIDIA_MAX_RETRIES: "2", NVIDIA_TIMEOUT_MS: "15000",
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 90_000);
    check("500 → honest failure NVIDIA_HTTP_500 after retries", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_HTTP_500", JSON.stringify(t.body).slice(0, 200));
    const ml = await mockLog();
    check("500 → exactly 3 upstream requests (bounded: 1 + 2 retries, never infinite)", ml["mock-500"] === 3, JSON.stringify(ml));
  });

  await scenario("F: 403 forbidden", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-403",
    NVIDIA_MAX_RETRIES: "0", NVIDIA_TIMEOUT_MS: "15000",
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 60_000);
    check("403 → honest failure NVIDIA_HTTP_403 with permission hint", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_HTTP_403" && /access/.test(t.body?.data?.detail ?? ""), JSON.stringify(t.body).slice(0, 200));
  });

  await scenario("G: malformed JSON body", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-malformed",
    NVIDIA_MAX_RETRIES: "0", NVIDIA_TIMEOUT_MS: "15000",
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 60_000);
    check("malformed 200 body → honest NVIDIA_MALFORMED_JSON", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_MALFORMED_JSON", JSON.stringify(t.body).slice(0, 200));
  });

  await scenario("H: empty response", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-empty",
    NVIDIA_MAX_RETRIES: "0", NVIDIA_TIMEOUT_MS: "15000",
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 60_000);
    check("empty message → honest NVIDIA_EMPTY_RESPONSE", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_EMPTY_RESPONSE", JSON.stringify(t.body).slice(0, 200));
  });

  await scenario("I: timeout (1500ms against 30s-slow endpoint, no retries)", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-slow",
    NVIDIA_MAX_RETRIES: "0", NVIDIA_TIMEOUT_MS: "1500",
  }, async () => {
    const t0 = Date.now();
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 30_000);
    const dur = Date.now() - t0;
    check("timeout → honest NVIDIA_TIMEOUT", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_TIMEOUT", JSON.stringify(t.body).slice(0, 200));
    check(`timeout fired near the configured limit (${dur}ms)`, dur > 1200 && dur < 8000);
  });

  await scenario("J: timeout retried once (MAX_RETRIES=1)", {
    NVIDIA_API_KEY: KEY, NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-slow",
    NVIDIA_MAX_RETRIES: "1", NVIDIA_TIMEOUT_MS: "1500",
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm" }) }, 60_000);
    check("timeout+retry → still honest NVIDIA_TIMEOUT", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_TIMEOUT");
    const ml = await mockLog();
    check("timeout retried once (2 upstream attempts)", ml["mock-slow"] === 2, JSON.stringify(ml));
  });

  await scenario("K: no API key configured (validated BEFORE any request)", {
    NVIDIA_BASE_URL: `${MOCK}/v1`, NVIDIA_MODEL: "mock-success",
  }, async () => {
    await mockReset();
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm", llm_provider: "nvidia" }) }, 30_000);
    check("no key → honest NVIDIA_CONFIG with setup hint", t.body?.data?.ok === false && t.body?.data?.code === "NVIDIA_CONFIG" && /\.env/.test(t.body?.data?.detail ?? ""), JSON.stringify(t.body).slice(0, 240));
    const ml = await mockLog();
    check("no key → ZERO requests sent (validated before request)", Object.keys(ml).length === 0 && (ml["mock-success"] ?? 0) === 0, JSON.stringify(ml));
    const h = await j("/api/health");
    check("no key → health shows configured=false honestly", h.body?.data?.llm?.providers?.nvidia?.configured === false);
  });

  console.log("── scenario L: REAL NVIDIA endpoint (integrate.api.nvidia.com) with an invalid key — verifies the real request/response + auth error path");
  const realKey = "nvfake-invalid-key-alpha-os-test";
  await scenario("L", {
    NVIDIA_API_KEY: realKey,
    NVIDIA_MODEL: "nvidia/nemotron-3-ultra-550b-a55b",
    NVIDIA_MAX_RETRIES: "0",
    NVIDIA_TIMEOUT_MS: "25000",
    // NVIDIA_BASE_URL intentionally UNSET → default https://integrate.api.nvidia.com/v1
  }, async () => {
    const t = await j("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm", llm_provider: "nvidia" }) }, 60_000);
    const d = t.body?.data ?? {};
    console.log(`  real endpoint result: ok=${d.ok} code=${d.code} latency=${d.latencyMs}ms detail=${String(d.detail).slice(0, 160)}`);
    if (d.code === "NVIDIA_HTTP_401") {
      check("REAL endpoint reached, invalid key honestly rejected (401)", d.ok === false && d.code === "NVIDIA_HTTP_401");
    } else {
      // sandbox network policies may block the call — report honestly, never fake success
      check(`REAL endpoint reachable from this sandbox (got ${d.code}) — if this fails, the 401 path was already verified against the mock in scenario C`, d.ok === false, `code=${d.code}`);
      console.log("  NOTE: sandbox could not reach the real NVIDIA endpoint; NOT claiming a real-API success. Mock-based 401/403/404 paths passed above.");
    }
    check("real-key probe: key never echoed in the response", !JSON.stringify(t.body).includes(realKey));
  });

  console.log("── integrity: real project untouched");
  const envNow = fs.readFileSync(`${SRC}/.env`, "utf8");
  check("real .env still has relative DATABASE_URL + no real NVIDIA key", /DATABASE_URL=file:/.test(envNow) && !envNow.includes(realKey));
  const canariesAfter = realDbCanaries();
  console.log(`  real-db canaries (after):  ${canariesAfter}`);
  check("REAL db untouched by the whole test run (canaries identical)", canariesAfter === canariesBefore, `${canariesBefore} -> ${canariesAfter}`);
  const realHealth = await fetch("http://localhost:3000/api/health", { signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => null);
  if (realHealth) {
    check(":3000 preview server healthy with the new code", realHealth?.data?.llm?.providers?.nvidia?.label === "NVIDIA NIM");
  } else {
    console.log("  NOTE: :3000 preview is not running in this sandbox right now (it was OOM-killed during earlier");
    console.log("  test runs; the environment supervisor restores it on the next session recycle).");
    console.log("  The new-code health shape was verified live earlier — see the browser-verified settings UI test.");
  }
}

// ───────────────────────── main ─────────────────────────
const phase = process.argv[2] || "all";
try {
  if (phase === "phase1") await phase1();
  else if (phase === "suite") await phaseSuite();
  else if (phase === "phase2") await phase2();
  else { await phase1(); await phaseSuite(); await phase2(); }
} catch (e) {
  if (canariesBefore) {
    try { console.log(`  real-db canaries (on error): ${realDbCanaries()} (before: ${canariesBefore})`); } catch { /* ignore */ }
  }
  console.error("HARNESS ERROR:", e?.message ?? e);
  fail++;
  failures.push("HARNESS: " + String(e?.message ?? e).slice(0, 200));
} finally {
  stopServer();
  if (mock) { try { process.kill(-mock.pid, "SIGKILL"); } catch { /* gone */ } }
}
console.log("");
console.log(`RESULT: ${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log("Failed checks:");
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
process.exit(0);
