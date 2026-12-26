/**
 * Authenticated engine E2E smoke test for the owner-facing engine APIs:
 * /api/replay, /api/vectorized, /api/vectordb, /api/qdp and /api/backtest.
 *
 * Run against a running Alpha OS server with a seeded owner and MOCK dataset:
 *   BASE_URL=http://127.0.0.1:3000 E2E_USERNAME=owner E2E_PASSWORD='...' \
 *     bun scripts/e2e_engine_smoke.mjs
 *
 * This test signs in for real, reuses the session cookie, and asserts exact
 * HTTP status codes, JSON envelopes, response schemas, real engine
 * calculations and persisted backtest/vector records. A failed assertion
 * exits non-zero. No request is accepted merely because it is below 500.
 *
 * E2E_PASSWORD is required (no hardcoded default). E2E_USERNAME defaults to
 * "owner". Optional modes:
 *   SMOKE_SKIP_BACKTEST=1  skip the persisted backtest run
 *   SMOKE_ENGINE_DOWN=1    expect an engine-transport failure to fail closed
 *   SMOKE_DB_FAILURE=1     expect a database error on the backtest write to fail closed
 */
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
const USERNAME = process.env.E2E_USERNAME || "owner";
const PASSWORD = process.env.E2E_PASSWORD || "";
const SYMBOL = (process.env.SMOKE_SYMBOL || "RELIANCE").toUpperCase();
const SKIP_BACKTEST = process.env.SMOKE_SKIP_BACKTEST === "1";

let passed = 0;
const failures = [];
const cookieJar = new Map();

function record(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function check(name, cond, detail = "") {
  record(name, !!cond, cond ? "" : detail);
}

function cookieHeader() {
  return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function absorbCookies(res) {
  let list = [];
  if (typeof res.headers.getSetCookie === "function") list = res.headers.getSetCookie();
  if (!list.length) {
    const single = res.headers.get("set-cookie");
    if (single) list = [single];
  }
  for (const c of list) {
    const pair = c.split(";")[0];
    const i = pair.indexOf("=");
    if (i > 0) cookieJar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
  return list;
}

async function request(method, route, body, { auth = true, rawCookie = null } = {}) {
  const headers = { ...(body !== undefined ? { "Content-Type": "application/json" } : {}) };
  if (rawCookie) headers.Cookie = rawCookie;
  else if (auth && cookieJar.size) headers.Cookie = cookieHeader();
  const res = await fetch(BASE + route, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(150_000),
  });
  absorbCookies(res);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep null */ }
  return { status: res.status, json, text };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

function expectOk(name, r, expectedStatus, validate) {
  if (r.status !== expectedStatus) {
    record(name, false, `expected HTTP ${expectedStatus}, got ${r.status} body=${r.text.slice(0, 240)}`);
    return false;
  }
  if (!isObj(r.json) || r.json.ok !== true || r.json.data === undefined || r.json.data === null) {
    record(name, false, `expected {ok:true,data:...}, got ${r.text.slice(0, 240)}`);
    return false;
  }
  let detail = "";
  try {
    const valid = validate ? validate(r.json.data) : true;
    if (valid !== true) {
      record(name, false, typeof valid === "string" ? valid : "schema/calculation check failed");
      return false;
    }
  } catch (e) {
    record(name, false, `validator threw: ${e.message}`);
    return false;
  }
  record(name, true);
  return true;
}

function expectFail(name, r, expectedStatus, expectedError) {
  const statusOk = r.status === expectedStatus;
  const shapeOk = isObj(r.json) && r.json.ok === false && typeof r.json.error === "string";
  const errorOk = !expectedError || (shapeOk && r.json.error === expectedError);
  record(name, statusOk && shapeOk && errorOk,
    `expected HTTP ${expectedStatus} error=${expectedError || "*"}, got ${r.status} body=${r.text.slice(0, 240)}`);
}

async function main() {
  if (!PASSWORD) {
    console.error("E2E_PASSWORD environment variable is required; set it to the owner test password.");
    process.exit(1);
  }
  console.log(`Authenticated engine smoke test — ${BASE}`);
  console.log(`User: ${USERNAME} | backtest symbol: ${SKIP_BACKTEST ? "(skipped)" : SYMBOL}\n`);

  // ── Unauthenticated access must be rejected ────────────────────────────────
  const anonVdb = await request("POST", "/api/vectordb", { command: "stats" }, { auth: false });
  expectFail("unauthenticated /api/vectordb rejected", anonVdb, 401, "UNAUTHENTICATED");
  const anonVectorized = await request("POST", "/api/vectorized", { command: "risk", bars: [] }, { auth: false });
  expectFail("unauthenticated /api/vectorized rejected", anonVectorized, 401, "UNAUTHENTICATED");
  const anonBacktestGet = await request("GET", "/api/backtest", undefined, { auth: false });
  expectFail("unauthenticated GET /api/backtest rejected", anonBacktestGet, 401, "UNAUTHENTICATED");
  const anonBacktestPost = await request("POST", "/api/backtest", { symbol: SYMBOL, strategy: "SMA_CROSS" }, { auth: false });
  expectFail("unauthenticated POST /api/backtest rejected", anonBacktestPost, 401, "UNAUTHENTICATED");

  // ── Bad login is rejected, then real owner login ───────────────────────────
  const badLogin = await request("POST", "/api/auth/login",
    { identifier: USERNAME, password: "Definitely-Wrong-Password-0!", rememberMe: false }, { auth: false });
  expectFail("wrong password login rejected", badLogin, 401, "INVALID_CREDENTIALS");

  const cookieBefore = cookieJar.size;
  const login = await request("POST", "/api/auth/login",
    { identifier: USERNAME, password: PASSWORD, rememberMe: true }, { auth: false });
  expectOk("owner login returns authenticated session and cookie", login, 200,
    (d) => d.authenticated === true || "data.authenticated is not true");
  check("login set a session cookie", cookieJar.size > cookieBefore, `cookies=${cookieJar.size}`);

  // Optional mode: run against a server configured with a dead engine transport
  // (ENGINE_MODE=http ENGINE_PORT=unused). The API must fail closed, not fake data.
  if (process.env.SMOKE_ENGINE_DOWN === "1") {
    const down = await request("POST", "/api/vectorized", { command: "risk", bars: [{ c: 100 }, { c: 101 }, { c: 102 }] });
    expectFail("unavailable engine transport fails closed (no fake data)", down, 500, "INTERNAL_ERROR");
    console.log(`\nRESULT: ${passed} passed, ${failures.length} failed`);
    process.exit(failures.length === 0 ? 0 : 1);
  }

  // Optional mode: server pointed at a database where the BacktestRun table is
  // missing. The API must report a server error, never fabricate a result.
  if (process.env.SMOKE_DB_FAILURE === "1") {
    const dbFail = await request("POST", "/api/backtest", { symbol: SYMBOL, strategy: "SMA_CROSS", days: 400 });
    expectFail("database failure on backtest write fails closed (no fake result)", dbFail, 500, "INTERNAL_ERROR");
    console.log(`\nRESULT: ${passed} passed, ${failures.length} failed`);
    process.exit(failures.length === 0 ? 0 : 1);
  }

  // ── Authenticated session validation and tamper rejection ──────────────────
  const sessionCheck = await request("GET", "/api/auth/session");
  expectOk("authenticated GET /api/auth/session confirms the session", sessionCheck, 200,
    (d) => d.authenticated === true || d.valid === true || "session not reported as authenticated");
  const goodCookie = cookieHeader();
  const tamperedCookie = goodCookie.slice(0, -1) + (goodCookie.endsWith("a") ? "b" : "a");
  const tampered = await request("GET", "/api/backtest", undefined, { rawCookie: tamperedCookie });
  check("tampered session cookie is rejected with 401", tampered.status === 401 && tampered.json?.ok === false,
    `status=${tampered.status} body=${tampered.text.slice(0, 200)}`);

  // ── Authenticated backtest listing (auth proof + real persisted store) ─────
  const btList = await request("GET", "/api/backtest");
  expectOk("authenticated GET /api/backtest returns strategies and persisted runs", btList, 200,
    (d) => Array.isArray(d.strategies) && d.strategies.includes("SMA_CROSS") && Array.isArray(d.runs)
      || "missing strategies/runs arrays");

  // ── Vectorized research engine: risk metrics and signals ──────────────────
  // Deterministic bars (closes only); values are computed in JS as a cross-check.
  const steps = [0.01, -0.005, 0.007, -0.012, 0.004];
  const bars = [];
  let close = 100;
  for (let i = 0; i < 45; i++) {
    close = Number((close * (1 + steps[i % steps.length])).toFixed(4));
    bars.push({ ts: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`, o: close, h: close * 1.005, l: close * 0.995, c: close, v: 1000 + i });
  }
  const expectedTotalPct = Number(((bars[bars.length - 1].c / bars[0].c - 1) * 100).toFixed(2));

  const risk = await request("POST", "/api/vectorized", { command: "risk", bars });
  expectOk("vectorized.risk returns computed metrics", risk, 200, (d) => {
    if (d.n_bars !== bars.length) return `n_bars=${d.n_bars}, expected ${bars.length}`;
    if (!isNum(d.sharpe_ratio) || !isNum(d.sortino_ratio) || !isNum(d.calmar_ratio)) return "missing ratio metrics";
    if (!isNum(d.max_drawdown_pct) || d.max_drawdown_pct > 0) return `max_drawdown_pct=${d.max_drawdown_pct}`;
    if (Math.abs(d.total_return_pct - expectedTotalPct) > 0.02) return `total_return_pct=${d.total_return_pct}, expected ~${expectedTotalPct}`;
    if (d.label !== "SIMULATED") return `label=${d.label}`;
    return true;
  });

  const signals = await request("POST", "/api/vectorized", { command: "signals", bars, fast: 3, slow: 8 });
  expectOk("vectorized.signals returns aligned signal series", signals, 200, (d) => {
    if (d.n !== bars.length || !Array.isArray(d.signals) || d.signals.length !== bars.length) return "signal length mismatch";
    if (!d.signals.every((s) => Number.isInteger(s) && s >= -1 && s <= 1)) return "signals outside {-1,0,1}";
    if (d.fast !== 3 || d.slow !== 8 || d.label !== "SIMULATED") return "metadata mismatch";
    return true;
  });

  // Invalid data must fail with the exact engine error status, not 200/500.
  const riskEmpty = await request("POST", "/api/vectorized", { command: "risk", bars: [] });
  expectFail("vectorized.risk with empty bars returns 422 INSUFFICIENT_DATA", riskEmpty, 422, "INSUFFICIENT_DATA");
  const badVectorizedCmd = await request("POST", "/api/vectorized", { command: "drop_everything" });
  expectFail("unknown vectorized command rejected with 400 BAD_COMMAND", badVectorizedCmd, 400, "BAD_COMMAND");

  // ── Event-driven replay engine: dataset validation, fidelity and matching ──
  const dsOk = await request("POST", "/api/replay", {
    command: "validate_dataset",
    dataset: { dataset_id: "smoke-ds-1", source: "MOCK_TEST", fidelity: "LEVEL_2" },
  });
  expectOk("replay.validate_dataset accepts a valid descriptor", dsOk, 200, (d) => {
    if (d.valid !== true) return "valid should be true";
    if (d.fidelity !== "LEVEL_2") return `fidelity=${d.fidelity}`;
    if (!Array.isArray(d.checks) || d.checks.length < 4 || !d.checks.every((c) => c.passed === true)) return "checks not all passed";
    return true;
  });

  const dsL3 = await request("POST", "/api/replay", {
    command: "validate_dataset",
    dataset: { dataset_id: "smoke-ds-l3", source: "MOCK_TEST", fidelity: "LEVEL_3", has_order_ids: false },
  });
  expectOk("replay.validate_dataset rejects LEVEL_3 without order ids", dsL3, 200, (d) => {
    if (d.valid !== false) return "LEVEL_3 without order ids must be invalid";
    const c = (d.checks || []).find((x) => x.check === "level3_requires_order_ids");
    return c && c.passed === false ? true : "missing failing level3_requires_order_ids check";
  });

  const match = await request("POST", "/api/replay", {
    command: "match",
    symbol: "SMOKE", fidelity: "LEVEL_2", sequence: 1,
    timestamp: "2026-01-01T09:15:00+05:30",
    snapshot: { bids: [{ price: 100, quantity: 50 }], asks: [{ price: 100.5, quantity: 60 }] },
    order_id: "smoke-o1", side: "BUY", order_type: "MARKET", quantity: 30,
  });
  expectOk("replay.match fills a market order against the order book", match, 200, (d) => {
    if (!isObj(d.order)) return "missing order";
    if (d.order.status !== "FILLED") return `status=${d.order.status}`;
    if (d.order.filled_qty !== 30) return `filled_qty=${d.order.filled_qty}`;
    if (Math.abs(d.order.avg_fill_price - 100.5) > 1e-9) return `avg_fill_price=${d.order.avg_fill_price}`;
    if (!isObj(d.summary) || !isObj(d.book)) return "missing book/summary";
    return true;
  });

  const badReplayCmd = await request("POST", "/api/replay", { command: "delete_everything" });
  expectFail("unknown replay command rejected with 400 BAD_COMMAND", badReplayCmd, 400, "BAD_COMMAND");

  const malformedRes = await fetch(BASE + "/api/replay", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader() },
    body: "{not-valid-json",
    signal: AbortSignal.timeout(30_000),
  });
  let malformedJson = null;
  try { malformedJson = await malformedRes.json(); } catch { /* non-JSON body */ }
  check("malformed JSON payload is rejected with 400, not 2xx/5xx",
    malformedRes.status === 400 && malformedJson?.ok === false,
    `status=${malformedRes.status} body=${JSON.stringify(malformedJson).slice(0, 200)}`);

  // ── Local vector database: ingest → search → list → stats → delete ─────────
  const storePath = path.join(os.tmpdir(), `alpha-os-smoke-${Date.now()}-${process.pid}`);
  const docId = "smoke-doc-1";
  const docText = "A disciplined valuation framework prioritises free cash flow, balance sheet strength and margin of safety before buying any Indian equity.";
  let vdbIngested = false;
  try {
    const ingest = await request("POST", "/api/vectordb", {
      command: "ingest", store_path: storePath, doc_id: docId, text: docText,
      metadata: { filename: "smoke-research.md", department: "RESEARCH", category: "STRATEGY" },
    });
    vdbIngested = expectOk("vectordb.ingest stores chunks and embedding index", ingest, 200, (d) => {
      if (d.doc_id !== docId) return `doc_id=${d.doc_id}`;
      if (!(d.chunks_created >= 1) || !(d.total_chunks >= 1) || !(d.vocab_size >= 5)) return `unexpected counts ${JSON.stringify(d)}`;
      return true;
    });

    // A separate CLI process serves this search, so results prove disk persistence.
    const search = await request("POST", "/api/vectordb", {
      command: "search", store_path: storePath, query: "cash flow safety valuation", top_k: 3, mode: "hybrid",
    });
    expectOk("vectordb.search retrieves the persisted document with provenance", search, 200, (d) => {
      if (!Array.isArray(d) || d.length < 1) return "no search results";
      const top = d[0];
      if (top.doc_id !== docId) return `top doc_id=${top.doc_id}`;
      if (!isObj(top.metadata) || top.metadata.filename !== "smoke-research.md" || top.metadata.department !== "RESEARCH") return "metadata provenance missing";
      if (!isNum(top.score) || top.score <= 0) return `score=${top.score}`;
      if (typeof top.text !== "string" || !top.text.includes("cash flow")) return "chunk text missing source words";
      if (typeof top.chunk_id !== "string" || !top.chunk_id.startsWith(docId)) return "chunk_id missing";
      return true;
    });

    const list = await request("POST", "/api/vectordb", { command: "list", store_path: storePath });
    expectOk("vectordb.list returns the ingested document", list, 200, (d) =>
      Array.isArray(d) && d.length === 1 && d[0].doc_id === docId && d[0].chunks >= 1 || "document not listed");

    const stats = await request("POST", "/api/vectordb", { command: "stats", store_path: storePath });
    expectOk("vectordb.stats reports persisted counts", stats, 200, (d) =>
      d.total_docs === 1 && d.total_chunks >= 1 && isNum(d.vocab_size) || `unexpected stats ${JSON.stringify(d)}`);

    const del = await request("POST", "/api/vectordb", { command: "delete", store_path: storePath, doc_id: docId });
    expectOk("vectordb.delete removes the document", del, 200, (d) =>
      d.doc_id === docId && d.chunks_removed >= 1 && d.remaining === 0 || `unexpected delete result ${JSON.stringify(d)}`);

    const statsAfter = await request("POST", "/api/vectordb", { command: "stats", store_path: storePath });
    expectOk("vectordb.stats reports zero chunks after delete", statsAfter, 200, (d) =>
      d.total_docs === 0 && d.total_chunks === 0 || `unexpected stats ${JSON.stringify(d)}`);

    const badVdbCmd = await request("POST", "/api/vectordb", { command: "drop_everything" });
    expectFail("unknown vectordb command rejected with 400 BAD_COMMAND", badVdbCmd, 400, "BAD_COMMAND");
  } finally {
    if (!vdbIngested) console.log("  NOTE vectordb seed ingest failed; later vectordb checks are expected to fail");
    try { fs.rmSync(storePath, { recursive: true, force: true }); } catch { /* best effort cleanup */ }
  }

  // ── QuantDinger discovery pipeline: honest status, no fabricated execution ─
  const qdp = await request("POST", "/api/qdp", {
    command: "pipeline_status", strategy: { name: "Smoke Strategy", family: "TREND_FOLLOWING" },
  });
  expectOk("qdp.pipeline_status returns honest discovery status", qdp, 200, (d) => {
    if (d.strategy_name !== "Smoke Strategy") return `strategy_name=${d.strategy_name}`;
    if (d.label !== "HONEST_STATUS") return `label=${d.label}`;
    if (!isObj(d.validation) || !isObj(d.compilation)) return "missing validation/compilation";
    if (typeof d.backtest !== "string" || !d.backtest.startsWith("BLOCKED")) return `backtest=${d.backtest}`;
    if (d.overall_status !== "DISCOVERED_ONLY" && d.overall_status !== "READY_FOR_ADAPTATION") return `overall_status=${d.overall_status}`;
    return true;
  });
  const badQdpCmd = await request("POST", "/api/qdp", { command: "run_live" });
  expectFail("unknown qdp command rejected with 400 BAD_COMMAND", badQdpCmd, 400, "BAD_COMMAND");

  // ── QuantDinger API V2 adapter: auth, compatibility, validation, errors ─────
  const anonQda = await request("POST", "/api/qda", { command: "compat" }, { auth: false });
  expectFail("unauthenticated /api/qda rejected", anonQda, 401, "UNAUTHENTICATED");
  const qdaCompat = await request("POST", "/api/qda", { command: "compat" });
  expectOk("qda.compat returns API V2 compatibility matrix", qdaCompat, 200, (d) =>
    isObj(d) && isObj(d.supported) && isObj(d.not_supported) && Array.isArray(d.unsupported_features)
      && typeof d.supported.initialize === "string" && typeof d.supported.order_target_percent === "string"
      || "compatibility matrix shape mismatch");
  const goodSrc = "def initialize(context):\n    context.set_universe(['RELIANCE'])\n\ndef handle_data(context, data):\n    order_target_percent('RELIANCE', 0.5)\n";
  const qdaValid = await request("POST", "/api/qda", { command: "validate", source: goodSrc });
  expectOk("qda.validate accepts a valid API V2 strategy", qdaValid, 200, (d) =>
    d.valid === true && Array.isArray(d.errors) && d.errors.length === 0 || `validation=${JSON.stringify(d).slice(0, 200)}`);
  const qdaInvalid = await request("POST", "/api/qda", { command: "validate", source: "print('no lifecycle functions')" });
  expectOk("qda.validate reports missing lifecycle functions", qdaInvalid, 200, (d) =>
    d.valid === false && Array.isArray(d.errors) && d.errors.includes("MISSING_INITIALIZE") && d.errors.includes("MISSING_HANDLE_DATA")
      || `validation=${JSON.stringify(d).slice(0, 200)}`);
  const badQdaCmd = await request("POST", "/api/qda", { command: "run_live" });
  expectFail("unknown qda command rejected with 400 BAD_COMMAND", badQdaCmd, 400, "BAD_COMMAND");

  // ── Backtesting API: validation, real run, persisted record ────────────────
  const btBadStrategy = await request("POST", "/api/backtest", { symbol: SYMBOL, strategy: "NO_SUCH_STRATEGY" });
  expectFail("backtest rejects unknown strategy with 400 BAD_REQUEST", btBadStrategy, 400, "BAD_REQUEST");

  if (!SKIP_BACKTEST) {
    const btRun = await request("POST", "/api/backtest", { symbol: SYMBOL, strategy: "SMA_CROSS", days: 400 });
    const okRun = expectOk(`backtest runs ${SYMBOL} SMA_CROSS and persists result`, btRun, 200, (d) => {
      if (!isObj(d.run) || typeof d.run.id !== "string" || !d.run.id) return "missing persisted run id";
      if (!isObj(d.result) || !isObj(d.result.test)) return "missing test metrics";
      if (!isNum(d.result.test.net_return_pct)) return "net_return_pct missing";
      if (typeof d.result.dataSource !== "string" || !d.result.dataSource) return "dataSource label missing";
      if (!isNum(d.run.chargesTotal) || !isNum(d.run.slippageRs)) return "cost totals missing";
      if (!isObj(d.classification) || typeof d.classification.primary !== "string") return "verdict classification missing";
      return true;
    });
    if (okRun) {
      const runId = btRun.json.data.run.id;
      const after = await request("GET", "/api/backtest");
      expectOk("GET /api/backtest lists the newly persisted run", after, 200, (d) =>
        Array.isArray(d.runs) && d.runs.some((r) => r.id === runId) || "new run id not present in persisted list");
    }
  } else {
    console.log("  SKIP backtest execution (SMOKE_SKIP_BACKTEST=1)");
  }

  // ── Session revocation: logout must invalidate the existing cookie ────────
  const oldCookie = cookieHeader();
  const logout = await request("POST", "/api/auth/logout", {});
  expectOk("logout revokes the current session", logout, 200,
    (d) => d.ok === true && d.revoked === true || `unexpected logout payload ${JSON.stringify(d)}`);
  const afterLogout = await request("GET", "/api/backtest", undefined, { rawCookie: oldCookie });
  check("revoked session cookie is rejected with 401",
    afterLogout.status === 401 && afterLogout.json?.ok === false && ["SESSION_EXPIRED", "UNAUTHENTICATED"].includes(afterLogout.json?.error),
    `status=${afterLogout.status} body=${afterLogout.text.slice(0, 200)}`);

  console.log(`\nRESULT: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log("Failures:");
    for (const f of failures) console.log(`  - ${f}`);
  }
  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("SMOKE RUNNER ERROR:", e?.stack || e);
  process.exit(1);
});
