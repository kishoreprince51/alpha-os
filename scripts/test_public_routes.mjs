/**
 * Security regression tests for previously PUBLIC API routes.
 *
 * Verifies:
 *   1. Anonymous callers are refused (401) on every hardened route.
 *   2. Cross-origin mutations are refused (403).
 *   3. Authenticated owner requests with forged fields / invalid bodies are
 *      rejected (400) before any state change.
 *   4. Intentionally public routes (health, auth/session, login) still work.
 *
 * Run against a configured server: BASE_URL=http://127.0.0.1:3000 node scripts/test_public_routes.mjs
 * AUTH_SESSION_PASSWORD may be set to avoid the default login password.
 */
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const PASSWORD = process.env.AUTH_SESSION_PASSWORD || "AlphaOS@2026Admin!";
const IDENTIFIER = process.env.AUTH_SESSION_IDENTIFIER || "owner";

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; failures.push(name); console.log(`  ✗ ${name} ${extra}`); }
}

async function call(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json, res };
}

// Hardened routes (previously classified PUBLIC in the route matrix).
const PROTECTED = [
  ["GET", "/api/decision/history"],
  ["GET", "/api/decision/metrics"],
  ["GET", "/api/decision/models"],
  ["GET", "/api/decision/status"],
  ["GET", "/api/decision/health"],
  ["POST", "/api/decision/evaluate", {}],
  ["POST", "/api/decision/classify", {}],
  ["POST", "/api/decision/compare", {}],
  ["POST", "/api/decision/rank", {}],
  ["POST", "/api/decision/feedback", {}],
  ["POST", "/api/decision/validate", {}],
  ["GET", "/api/companions/status"],
  ["GET", "/api/companions/FYNN/history"],
  ["POST", "/api/companions/FYNN/chat", { text: "hello" }],
  ["GET", "/api/suggestions"],
  ["POST", "/api/suggestions", { title: "x" }],
  ["PATCH", "/api/suggestions/test-id", { status: "NEW" }],
  ["GET", "/api/pipeline/runs"],
  ["POST", "/api/pipeline/runs", { trigger: "MANUAL" }],
  ["GET", "/api/pipeline/evidence"],
  ["POST", "/api/pipeline/evidence", { claim: "x" }],
  ["GET", "/api/pipeline/registries"],
  ["GET", "/api/pia/status"],
  ["GET", "/api/pia/kpis"],
  ["POST", "/api/pia/coordinate"],
  ["GET", "/api/events"],
  ["GET", "/api/market/monitor"],
  ["POST", "/api/market/monitor", { symbol: "RELIANCE" }],
  ["GET", "/api/market/timeframes?symbol=RELIANCE"],
  ["GET", "/api/market-data/quotes"],
  ["POST", "/api/market-data/quotes", { action: "refresh" }],
  ["GET", "/api/market-data/quality"],
  ["POST", "/api/market-data/quality", { action: "run_report" }],
  ["GET", "/api/market-data/history"],
  ["POST", "/api/market-data/history", { action: "sync_eod" }],
  ["GET", "/api/market-data/calendar"],
  ["POST", "/api/market-data/calendar", { exchange: "NSE", date: "2026-12-25", name: "Test", sessionType: "CLOSED" }],
  ["GET", "/api/market-data/consume?dept=TECH_RESEARCH&symbol=RELIANCE"],
  ["GET", "/api/market-data/activity"],
  ["GET", "/api/market-data/overview"],
  ["GET", "/api/market-data/fno"],
  ["GET", "/api/governance/eligibility?strategyId=x"],
  ["POST", "/api/governance/eligibility", { type: "strategy", id: "x", status: "ELIGIBLE" }],
  ["POST", "/api/governance/policy-check", { agent: "TEST", action: "READ" }],
  ["GET", "/api/omniquant/research"],
  ["POST", "/api/omniquant/research", { symbols: ["RELIANCE"] }],
  ["GET", "/api"],
];

console.log("── 1. Anonymous access is refused on hardened routes");
for (const [method, path, body] of PROTECTED) {
  const r = await call(path, { method, body });
  check(`anon ${method} ${path} -> 401`, r.status === 401, `got ${r.status} ${JSON.stringify(r.json)?.slice(0, 120)}`);
}

console.log("── 2. Cross-origin mutations are refused");
{
  const r = await call("/api/decision/evaluate", {
    method: "POST",
    body: {},
    headers: { Origin: "https://evil.example" },
  });
  check("cross-origin POST /api/decision/evaluate -> 403", r.status === 403, `got ${r.status}`);
  const r2 = await call("/api/market-data/quotes", {
    method: "POST",
    body: { action: "refresh" },
    headers: { Origin: "https://evil.example" },
  });
  check("cross-origin POST /api/market-data/quotes -> 403", r2.status === 403, `got ${r2.status}`);
}

console.log("── 3. Public-by-design routes still work");
{
  const h = await call("/api/health");
  check("GET /api/health stays public (200)", h.status === 200, `got ${h.status}`);
  const s = await call("/api/auth/session");
  check("GET /api/auth/session stays public (200)", s.status === 200, `got ${s.status}`);
  const l = await call("/api/auth/login", { method: "POST", body: {} });
  check("POST /api/auth/login validates body (400/401/422)", [400, 401, 422].includes(l.status), `got ${l.status}`);
}

console.log("── 4. Owner login and strict request validation");
let cookie = "";
{
  const login = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: IDENTIFIER, password: PASSWORD, rememberMe: true }),
  });
  const setCookie = login.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  const j = await login.json().catch(() => null);
  check("owner login succeeds", login.status === 200 && (j?.authenticated === true || j?.data?.authenticated === true), `status=${login.status}`);
  if (!cookie) {
    console.log("  ⚐ no session cookie — skipping authenticated checks");
  } else {
    // Forged fields must be rejected by strict schemas.
    const forged1 = await call("/api/governance/eligibility", {
      method: "POST", cookie, body: { type: "strategy", id: "x", status: "ELIGIBLE", actor: "SYSTEM" },
    });
    check("forged actor on governance/eligibility rejected (400)", forged1.status === 400, `got ${forged1.status}`);

    const forged2 = await call("/api/governance/eligibility", {
      method: "POST", cookie, body: { type: "strategy", id: "x", status: "ELIGIBLE", ownerLiveAuthorized: true },
    });
    check("forged ownerLiveAuthorized rejected (400)", forged2.status === 400, `got ${forged2.status}`);

    const forged3 = await call("/api/suggestions/does-not-exist", {
      method: "PATCH", cookie, body: { status: "APPROVED", actor: "ROOT" },
    });
    check("forged actor on suggestion status rejected (400)", forged3.status === 400, `got ${forged3.status}`);

    const badStatus = await call("/api/suggestions/does-not-exist", {
      method: "PATCH", cookie, body: { status: "NOT_A_STATUS" },
    });
    check("invalid suggestion status rejected (400)", badStatus.status === 400, `got ${badStatus.status}`);

    const chatBad = await call("/api/companions/FYNN/chat", {
      method: "POST", cookie, body: { text: "hello", forged: true },
    });
    check("companions/chat unknown field rejected (400)", chatBad.status === 400, `got ${chatBad.status}`);

    const chatEmpty = await call("/api/companions/FYNN/chat", {
      method: "POST", cookie, body: { text: "" },
    });
    check("companions/chat empty text rejected (400)", chatEmpty.status === 400, `got ${chatEmpty.status}`);

    const chatUnknown = await call("/api/companions/NOPE/chat", {
      method: "POST", cookie, body: { text: "hello" },
    });
    check("companions/chat unknown companion rejected (404)", chatUnknown.status === 404, `got ${chatUnknown.status}`);

    const evalBad = await call("/api/decision/evaluate", {
      method: "POST", cookie, body: [] /* non-object payload */,
    });
    check("decision/evaluate non-object body rejected (400)", evalBad.status === 400, `got ${evalBad.status}`);

    const evalOk = await call("/api/decision/evaluate", {
      method: "POST", cookie, body: { decision_type: "generic", request_id: "sec-test" },
    });
    check("decision/evaluate valid owner request accepted (200)", evalOk.status === 200, `got ${evalOk.status} ${JSON.stringify(evalOk.json)?.slice(0, 160)}`);

    const factorBad = await call("/api/market-data/quality", {
      method: "POST", cookie, body: { action: "run_report", windowHours: 999999 },
    });
    check("quality report windowHours out of bounds rejected (400)", factorBad.status === 400, `got ${factorBad.status}`);

    const historyBad = await call("/api/market-data/history", {
      method: "POST", cookie, body: { action: "sync_eod", symbols: ["BAD SYMBOL!"] },
    });
    check("history sync_eod invalid symbol rejected (400)", historyBad.status === 400, `got ${historyBad.status}`);

    const calendarBad = await call("/api/market-data/calendar", {
      method: "POST", cookie, body: { exchange: "NSE", date: "not-a-date", name: "Test", sessionType: "CLOSED" },
    });
    check("calendar invalid date rejected (422)", calendarBad.status === 422, `got ${calendarBad.status}`);

    const omniBad = await call("/api/omniquant/research", {
      method: "POST", cookie, body: { symbols: ["RELIANCE"], forged: true },
    });
    check("omniquant unknown field rejected (400)", omniBad.status === 400, `got ${omniBad.status}`);

    const submitOk = await call("/api/omniquant/research", {
      method: "POST", cookie, body: { symbols: ["RELIANCE"] },
    });
    check("omniquant valid owner request accepted (200)", submitOk.status === 200 && submitOk.json?.ok === true, `got ${submitOk.status}`);

    const pipeBad = await call("/api/pipeline/evidence", {
      method: "POST", cookie, body: { claim: "" },
    });
    check("evidence empty claim rejected (400)", pipeBad.status === 400, `got ${pipeBad.status}`);

    const pipeBad2 = await call("/api/pipeline/evidence", {
      method: "POST", cookie, body: { claim: "x", state: "FORGED" },
    });
    check("evidence invalid state rejected (400)", pipeBad2.status === 400, `got ${pipeBad2.status}`);

    const readOk = await call("/api/decision/history", { cookie });
    check("authenticated read /api/decision/history accepted (200)", readOk.status === 200, `got ${readOk.status}`);

    const consumeOk = await call("/api/market-data/consume?dept=TECH_RESEARCH&symbol=RELIANCE", { cookie });
    check("authenticated read /api/market-data/consume accepted (200)", consumeOk.status === 200, `got ${consumeOk.status}`);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log("Failures:", failures.join(", "));
  process.exit(1);
}
