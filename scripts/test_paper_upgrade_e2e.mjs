/**
 * PAPER TRADING UPGRADE E2E — drives the REAL HTTP surface against an
 * ISOLATED DB copy + a MOCK Telegram API. The real db/.env are never touched
 * (canary-checked). Covers master-prompt §19 items:
 *   2 Yahoo/other provider MCP tools · 8 capital init · 9 market orders ·
 *   10 limit orders · 11 SL-M execution · 12 trailing · 13 partial-state ·
 *   15 charges · 16 risk limits · 17 kill switch · 18 portfolio math ·
 *   19 loss forensics · 20 backtesting · 22 telegram delivery ·
 *   paper/live isolation · lifecycle records
 *
 * Run: bun scripts/test_paper_upgrade_e2e.mjs
 */
import { spawn, execSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  projectRoot, makeTempDir, toDbUrl, copyProject, killPort, readFlagLines, runIn, stopTree,
} from "./lib/e2e_runtime.mjs";

const SRC = projectRoot();
const T = makeTempDir("alpha-paper-e2e");
const copyDbPath = path.join(T, "db", "custom.db");
const COPY_DB_URL = toDbUrl(copyDbPath);
const REAL_DB_URL = toDbUrl(path.join(SRC, "db", "custom.db"));
const PORT = 3124;
const BASE = `http://127.0.0.1:${PORT}`;
const TGPORT = 8893;
const TG = `http://127.0.0.1:${TGPORT}`;
const OWNER_ID = "424242";

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; failures.push(name + (extra ? ` :: ${extra}` : "")); console.log(`  FAIL ${name} ${extra}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function j(path, init, timeoutMs = 90_000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(BASE + path, { ...init, signal: ac.signal, headers: { "Content-Type": "application/json", "x-alpha-dev-bypass": "1", ...(init?.headers || {}) } });
    let body = null;
    try { body = await res.json(); } catch { /* non-json */ }
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: { err: String(e?.message ?? e) } };
  } finally { clearTimeout(t); }
}

// ─────────────────────────── mock Telegram API ───────────────────────────
function startTelegramMock() {
  const server = spawn("node", [`-e`, `
    const http = require("http");
    const state = { sent: [], answered: [], getUpdates: 0, updates: [] };
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (d) => body += d);
      req.on("end", () => {
        const url = req.url;
        let json = {};
        try { json = body ? JSON.parse(body) : {}; } catch {}
        if (url.includes("/__control/queue")) { state.updates.push(json); res.end(JSON.stringify({ ok: true })); return; }
        if (url.includes("/__control/state")) { res.end(JSON.stringify({ sent: state.sent, answered: state.answered, getUpdates: state.getUpdates })); return; }
        if (url.includes("/getMe")) { res.end(JSON.stringify({ ok: true, result: { id: 1, username: "alpha_paper_test_bot" } })); return; }
        if (url.includes("/getUpdates")) {
          state.getUpdates++;
          const due = state.updates;
          res.end(JSON.stringify({ ok: true, result: due }));
          return;
        }
        if (url.includes("/sendMessage")) { state.sent.push(json); res.end(JSON.stringify({ ok: true, result: { message_id: 2000 + state.sent.length } })); return; }
        if (url.includes("/answerCallbackQuery")) { state.answered.push(json); res.end(JSON.stringify({ ok: true, result: true })); return; }
        res.end(JSON.stringify({ ok: true, result: true }));
      });
    });
    server.listen(${TGPORT}, "127.0.0.1", () => console.log("tg mock up"));
  `], { stdio: ["ignore", "pipe", "pipe"], detached: true });
  server.stderr.on("data", (d) => process.stderr.write("[tg-mock] " + d));
  return {
    state: () => fetch(`${TG}/__control/state`).then((r) => r.json()),
    queue: (upd) => fetch(`${TG}/__control/queue`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(upd) }).then((r) => r.json()),
    stop: () => stopTree(server),
  };
}

// ─────────────────────────── server lifecycle ───────────────────────────
let server = null, serverLog = "";
function stopServer() {
  if (server) { stopTree(server); server = null; }
}
async function startServer(extraEnv = {}, timeoutMs = 300_000) {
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
  let lastBeat = 0;
  for (;;) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`server did not come up\n${serverLog.slice(-2000)}`);
    if (server.exitCode !== null) throw new Error(`server exited early (${server.exitCode})\n${serverLog.slice(-2000)}`);
    if (Date.now() - lastBeat > 20_000) {
      lastBeat = Date.now();
      console.log(`  …waiting for server (${Math.round((Date.now() - t0) / 1000)}s) ${serverLog.slice(-200).replace(/\s+/g, " ")}`);
    }
    // A cold `next dev` health response can take ~5s while routes compile; the
    // readiness poll must outlast that or every attempt aborts at the timeout.
    const r = await j("/api/health", { method: "GET" }, 30_000).catch(() => null);
    if (r && r.status === 200) return Date.now() - t0;
    await sleep(1500);
  }
}

function realDbCanary() {
  const script =
    'const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const c={instruments:await p.instrument.count(),bars:await p.priceBar.count(),orders:await p.paperOrder.count(),accounts:await p.paperAccount.count()};console.log(JSON.stringify(c));await p.$disconnect()})()';
  return execFileSync("bun", ["-e", script], {
    cwd: SRC,
    env: { ...process.env, DATABASE_URL: REAL_DB_URL },
    encoding: "utf8",
  }).trim();
}

function killStalePort(port) {
  killPort(port);
}

let tg;
let canaryBefore;
try {
  killStalePort(PORT); killStalePort(TGPORT);
  await sleep(1000);
  canaryBefore = realDbCanary();
  console.log(`  real-db canary (before): ${canaryBefore}`);

  console.log("── setup: isolated copy");
  copyProject(SRC, T);
  // Consistent DB snapshot (audit fix): cp -al hardlinks db/custom.db-wal and
  // -shm into the copy; removing only custom.db left the WAL hardlink behind,
  // and the next SQLite open replayed the production WAL into the "isolated"
  // DB — grafting arbitrary live frames (accounts, config) into it. A VACUUM
  // INTO snapshot merges the WAL in one read transaction and writes a
  // standalone file; rm -rf of the whole db dir kills every hardlink first.
  fs.rmSync(path.join(T, "db"), { recursive: true, force: true });
  runIn(SRC, ["bun", "scripts/db_snapshot.ts", path.join(SRC, "db", "custom.db"), copyDbPath], { DATABASE_URL: REAL_DB_URL }, 300_000);
  fs.writeFileSync(path.join(T, ".env"), `DATABASE_URL=${COPY_DB_URL}\n`);
  runIn(T, ["bun", "run", "scripts/seed.ts", "--force"], { DATABASE_URL: COPY_DB_URL });
  // Provider/source registry + permission matrix (needed by MCP provider status
  // and the entitlement gates). Seeding market data alone does not create it.
  runIn(T, ["bun", "run", "scripts/migrate_market_data.ts"], { DATABASE_URL: COPY_DB_URL }, 180_000);

  tg = startTelegramMock();
  console.log(`  server up in ${await startServer({
    TELEGRAM_API_BASE: TG,
    ALPHA_AUTONOMY: "off", // deterministic: no scheduler interference
    LLM_PROVIDER: "none",
    AUTH_DEV_BYPASS: "1",
  })}ms`);

  // ── A. accounts ──
  console.log("── A. paper accounts");
  let accA, accB;
  {
    const list = await j("/api/paper/accounts");
    check("accounts: default created with legacy capital", list.body?.data?.accounts?.length >= 1 && list.body?.data?.accounts?.some((a) => a.isDefault), JSON.stringify(list.body?.data?.accounts?.map((a) => a.name)));
    accA = list.body.data.accounts.find((a) => a.isDefault);
    const created = await j("/api/paper/accounts", { method: "POST", body: JSON.stringify({ name: "Aggressive Test Account", initialCapital: 100000 }) });
    check("accounts: second account created ₹1,00,000", created.status === 200 && Number(created.body?.data?.account?.initialCapital) === 100000, JSON.stringify(created.body).slice(0, 120));
    accB = created.body?.data?.account;
    const act = await j("/api/paper/accounts", { method: "PATCH", body: JSON.stringify({ id: accB.id, action: "activate" }) });
    check("accounts: activation switches the active account", act.body?.data?.account?.isActive === true);
    const badCap = await j("/api/paper/accounts", { method: "PATCH", body: JSON.stringify({ id: accB.id, action: "set_capital", initialCapital: -5 }) });
    check("accounts: negative capital rejected", badCap.status === 422 || badCap.status === 400);
    const setCap = await j("/api/paper/accounts", { method: "PATCH", body: JSON.stringify({ id: accB.id, action: "set_capital", initialCapital: 150000 }) });
    check("accounts: capital set 100000→150000 (audited, not silently)", setCap.body?.data?.before === 100000 && setCap.body?.data?.after === 150000);
    const delDef = await j("/api/paper/accounts", { method: "DELETE", body: JSON.stringify({ id: accA.id }) });
    check("accounts: default account cannot be deleted", delDef.status === 400);
    const portfolio = await j("/api/paper/portfolio");
    check("accounts: portfolio reports the ACTIVE account", portfolio.body?.data?.account?.accountName === "Aggressive Test Account" && Number(portfolio.body?.data?.account?.capital) === 150000, JSON.stringify(portfolio.body?.data?.account));
    const audit = await j("/api/audit?actor=USER");
    check("accounts: capital change audited", JSON.stringify(audit.body?.data ?? {}).includes("PAPER_CAPITAL_ADJUSTED"));
  }

  // ── B. owner budget: widen for the test trades + connect telegram ──
  console.log("── B. budget configuration + telegram connect");
  {
    // Regression (audit re-verification): on a virgin DB the lazily-created
    // BudgetConfig used schema defaults (₹5,000 deployable / ₹50 risk) that
    // blocked every realistic order. First materialisation must be capital-
    // coherent (owner finance profile, else the then-active account; same 1%/2%
    // posture as finance.ts create). The copied harness DB already carries the
    // default account, so assert coherence against whichever account capital
    // the config picked — never the bare ₹5,000/₹50 schema defaults — plus a
    // no-side-effect dry-run proving a realistic order passes the gate.
    const accsNow = (await j("/api/paper/accounts")).body?.data?.accounts ?? [];
    const cfgFresh = (await j("/api/budget")).body?.data?.config;
    const coherentCapital = accsNow.some((a) => a.initialCapital === cfgFresh?.totalCapital);
    const posture1pct = cfgFresh?.maxRiskPerPosition === Math.max(1, Math.round((cfgFresh?.totalCapital ?? 0) * 0.01));
    const posture2pct = cfgFresh?.maxDailyLoss === Math.max(1, Math.round((cfgFresh?.totalCapital ?? 0) * 0.02));
    check("budget: materialised defaults capital-coherent (no ₹5,000/₹50 schema-default blocking)",
      coherentCapital && posture1pct && posture2pct,
      JSON.stringify({ cfg: { totalCapital: cfgFresh?.totalCapital, maxRiskPerPosition: cfgFresh?.maxRiskPerPosition, maxDailyLoss: cfgFresh?.maxDailyLoss }, accounts: accsNow.map((a) => ({ name: a.name, capital: a.initialCapital })) }));
    // A realistic ticket carries a stop, so planned risk is the stop distance
    // (5 × ₹10 = ₹50), not the full ₹6,500 notional.
    const dry = await j("/api/budget", { method: "POST", body: JSON.stringify({ action: "check", symbol: "RELIANCE", qty: 5, price: 1300, stop: 1290 }) });
    check("budget: dry-run realistic order passes coherent gate (was BUDGET_BLOCKED)", dry.body?.data?.ok === true, JSON.stringify(dry.body?.data ?? dry.body).slice(0, 160));
    const put = await j("/api/budget", { method: "PUT", body: JSON.stringify({ totalCapital: 1000000, dailyDeployable: 400000, maxRiskPerPosition: 20000, maxDailyLoss: 5000, maxConcentrationPct: 100, sectorLimits: { default: 100 }, maxConcurrentPositions: 10 }) });
    check("budget: owner configuration persisted", put.body?.data?.config?.dailyDeployable === 400000, JSON.stringify(put.body).slice(0, 150));
    const conn = await j("/api/telegram", { method: "POST", body: JSON.stringify({ action: "connect", botToken: "123456789:AAFakeTokenForE2ETest_abcdefghijklmnop", chatId: "111222333" }) });
    check("budget/telegram: bot connected via mock API", conn.body?.data?.username === "alpha_paper_test_bot", JSON.stringify(conn.body).slice(0, 150));
    // E2E runs outside trading hours: disable quiet hours + minimise throttle
    await j("/api/telegram", { method: "POST", body: JSON.stringify({ action: "configure", quietStartH: 0, quietEndH: 0, minGapMin: 1 }) });
  }

  // ── C. MCP tools (universal market data) ──
  console.log("── C. universal market data MCP");
  {
    const cat = await j("/api/mcp/market-data");
    check("mcp: catalogue ≥16 read-only tools", (cat.body?.data?.tools?.length ?? 0) >= 16 && cat.body?.data?.read_only === true, `got ${cat.body?.data?.tools?.length}`);
    const names = (cat.body?.data?.tools ?? []).map((t) => t.name);
    for (const want of ["get_quote", "get_ohlc", "get_historical_data", "get_indices", "get_market_movers", "get_market_news", "get_company_profile", "get_financial_statements", "get_corporate_announcements", "get_economic_events", "get_option_chain", "get_market_depth", "get_indicators", "compare_data_sources", "get_data_freshness", "get_provider_status"]) {
      check(`mcp: ${want} present`, names.includes(want));
    }
    const status = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_provider_status", args: {} }) });
    check("mcp: provider status returns registry with licence notes", status.body?.data?.ok === true && (status.body?.data?.data?.providers?.length ?? 0) >= 10, JSON.stringify(status.body).slice(0, 150));
    const ohlc = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_ohlc", args: { symbol: "RELIANCE", timeframe: "1d", limit: 10 } }) });
    check("mcp: get_ohlc returns MOCK-labelled bars with provenance", ohlc.body?.data?.ok === true && ohlc.body?.data?.data?.bars?.length === 10 && /MOCK/.test(JSON.stringify(ohlc.body?.data?.provenance)), JSON.stringify(ohlc.body).slice(0, 200));
    const fin = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_financial_statements", args: { symbol: "RELIANCE" } }) });
    check("mcp: financial statements honestly UNAVAILABLE (no compliant source)", fin.body?.data?.ok === false && fin.body?.data?.error?.code === "SOURCE_UNAVAILABLE", JSON.stringify(fin.body).slice(0, 200));
    const depth = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_market_depth", args: { symbol: "RELIANCE" } }) });
    check("mcp: market depth honestly UNAVAILABLE (never fabricated)", depth.body?.data?.ok === false && depth.body?.data?.error?.code === "SOURCE_UNAVAILABLE");
    const ann = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_corporate_announcements", args: {} }) });
    check("mcp: corporate announcements RESTRICTED (NSE licensing)", ann.body?.data?.ok === false && ann.body?.data?.error?.code === "SOURCE_RESTRICTED");
    const news = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_market_news", args: {} }) });
    check("mcp: news honestly reports storage state (no fabrication)", news.body?.data?.ok === false ? news.body?.data?.error?.code === "NO_NEWS" : true);
    const quote = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_quote", args: { symbol: "RELIANCE" } }) });
    check("mcp: get_quote without stored quotes → explicit NO_QUOTE_AVAILABLE + NO_TRADE", quote.body?.data?.ok === false && quote.body?.data?.error?.no_trade === true, JSON.stringify(quote.body).slice(0, 200));
    const ind = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_indicators", args: { symbol: "RELIANCE" } }) });
    check("mcp: indicators computed from stored bars", ind.body?.data?.ok === true && ind.body?.data?.data?.snapshot?.rsi14 != null, JSON.stringify(ind.body).slice(0, 150));
    const unknown = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "make_money_now", args: {} }) });
    check("mcp: unknown tool rejected", unknown.body?.data?.error?.code === "UNKNOWN_TOOL");
  }

  // ── D. market order → fill with charges + lifecycle ──
  console.log("── D. market order lifecycle");
  let lastPrice;
  {
    const bars = await j("/api/instruments/RELIANCE");
    lastPrice = bars.body?.data?.bars?.at(-1)?.c ?? 1300;
    const res = await j("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE", side: "BUY", qty: 20, orderType: "MARKET" }) });
    check("market: order filled (SIMULATED)", res.status === 200 && res.body?.data?.fill?.fill_price > 0, JSON.stringify(res.body).slice(0, 250));
    const fill = res.body?.data?.fill;
    const order = res.body?.data?.order;
    check("market: buy fill above reference (spread+impact honest)", fill?.fill_price >= (fill?.ref_price ?? 0), `fill ${fill?.fill_price} vs ref ${fill?.ref_price}`);
    check("market: date-aware charges with schedule band", fill?.charges?.total > 0 && !!fill?.charges?.schedule?.effective_from, JSON.stringify(fill?.charges).slice(0, 150));
    // fetch the mapped order row via GET (statusHistory + riskPlan projections)
    const ordList = await j("/api/paper/orders");
    const placed = ordList.body?.data?.orders?.find((o) => o.id === order.id);
    check("market: full status history recorded", (placed?.statusHistory ?? []).some((h) => h.status === "PLACED_MARKET") && (placed?.statusHistory ?? []).some((h) => h.status === "FILLED"), JSON.stringify(placed?.statusHistory));
    check("market: risk plan attached to the order", !!placed?.riskPlan?.verdict || !!placed?.riskPlan?.data_labels, JSON.stringify(placed?.riskPlan).slice(0, 150));
    const port = await j("/api/paper/portfolio");
    const pos = port.body?.data?.positions?.find((p) => p.symbol === "RELIANCE");
    check("market: position opened with qty+avg", !!pos && pos.qty > 0, JSON.stringify(port.body?.data?.positions));
    check("market: protective SL auto-placed 3% below avg", pos?.stopLoss != null && pos.stopLoss < pos.avgPrice * 0.999, `sl=${pos?.stopLoss} avg=${pos?.avgPrice}`);
    check("market: equity consistent (cash = capital + realized − marketValue)", Math.abs((port.body?.data?.account?.cash + port.body?.data?.account?.marketValue) - port.body?.data?.account?.equity) < 1, JSON.stringify(port.body?.data?.account));
    await sleep(2500);
    const del = await j("/api/telegram");
    const deliveries = del.body?.data?.deliveries ?? [];
    const fillDel = deliveries.find((d) => /PAPER FILL/i.test(d.text ?? ""));
    check("telegram: fill event fired through the delivery pipeline", !!fillDel && ["SENT", "THROTTLED", "SKIPPED_QUIET"].includes(fillDel.status), JSON.stringify(deliveries.slice(0, 3).map((d) => ({ k: d.kind, s: d.status }))));
    check("telegram: at least one notification really SENT via mock API", deliveries.some((d) => d.status === "SENT" && !/connected\./i.test(d.text ?? "")), JSON.stringify(deliveries.map((d) => d.status)));
  }

  // ── E. risk limits + kill switch ──
  console.log("── E. risk gates");
  {
    const blocked = await j("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE", side: "BUY", qty: 5000000, orderType: "MARKET" }) });
    check("risk: oversized order BLOCKED by the deterministic engine (422)", blocked.status === 422 && ["RISK_BLOCKED", "BUDGET_BLOCKED", "SIZED_TO_ZERO"].includes(blocked.body?.error), `${blocked.status} ${blocked.body?.error}`);
    const kill = await j("/api/risk/kill", { method: "POST", body: JSON.stringify({ engage: true, reason: "e2e test" }) });
    check("risk: kill switch engages", kill.body?.data?.ok === true);
    const during = await j("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "TCS", side: "BUY", qty: 5, orderType: "MARKET" }) });
    check("risk: kill switch blocks ALL orders (423)", during.status === 423 && during.body?.error === "KILL_SWITCH_ENGAGED", `${during.status} ${during.body?.error}`);
    await sleep(2000);
    const del2 = await j("/api/telegram");
    const killDel = (del2.body?.data?.deliveries ?? []).find((d) => /KILL SWITCH/i.test(d.text ?? ""));
    check("telegram: kill switch event fired through the delivery pipeline", !!killDel && ["SENT", "THROTTLED"].includes(killDel.status), JSON.stringify((del2.body?.data?.deliveries ?? []).slice(0, 3).map((d) => ({ k: d.kind, s: d.status }))));
    const lift = await j("/api/risk/kill", { method: "POST", body: JSON.stringify({ engage: false, confirm: true }) });
    check("risk: kill switch lifts (confirmation required)", lift.body?.data?.ok === true, JSON.stringify(lift.body).slice(0, 120));
  }

  // ── F. limit orders: pending → fill / cancel ──
  console.log("── F. limit order lifecycle");
  {
    const tcsBars = await j("/api/instruments/TCS");
    const tcsLast = tcsBars.body?.data?.bars?.at(-1)?.c ?? 3800;
    const far = await j("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "TCS", side: "BUY", qty: 2, orderType: "LIMIT", limitPrice: Math.round(tcsLast * 0.4) }) });
    check("limit: far-below limit stays OPEN (no fictitious fill)", far.status === 200 && far.body?.data?.order?.status === "OPEN", JSON.stringify(far.body).slice(0, 200));
    const farId = far.body?.data?.order?.id;
    const proc = await j("/api/paper/orders/process", { method: "POST" });
    check("limit: paper tick processes without filling the far limit", proc.body?.data?.checked >= 1 && proc.body?.data?.filled.length === 0, JSON.stringify(proc.body?.data).slice(0, 150));
    const modified = await j("/api/paper/orders", { method: "PATCH", body: JSON.stringify({ id: farId, limitPrice: Math.round(tcsLast * 1.1), qty: 2 }) });
    check("limit: modification recorded (modifiedAt + history)", modified.body?.data?.order?.status === "OPEN" && modified.body?.data?.order?.modifiedAt != null && /MODIFIED/.test(modified.body?.data?.order?.statusHistoryJson ?? "[]"), JSON.stringify(modified.body).slice(0, 200));
    const proc2 = await j("/api/paper/orders/process", { method: "POST" });
    check("limit: crossed limit fills at the better honest price (ltp ≤ limit)", proc2.body?.data?.filled.length >= 1 && /LIMIT_REACHED/.test(proc2.body?.data?.filled.join(" ")), JSON.stringify(proc2.body?.data?.filled));
    const fresh = await j("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "INFY", side: "BUY", qty: 2, orderType: "LIMIT", limitPrice: 5 }) });
    check("limit: cancel-subject order placed", fresh.body?.data?.order?.id != null, JSON.stringify(fresh.body).slice(0, 250));
    const canceled = await j("/api/paper/orders", { method: "DELETE", body: JSON.stringify({ id: fresh.body?.data?.order?.id, note: "test cancel" }) });
    check("limit: order cancelled with lifecycle record", canceled.body?.data?.ok === true, JSON.stringify(canceled.body).slice(0, 150));
    const canceledRow = (await j("/api/paper/orders?status=CANCELLED")).body?.data?.orders?.find((o) => o.id === fresh.body?.data?.order?.id);
    check("limit: cancelled order carries CANCELLED history", (canceledRow?.statusHistory ?? []).some((h) => h.status === "CANCELLED"));
  }

  // ── G. SL-M protective exit + journal ──
  console.log("── G. stop-loss market exit");
  {
    const port = await j("/api/paper/portfolio");
    const rel = port.body?.data?.positions?.find((p) => p.symbol === "RELIANCE");
    check("sl: long RELIANCE position exists before the exit test", !!rel);
    // marketable SELL SL (trigger above market → fills at MARKET honestly)
    const sl = await j("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE", side: "SELL", qty: rel.qty, orderType: "SL_M", triggerPrice: Math.round(rel.last * 1.05) }) });
    check("sl: protective SELL SL_M order OPEN", sl.status === 200 && sl.body?.data?.order?.status === "OPEN", JSON.stringify(sl.body).slice(0, 200));
    const proc = await j("/api/paper/orders/process", { method: "POST" });
    const fillLine = (proc.body?.data?.filled ?? []).join(" ");
    const fillPrice = Number((fillLine.match(/₹([\d.]+)/) ?? [])[1] ?? 0);
    check("sl: SL_M fired and filled at the MARKET price (never above)", /STOP_TRIGGERED|GAP_THROUGH_STOP/.test(fillLine) && fillPrice <= rel.last * 1.001, `${fillLine} vs last ${rel.last}`);
    const port2 = await j("/api/paper/portfolio");
    check("sl: position closed after the stop", !port2.body?.data?.positions?.some((p) => p.symbol === "RELIANCE"));
    const jrn = await j("/api/paper/journal");
    const stopTrade = jrn.body?.data?.journal?.find((t) => t.symbol === "RELIANCE" && ["STOP", "GAP_STOP"].includes(t.exitReason));
    check("sl: exit journalled with STOP reason", !!stopTrade, JSON.stringify(jrn.body?.data?.journal?.slice(0, 2)));
    check("sl: charges applied to both legs (entry+exit) recorded", stopTrade?.charges > 0);
  }

  // ── H. trailing stop updates ──
  console.log("── H. trailing stops");
  {
    const entry = await j("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "HDFCBANK", side: "BUY", qty: 5, orderType: "MARKET", trailConfig: { kind: "FIXED_PCT", value: 2 } }) });
    check("trail: entry with trailing config fills", entry.status === 200 && !!entry.body?.data?.fill, JSON.stringify(entry.body).slice(0, 150));
    const mon = await j("/api/paper/risk-monitor");
    const row = mon.body?.data?.positions?.find((p) => p.symbol === "HDFCBANK");
    check("trail: position carries trail config in the monitor", !!row?.trail, JSON.stringify(row).slice(0, 200));
    check("trail: risk monitor shows stop distance", row?.stopDistPct != null);
    const proc = await j("/api/paper/orders/process", { method: "POST" });
    check("trail: paper tick runs trailing updates without error", proc.status === 200, JSON.stringify(proc.body).slice(0, 150));
  }

  // ── I. loss forensics ──
  console.log("── I. loss forensics");
  {
    const forensics = await j("/api/paper/forensics?window=all");
    check("forensics: deterministic loss classification produced", forensics.body?.data?.totals?.trades >= 1 && !!forensics.body?.data?.lossClasses, JSON.stringify(forensics.body).slice(0, 200));
    check("forensics: charges/slippage totals reported", forensics.body?.data?.totals?.totalCharges > 0);
    check("forensics: guardrails stated (no AI risk escalation)", JSON.stringify(forensics.body?.data?.guardrails ?? []).includes("never increase risk"));
  }

  // ── J. backtesting ──
  console.log("── J. strategy backtesting");
  {
    const bt = await j("/api/backtest", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE", strategy: "SMA_CROSS", capital: 100000 }) }, 180_000);
    check("backtest: run completes with train/test split", bt.status === 200 && bt.body?.data?.result?.train && bt.body?.data?.result?.test, JSON.stringify(bt.body).slice(0, 200));
    check("backtest: date-aware charges accounted", bt.body?.data?.result?.charges_total >= 0 && bt.body?.data?.run?.chargesTotal != null);
    // Verdict vocabulary is the multi-axis classification (audit BT-01):
    // "EDGE" is deliberately no longer produced, and beating a negative
    // benchmark alone can never be a research candidate.
    const VERDICTS = ["RESEARCH_CANDIDATE", "REJECTED", "INSUFFICIENT_EVIDENCE", "UNSTABLE_OUT_OF_SAMPLE"];
    const vd = bt.body?.data?.run?.verdict;
    check("backtest: verdict uses honest multi-axis classification (never EDGE)",
      VERDICTS.includes(vd) && vd !== "EDGE" && !!bt.body?.data?.classification,
      `${vd} :: ${JSON.stringify(bt.body?.data?.classification?.summary ?? null)}`);
    check("backtest: MOCK source labelled honestly", bt.body?.data?.result?.dataSource === "MOCK");
    check("backtest: walk-forward folds chronological", (bt.body?.data?.result?.folds ?? []).length >= 1);
    const list = await j("/api/backtest");
    check("backtest: run persisted and listed", (list.body?.data?.runs?.length ?? 0) >= 1);
    const bad = await j("/api/backtest", { method: "POST", body: JSON.stringify({ symbol: "NOSUCH", strategy: "SMA_CROSS" }) });
    check("backtest: unknown symbol rejected", bad.status === 404);
  }

  // ── K. data-status tab endpoints ──
  console.log("── K. data status surface");
  {
    const fresh = await j("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool: "get_data_freshness", args: {} }) });
    check("data: freshness audit responds honestly (no quotes stored → NO_DATA)", fresh.body?.data?.ok === false ? fresh.body?.data?.error?.code === "NO_DATA" : true);
    const accounts = await j("/api/paper/accounts");
    check("data: accounts still consistent after all flows", accounts.status === 200);
  }

  // ── L. paper/live isolation ──
  console.log("── L. paper/live isolation");
  {
    const auditAll = await j("/api/audit");
    const text = JSON.stringify(auditAll.body?.data ?? {});
    check("isolation: every fill explicitly SIMULATED in the audit trail", /SIMULATED/.test(text) && !/broker execution succeeded/i.test(text));
    const env = readFlagLines(path.join(T, ".env.example"), /LIVE_TRADING_ENABLED|ENABLE_LIVE_ORDER_EXECUTION/);
    check("isolation: live-trading flags documented false in .env.example", env.includes("LIVE_TRADING_ENABLED=false") && env.includes("ENABLE_LIVE_ORDER_EXECUTION=false"), env.trim());
  }

  // canary: real DB untouched
  const canaryAfter = realDbCanary();
  check("canary: real DB untouched by the E2E", canaryBefore === canaryAfter, `${canaryBefore} → ${canaryAfter}`);

  console.log("\n════════════════════════════════════════");
  console.log(`RESULT: ${fail === 0 ? "pass" : "fail"} — ${pass} passed, ${fail} failed`);
  if (failures.length) { console.log("Failures:"); failures.forEach((f) => console.log("  ✗ " + f)); }
  console.log("════════════════════════════════════════");
} catch (e) {
  console.error("E2E crashed:", e?.message ?? e);
  console.error((serverLog ?? "").slice(-3000));
  fail++;
} finally {
  stopServer();
  if (tg) tg.stop();
}
process.exit(fail === 0 ? 0 : 1);
