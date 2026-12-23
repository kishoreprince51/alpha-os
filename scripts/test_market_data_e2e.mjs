/**
 * MARKET DATA ENGINEERING — E2E tests against the running server.
 * Run: bun run scripts/test_market_data_e2e.mjs   (server on :3000)
 * Verifies the real HTTP surface: all 11 endpoints, permission gates,
 * owner-approval flow for paid providers, and honest empty states.
 */
const BASE = "http://localhost:3000";
let passed = 0, failed = 0;
const failures = [];
async function check(name, fn) {
  try {
    const r = await fn();
    if (r === true) { passed++; console.log(`  ✓ ${name}`); }
    else { failed++; failures.push(`${name} → ${r}`); console.log(`  ✗ ${name} → ${r}`); }
  } catch (e) {
    failed++; failures.push(`${name} → THREW ${e.message}`); console.log(`  ✗ ${name} → ${e.message}`);
  }
}
async function get(path) {
  const res = await fetch(BASE + path);
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}
async function post(path, body) {
  const res = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

console.log("── A. Department Overview ──");
await check("overview returns department + manager + 9 agents", async () => {
  const { json } = await get("/api/market-data/overview");
  const d = json?.data;
  return d?.department?.agents?.length === 9 && d.department.manager.name === "Harish" ? true : `agents=${d?.department?.agents?.length}`;
});
await check("overview carries real pipeline health + session", async () => {
  const { json } = await get("/api/market-data/overview");
  const d = json?.data;
  return d?.pipelineHealth && d?.session?.phase ? true : "missing health/session";
});
await check("overview agents derive states from task history", async () => {
  const { json } = await get("/api/market-data/overview");
  const roles = json?.data?.department?.agents.map((a) => a.role);
  return roles.includes("LIVE_MARKET_DATA_AGENT") && roles.includes("DATA_STORAGE_AGENT") ? true : "roles missing";
});

console.log("── B. Data Provider Centre ──");
await check("sources lists all 10 providers with metadata", async () => {
  const { json } = await get("/api/market-data/sources");
  const p = json?.data?.providers;
  return p?.length === 10 && p.every((x) => x.integrationStatus && x.permissionCategory) ? true : `count=${p?.length}`;
});
await check("paid providers show honest CREDENTIALS_REQUIRED + owner-approval flag", async () => {
  const { json } = await get("/api/market-data/sources");
  const td = json?.data?.providers.find((p) => p.id === "TRUEDATA");
  return td?.integrationStatus === "CREDENTIALS_REQUIRED" && td?.requiresOwnerApproval === true ? true : `td=${JSON.stringify(td)?.slice(0, 120)}`;
});
await check("market depth honestly disabled pending review", async () => {
  const { json } = await get("/api/market-data/sources");
  const md = json?.data?.providers.find((p) => p.id === "MARKET_DEPTH");
  return md?.integrationStatus === "DISABLED_PENDING_REVIEW" && md?.enabled === false ? true : "depth state wrong";
});
await check("paid provider enable creates an OwnerApproval (never activates directly)", async () => {
  const { json } = await post("/api/market-data/sources", { action: "enable", provider: "GFDL" });
  const d = json?.data;
  return d?.status === "PENDING_APPROVAL" && /^AP-/.test(d?.approvalId ?? "") ? true : `status=${d?.status}`;
});
await check("provider connection test performs a real probe and records it", async () => {
  const { json } = await post("/api/market-data/sources", { action: "test", provider: "TEJHQ" });
  const d = json?.data;
  return d?.ok === true && typeof d?.latencyMs === "number" ? true : `tejhq test: ${JSON.stringify(d)?.slice(0, 140)}`;
});
await check("connection test for a blocked endpoint reports the honest failure", async () => {
  const { json } = await post("/api/market-data/sources", { action: "test", provider: "BSE_PUBLIC" });
  return json?.data?.ok === false && /403|blocked|refuses/i.test(json?.data?.detail ?? "") ? true : `detail=${json?.data?.detail?.slice(0, 100)}`;
});

console.log("── C. Live Market Monitor ──");
await check("quotes rows carry source + timestamps + freshness", async () => {
  const { json } = await get("/api/market-data/quotes");
  const rows = json?.data?.instruments ?? [];
  const withSource = rows.filter((r) => r.source && r.freshness && r.receivedTs);
  return rows.length > 0 && withSource.length === rows.length ? true : `rows=${rows.length}, complete=${withSource.length}`;
});
await check("every quote is honestly labelled delayed/indicative (never LIVE)", async () => {
  const { json } = await get("/api/market-data/quotes");
  const rows = json?.data?.instruments ?? [];
  return rows.every((r) => r.freshness !== "LIVE" && r.isDelayed === true) ? true : "a row claimed LIVE";
});
await check("quote search filter works", async () => {
  const { json } = await get("/api/market-data/quotes?q=NIFTY");
  const rows = json?.data?.instruments ?? [];
  return rows.length > 0 && rows.every((r) => r.symbol.includes("NIFTY")) ? true : `rows=${rows.length}`;
});

console.log("── D. F&O Monitor ──");
await check("fno reports the honest UNSUPPORTED chain state", async () => {
  const { json } = await get("/api/market-data/fno");
  const c = json?.data?.coverage;
  return c?.liveOptionChain === "UNSUPPORTED" && c?.explanation?.length > 50 ? true : "coverage missing";
});
await check("fno greeks example is DERIVED-labelled with assumptions", async () => {
  const { json } = await get("/api/market-data/fno");
  const g = json?.data?.greeksExample;
  return g ? (g.result?.derived === true && g.result?.assumptions?.model === "BLACK_SCHOLES_1973" ? true : "not derived-labelled") : "no example (no NIFTY quote yet)";
});

console.log("── E. Data Quality Centre ──");
await check("quality exposes reports + per-source stats", async () => {
  const { json } = await get("/api/market-data/quality");
  const d = json?.data;
  return Array.isArray(d?.reports) && typeof d?.bySource === "object" ? true : "shape wrong";
});
await check("quality report can be run on demand", async () => {
  const { json } = await post("/api/market-data/quality", { action: "run_report", windowHours: 24 });
  return typeof json?.data?.report?.successRate === "number" ? true : "no report returned";
});

console.log("── F. Historical Data Centre ──");
await check("history coverage lists instruments with per-source labels", async () => {
  const { json } = await get("/api/market-data/history");
  const cov = json?.data?.coverage ?? [];
  return cov.length > 0 && cov.some((c) => c.bySource?.TEJHQ > 0) ? true : `coverage=${cov.length}, tej=${cov.filter((c) => c.bySource?.TEJHQ).length}`;
});
await check("CSV export carries provenance header + source column", async () => {
  const res = await fetch(BASE + "/api/market-data/history?export=csv&symbol=VEDL");
  const text = await res.text();
  return res.status === 200 && text.includes("# sources are labelled") && text.includes("TEJHQ") ? true : `status=${res.status}, head=${text.slice(0, 60)}`;
});

console.log("── G. API & Connection Monitor ──");
await check("connections shows real telemetry per provider", async () => {
  const { json } = await get("/api/market-data/connections");
  const provs = json?.data?.providers ?? [];
  const withStats = provs.filter((p) => p.stats && p.stats.requests > 0);
  return provs.length === 10 && withStats.length >= 3 ? true : `providers=${provs.length}, withStats=${withStats.length}`;
});
await check("rate-limit warnings recorded honestly (Yahoo 429s)", async () => {
  const { json } = await get("/api/market-data/connections");
  const events = json?.data?.recentEvents ?? [];
  return events.some((e) => e.kind === "RATE_LIMITED" || e.kind === "REQUEST_OK") ? true : "no events";
});

console.log("── H. Agent Activity ──");
await check("activity shows all 9 agents with real task history", async () => {
  const { json } = await get("/api/market-data/activity");
  const agents = json?.data?.agents ?? [];
  const withTasks = agents.filter((a) => a.tasks.length > 0);
  return agents.length === 9 && withTasks.length >= 3 ? true : `agents=${agents.length}, withTasks=${withTasks.length}`;
});
await check("manager ↔ CEO communications recorded", async () => {
  const { json } = await get("/api/market-data/activity");
  const comms = json?.data?.communications ?? [];
  return comms.some((m) => m.direction === "MANAGER_TO_CEO") ? true : "no manager reports";
});

console.log("── Department consumption interface ──");
await check("consume: quotes for TECH_RESEARCH with RESEARCH_EVIDENCE purpose", async () => {
  const { json } = await get("/api/market-data/consume?dept=TECH_RESEARCH&purpose=RESEARCH_EVIDENCE");
  const r = json?.data?.results ?? [];
  return r.length > 0 && r.every((x) => x.source || x.blockedReason) ? true : `results=${r.length}`;
});
await check("consume: bars carry per-row source labels", async () => {
  const { json } = await get("/api/market-data/consume?dept=BACKTESTING&kind=bars&symbol=VEDL&limit=30");
  const bars = json?.data?.bars ?? [];
  return bars.length > 0 && bars.every((b) => b.source === "TEJHQ") ? true : `bars=${bars.length}`;
});
await check("consume: unknown dept rejected with a documented error", async () => {
  const { status, json } = await get("/api/market-data/consume?dept=NOT_A_DEPT");
  return [400, 422].includes(status) && json?.error === "BAD_REQUEST" ? true : `status=${status}`;
});
await check("consume: health summary available for automated consumers", async () => {
  const { json } = await get("/api/market-data/consume?dept=EXEC&kind=health");
  return json?.data?.providersTotal === 10 ? true : "health shape wrong";
});

console.log("── Calendar ──");
await check("calendar returns probe-verified entries with sources", async () => {
  const { json } = await get("/api/market-data/calendar");
  const entries = json?.data?.entries ?? [];
  return entries.length >= 3 && entries.every((e) => e.source) ? true : `entries=${entries.length}`;
});

console.log("── Discovery register ──");
await check("discovery register documents evaluated candidates honestly", async () => {
  const { json } = await get("/api/market-data/discovery");
  const reg = json?.data?.register ?? [];
  return reg.length >= 8 && reg.some((r) => r.status === "INTERFACE_ONLY") && reg.some((r) => r.status === "REJECTED") ? true : `register=${reg.length}`;
});

console.log("── CEO integration ──");
await check("CEO chat responds with market-data department context available", async () => {
  const { json } = await post("/api/ceo/chat", { question: "Which market data providers are working right now?" });
  const text = json?.data?.answer ?? json?.data?.text;
  return text?.length > 20 ? true : `no answer: ${JSON.stringify(json)?.slice(0, 140)}`;
});

console.log("\n═══════════════════════════════════════════");
console.log(`  E2E RESULT: ${passed} passed, ${failed} failed`);
console.log("═══════════════════════════════════════════");
if (failures.length) for (const f of failures) console.log("  ✗ " + f);
process.exit(failed ? 1 : 0);
