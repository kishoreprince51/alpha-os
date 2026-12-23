/**
 * INVESTMENT OFFICE v4 — automated test suite (unit + integration).
 * Run (after pushing the schema to the test DB):
 *   rm -f db/test-v4.db && DATABASE_URL=file:../db/test-v4.db bun run scripts/db_migrate.ts --db file:../db/test-v4.db
 *   DATABASE_URL=file:../db/test-v4.db LLM_PROVIDER=none bun --conditions react-server scripts/test_office_v4.mjs
 *
 * Tests run over the real modules against an isolated test DB with the LLM
 * provider set to "none" (deterministic paths) — no external calls.
 */
process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = "none";

const results = [];
let passed = 0, failed = 0;
function record(name, expected, actual, ok, errorDetail = "") {
  results.push({ name, expected, actual, ok, error: errorDetail });
  if (ok) passed++; else failed++;
}
async function test(name, expected, fn) {
  try {
    const actual = await fn();
    const ok = typeof actual === "boolean" ? actual : String(actual) === String(expected);
    record(name, expected, ok ? "PASS" : actual, ok);
  } catch (e) {
    record(name, expected, "THREW", false, String(e?.message ?? e).slice(0, 300));
  }
}
function section(title) { results.push({ name: `── ${title}`, expected: "", actual: "", ok: null, error: "" }); }

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-v4.db");
  process.exit(1);
}

const { db } = await import("../src/lib/db.ts");
const {
  getFinanceProfile, updateFinanceProfile, confirmCapital, maybeCapitalCheckin,
  recordAllocation, syncAllocatedCapital, capitalHistory,
} = await import("../src/lib/finance.ts");
const {
  runMorningAssignments, assignmentBoard, syncAssignmentExecution,
  syncMarketWideExecutions, completeAssignment,
} = await import("../src/lib/office/assignments.ts");
const {
  generateDayEndReports, dayEndStatus, listReports, getReport,
} = await import("../src/lib/office/reports.ts");
const {
  chunkText, indexDocument, deleteDocument, retrieve, knowledgeStats,
  backfillKnowledge, citeLabel,
} = await import("../src/lib/office/knowledge.ts");

const istDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const DAY = istDay();

/* seed the minimal fixtures the assignment plan needs (watchlist instruments) */
async function seedFixtures() {
  for (const [symbol, mcap] of [["RELIANCE", 1900000], ["TCS", 1450000], ["HDFCBANK", 1250000]]) {
    await db.instrument.upsert({
      where: { symbol },
      create: { symbol, name: symbol, exchange: "NSE", segment: "EQ", isActive: true, lotSize: 1, mcapCr: mcap, sector: "TEST" },
      update: {},
    });
  }
  await db.setting.upsert({
    where: { key: "watchlist" },
    create: { key: "watchlist", value: JSON.stringify(["RELIANCE", "TCS", "HDFCBANK"]) },
    update: { value: JSON.stringify(["RELIANCE", "TCS", "HDFCBANK"]) },
  });
}

await seedFixtures();

/* ═══════════════ 1. Owner financial profile ═══════════════ */
section("1. Owner financial profile — never assumes a value");

await test("t1: fresh profile has totalCapital=null and is not confirmed", true, async () => {
  const p = await getFinanceProfile();
  return p.totalCapital === null && p.capitalConfirmed === false && p.allocatedCapital === 0;
});

await test("t2: setting totalCapital updates the profile, writes a change log and syncs the budget gate", true, async () => {
  const p = await updateFinanceProfile({ totalCapital: 100000, riskTolerance: "MODERATE" }, "WEB", { confirmCapital: true });
  const budget = await db.budgetConfig.findUnique({ where: { id: "singleton" } });
  const hist = await capitalHistory(10);
  return p.totalCapital === 100000
    && p.capitalConfirmed === true
    && p.availableCapital === 100000
    && budget?.totalCapital === 100000
    && hist.some((h) => h.field === "totalCapital" && Number(h.to) === 100000);
});

await test("t3: out-of-range capital is rejected and changes nothing", "BAD_VALUE", async () => {
  try { await updateFinanceProfile({ totalCapital: 5 }, "WEB"); return "ACCEPTED"; }
  catch (e) { return String(e.message).split(":")[0]; }
});

await test("t4: invalid riskTolerance is rejected", "BAD_VALUE", async () => {
  try { await updateFinanceProfile({ riskTolerance: "YOLO" }, "WEB"); return "ACCEPTED"; }
  catch (e) { return String(e.message).split(":")[0]; }
});

await test("t5: confirmCapital without an amount just re-stamps the confirmation", true, async () => {
  const p = await confirmCapital("TELEGRAM");
  return p.totalCapital === 100000 && p.confirmedVia === "TELEGRAM" && p.capitalConfirmed === true;
});

await test("t6: a same-day confirmation also counts as the daily check-in — no second question", true, async () => {
  const q = await maybeCapitalCheckin();
  return q === null;
});

await test("t7: with the figure unconfirmed the CEO asks — but never twice in one day", true, async () => {
  await db.ownerFinancialProfile.update({ where: { id: "singleton" }, data: { confirmedAt: null, lastAskedDayKey: null } });
  const q1 = await maybeCapitalCheckin();
  const q2 = await maybeCapitalCheckin();
  const asked = await db.ownerFinancialProfile.findUnique({ where: { id: "singleton" } });
  return q1 !== null && q2 === null && asked.lastAskedDayKey === DAY;
});

await test("t8: recordAllocation clamps at zero; syncAllocatedCapital mirrors the paper book", true, async () => {
  await recordAllocation(-5000); // below zero → clamped
  let p = await getFinanceProfile();
  if (p.allocatedCapital !== 0) return `expected clamp at 0, got ${p.allocatedCapital}`;
  const inst = await db.instrument.findUnique({ where: { symbol: "RELIANCE" } });
  await db.paperPosition.create({ data: { instrumentId: inst.id, netQty: 10, avgPrice: 2500 } });
  const total = await syncAllocatedCapital();
  p = await getFinanceProfile();
  await db.paperPosition.deleteMany({});
  await syncAllocatedCapital();
  return total === 25000 && p.allocatedCapital === 25000;
});

await test("t9: finance changes are indexed into the CEO memory as OWNER-private chunks", true, async () => {
  const rows = await db.knowledgeChunk.findMany({ where: { refType: "FINANCE" } });
  return rows.length > 0 && rows.every((r) => r.visibility === "OWNER");
});

/* ═══════════════ 2. Employee assignments ═══════════════ */
section("2. Employee assignments — real plans, real completions");

await test("t10: morning plan creates per-role assignments from the watchlist", true, async () => {
  const res = await runMorningAssignments(DAY);
  const rows = await db.employeeAssignment.findMany({ where: { dayKey: DAY } });
  const stock = rows.filter((r) => r.taskKind === "STOCK_ANALYSIS");
  const market = rows.filter((r) => r.symbol === "ALL");
  return res.created === rows.length
    && rows.length >= 10
    && stock.length === 6 // 3 analysts × 2 symbols
    && stock.every((r) => ["RELIANCE", "TCS", "HDFCBANK"].includes(r.symbol))
    && market.length >= 5
    && rows.every((r) => r.status === "PENDING");
});

await test("t11: re-running the morning plan is idempotent (no duplicates)", true, async () => {
  const before = await db.employeeAssignment.count({ where: { dayKey: DAY } });
  const res = await runMorningAssignments(DAY);
  const after = await db.employeeAssignment.count({ where: { dayKey: DAY } });
  return res.created === 0 && before === after;
});

await test("t12: committee-style execution completes ONLY the matching symbol assignment", true, async () => {
  const n = await syncAssignmentExecution({
    symbol: "RELIANCE",
    sessionRef: "sess-test-1",
    findings: [{ text: "Committee decision NO_TRADE (master score 0.05).", label: "DECISION" }],
    sources: ["COMMITTEE_SESSION", "LABELED_PRICE_BARS"],
    outputRef: "rec-test-1",
  });
  const rel = await db.employeeAssignment.findMany({ where: { dayKey: DAY, symbol: "RELIANCE" } });
  const others = await db.employeeAssignment.findMany({ where: { dayKey: DAY, status: "PENDING" } });
  return n === rel.length
    && rel.length > 0
    && rel.every((r) => r.status === "COMPLETED" && r.sessionRef === "sess-test-1")
    && JSON.parse(rel[0].findingsJson).length === 1
    && others.length > 0; // everything else stays honestly pending
});

await test("t13: assignmentBoard renders views with labels, findings and no fabricated quotes", true, async () => {
  const board = await assignmentBoard(DAY);
  const rel = board.find((a) => a.symbol === "RELIANCE" && a.status === "COMPLETED");
  return board.length >= 10
    && !!rel
    && rel.agentName.length > 0
    && rel.deptLabel.length > 0
    && rel.findings.length === 1
    && rel.quote === null; // no validated market quote exists in the test DB
});

await test("t14: market-wide sync completes INDEX_SCREENING from a real ScanRun — with the run's actual output", true, async () => {
  await db.scanRun.create({
    data: {
      universeSize: 40,
      resultsJson: JSON.stringify([
        { symbol: "TCS", score: 0.82, note: "20-day breakout with expanding volume" },
        { symbol: "INFY", score: 0.74, note: "Higher lows, sector tailwind" },
      ]),
    },
  });
  const n = await syncMarketWideExecutions(DAY);
  const rows = await db.employeeAssignment.findMany({ where: { dayKey: DAY, taskKind: { in: ["INDEX_SCREENING", "MOMENTUM", "MEAN_REVERSION"] } } });
  return n >= 3
    && rows.length === 3
    && rows.every((r) => r.status === "COMPLETED")
    && JSON.stringify(rows[0].findingsJson).includes("TCS");
});

await test("t15: VOLATILITY completes from a real KronosForecastRow; DATA_QUALITY from a real quality report; EXPOSURE_CHECK from a real snapshot; NEWS_MONITORING from real news", true, async () => {
  await db.kronosForecastRow.create({
    data: {
      symbol: "NIFTY50", backend: "STATISTICAL", modelVersion: "test", horizon: 5,
      forecastJson: JSON.stringify({ expected_move_pct: 1.2, band_width_pct: 2.4 }),
      inputStart: new Date(Date.now() - 86400000), inputEnd: new Date(),
    },
  });
  await db.marketDataQualityReport.create({
    data: { checked: 50, passed: 48, quarantined: 1, conflicts: 1, staleRecords: 0, missingUpdates: 0, successRate: 0.96 },
  });
  await db.portfolioSnapshot.create({
    data: { dayLabel: DAY, cash: 100000, marketValue: 25000, totalValue: 125000, dayPnl: 500, unrealizedPnl: 250, realizedToDate: 0, exposureJson: JSON.stringify({ by_sector: { IT: 25000 }, price_unavailable: 0 }) },
  });
  await db.newsItem.create({
    data: { headline: "IT sector earns steady upgrade cycle", source: "TEST", sourceType: "MOCK", publishedAt: new Date(), sentiment: 0.4, reliability: 0.9 },
  });
  const n = await syncMarketWideExecutions(DAY);
  const rows = await db.employeeAssignment.findMany({ where: { dayKey: DAY, symbol: "ALL" } });
  const byKind = Object.fromEntries(rows.map((r) => [r.taskKind, r.status]));
  return n >= 4
    && byKind.VOLATILITY === "COMPLETED"
    && byKind.DATA_QUALITY === "COMPLETED"
    && byKind.EXPOSURE_CHECK === "COMPLETED"
    && byKind.NEWS_MONITORING === "COMPLETED";
});

await test("t16: STOCK_ANALYSIS without a committee session stays PENDING (never fabricated)", true, async () => {
  const rows = await db.employeeAssignment.findMany({ where: { dayKey: DAY, taskKind: "STOCK_ANALYSIS" } });
  return rows.some((r) => r.status === "PENDING");
});

/* ═══════════════ 3. Day-end reporting chain ═══════════════ */
section("3. Day-end reporting — employees → departments → CEO");

await test("t17: generateDayEndReports builds the chain from real activity only", true, async () => {
  const res = await generateDayEndReports(DAY);
  const status = await dayEndStatus(DAY);
  const ceo = await db.reportRecord.findFirst({ where: { kind: "CEO_DAY_END", dayKey: DAY } });
  const emps = await db.reportRecord.count({ where: { kind: "EMPLOYEE", dayKey: DAY } });
  return res.employeeReports === emps
    && res.employeeReports > 0
    && res.departmentReports > 0
    && res.ceoReport === true
    && res.generatedVia === "DETERMINISTIC" // LLM disabled in tests
    && !!ceo
    && ceo.body.includes("Not submitted")
    && status.ceoReport !== null;
});

await test("t18: the CEO consolidated report names departments that did not submit", true, async () => {
  const ceo = await db.reportRecord.findFirst({ where: { kind: "CEO_DAY_END", dayKey: DAY } });
  const status = await dayEndStatus(DAY);
  const missing = status.missingDepartments.map((m) => m.label);
  return missing.length > 0 && missing.every((label) => ceo.body.includes(label));
});

await test("t19: re-generating the same day is an idempotent upsert (no duplicates)", true, async () => {
  const before = await db.reportRecord.count({ where: { dayKey: DAY } });
  await generateDayEndReports(DAY);
  const after = await db.reportRecord.count({ where: { dayKey: DAY } });
  return before === after;
});

await test("t20: employee report bodies contain the real findings and sources", true, async () => {
  const emp = await db.reportRecord.findFirst({ where: { kind: "EMPLOYEE", dayKey: DAY, agentRole: "MARKET_ANALYST" } });
  if (!emp) return false;
  return emp.body.includes("Committee decision NO_TRADE")
    && emp.body.includes("COMMITTEE_SESSION")
    && emp.body.includes("Assigned tasks:");
});

await test("t21: reports are indexed into the CEO knowledge base (OFFICE visibility)", true, async () => {
  const rows = await db.knowledgeChunk.findMany({ where: { refType: "REPORT" } });
  return rows.length > 0 && rows.every((r) => r.visibility === "OFFICE");
});

await test("t22: listReports/getReport round-trip", true, async () => {
  const list = await listReports({ day: DAY });
  if (!list.length) return false;
  const one = await getReport(list[0].id);
  return !!one && one.body === list[0].body && one.id === list[0].id;
});

/* ═══════════════ 4. CEO knowledge base (retrieval layer) ═══════════════ */
section("4. CEO knowledge base — chunking, BM25 retrieval, permissions");

await test("t23: chunkText keeps short text as one chunk and splits long text with overlap", true, () => {
  const short = chunkText("Short sentence.");
  const long = chunkText(Array.from({ length: 60 }, (_, i) => `Sentence number ${i} about the market and prices.`).join(" "));
  return short.length === 1 && long.length > 1;
});

await test("t24: indexDocument is idempotent on unchanged content (hash skip)", 0, async () => {
  await indexDocument({ refType: "NOTICEBOARD", refId: "kb-test-1", text: "RELIANCE breakout above the 1450 resistance level on strong volume." });
  return await indexDocument({ refType: "NOTICEBOARD", refId: "kb-test-1", text: "RELIANCE breakout above the 1450 resistance level on strong volume." });
});

await test("t25: changed content replaces the chunks (no duplicates)", true, async () => {
  await indexDocument({ refType: "NOTICEBOARD", refId: "kb-test-2", text: "Original content about TCS earnings." });
  await indexDocument({ refType: "NOTICEBOARD", refId: "kb-test-2", text: "Updated content about TCS earnings beat and guidance raise." });
  const rows = await db.knowledgeChunk.findMany({ where: { refType: "NOTICEBOARD", refId: "kb-test-2" } });
  const fts = await db.$queryRawUnsafe("SELECT COUNT(*) AS n FROM knowledge_fts WHERE ref_id = 'kb-test-2'");
  return rows.length === 1 && Number(fts[0].n) === 1;
});

await test("t26: BM25 retrieval finds the relevant chunk and ranks it first", true, async () => {
  await indexDocument({ refType: "NOTICEBOARD", refId: "kb-test-3", text: "The risk department flagged elevated drawdown in the paper portfolio." });
  const hits = await retrieve("RELIANCE breakout resistance", { limit: 5, visibility: "OWNER" });
  return hits.length > 0 && hits[0].refId === "kb-test-1" && hits[0].content.includes("RELIANCE breakout");
});

await test("t27: OWNER-private chunks are never returned to OFFICE visibility consumers", true, async () => {
  await indexDocument({ refType: "OFFICE_CHAT", refId: "kb-test-4", text: "The owner said capital is fifty thousand rupees exactly.", visibility: "OWNER" });
  const asOwner = await retrieve("capital fifty thousand", { limit: 10, visibility: "OWNER" });
  const asOffice = await retrieve("capital fifty thousand", { limit: 10, visibility: "OFFICE" });
  return asOwner.some((c) => c.refId === "kb-test-4")
    && asOffice.every((c) => c.refId !== "kb-test-4");
});

await test("t28: deleteDocument removes the chunk rows and the FTS rows", true, async () => {
  await indexDocument({ refType: "NOTICEBOARD", refId: "kb-test-5", text: "Temporary document to be deleted soon." });
  await deleteDocument("NOTICEBOARD", "kb-test-5");
  const rows = await db.knowledgeChunk.count({ where: { refType: "NOTICEBOARD", refId: "kb-test-5" } });
  const fts = await db.$queryRawUnsafe("SELECT COUNT(*) AS n FROM knowledge_fts WHERE ref_id = 'kb-test-5'");
  return rows === 0 && Number(fts[0].n) === 0;
});

await test("t29: backfillKnowledge indexes noticeboard posts and chat pairs; re-run is a no-op", true, async () => {
  await db.noticeboardPost.create({
    data: { kind: "RESEARCH", title: "Backfill probe", body: "A noticeboard post created before the knowledge base existed.", source: "CEO", dataLabel: "SIMULATED" },
  });
  await db.officeChat.create({ data: { role: "OWNER", text: "What is our position on HDFCBANK?", channel: "WEB" } });
  await db.officeChat.create({ data: { role: "CEO", text: "We hold no position on HDFCBANK; the committee has not convened on it.", channel: "WEB", contextJson: JSON.stringify({ question: "What is our position on HDFCBANK?" }) } });
  const first = await backfillKnowledge({ noticeboard: 50, chats: 20, meetings: 5, recommendations: 5, managerMessages: 10 });
  const second = await backfillKnowledge({ noticeboard: 50, chats: 20, meetings: 5, recommendations: 5, managerMessages: 10 });
  const chatChunks = await db.knowledgeChunk.count({ where: { refType: "OFFICE_CHAT" } });
  return (first.NOTICEBOARD ?? 0) > 0
    && (first.OFFICE_CHAT ?? 0) > 0
    && chatChunks > 0
    && Object.values(second).every((n) => n === 0);
});

await test("t30: knowledgeStats reports chunk/FTS sync", true, async () => {
  const s = await knowledgeStats();
  return s.chunks > 0 && s.ftsRows === s.chunks && s.inSync === true;
});

await test("t31: citeLabel renders a human-readable citation", true, () => {
  const label = citeLabel({ content: "", refType: "REPORT", refId: "x", chunkNo: 0, deptKey: "TECH_RESEARCH", visibility: "OFFICE", dayKey: "2026-11-12", score: 1, bm25Rank: 0 });
  return label.includes("Day-end report") && label.includes("2026-11-12");
});

/* ═══════════════ 5. Paper-book allocation truthfulness ═══════════════ */
section("5. Allocation truthfulness");

await test("t32: syncAllocatedCapital recomputes from positions after fills and closes", true, async () => {
  const inst = await db.instrument.findUnique({ where: { symbol: "TCS" } });
  await db.paperPosition.create({ data: { instrumentId: inst.id, netQty: 4, avgPrice: 3500 } });
  await syncAllocatedCapital();
  let p = await getFinanceProfile();
  const open = p.allocatedCapital;
  await db.paperPosition.deleteMany({});
  await syncAllocatedCapital();
  p = await getFinanceProfile();
  return open === 14000 && p.allocatedCapital === 0 && p.availableCapital === 100000;
});

/* ── summary ── */
console.log("");
for (const r of results) {
  if (r.ok === null) console.log(r.name);
  else console.log(`  ${r.ok ? "✓" : "✗"} ${r.name}${r.ok ? "" : `  → expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.actual)} ${r.error}`}`);
}
console.log("");
console.log(`Investment Office v4 unit/integration: ${passed}/${passed + failed} passed${failed ? `, ${failed} FAILED` : ""}`);
if (failed) process.exit(1);
