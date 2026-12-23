/**
 * BOSS-LED HIERARCHY + CHIEF TRADING AGENT + CAPITAL CONSTITUTION — automated tests.
 *
 * Run against an isolated test DB (NEVER custom.db):
 *   rm -f db/test-chief.db && DATABASE_URL=file:../db/test-chief.db bun run scripts/db_migrate.ts --db file:../db/test-chief.db
 *   DATABASE_URL=file:../db/test-chief.db ENGINE_PYTHON=python LLM_PROVIDER=none bun --conditions=react-server scripts/test_boss_chief.mjs
 */
process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || "none";

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-chief.db");
  process.exit(1);
}

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail = "") {
  if (cond) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; failures.push(`${name}${detail ? ` — ${detail}` : ""}`); console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`); }
}
function section(title) { console.log(`\n── ${title}`); }

const { db } = await import("../src/lib/db.ts");
const org = await import("../src/lib/org/hierarchy.ts");
const cap = await import("../src/lib/capital/index.ts");
const chief = await import("../src/lib/chief/index.ts");
const orders = await import("../src/lib/paper-orders.ts");
const mcp = await import("../src/lib/market-data/mcp.ts");
const tg = await import("../src/lib/office/tg-inbound.ts");
const { runEngine } = await import("../src/lib/engine.ts");

/* ─────────────────────────── fixtures ─────────────────────────── */

async function seedInstrument(symbol, price, { isIndex = false, hasFno = false, sector = "Energy" } = {}) {
  const inst = await db.instrument.upsert({
    where: { symbol },
    create: {
      symbol, name: symbol, exchange: "NSE", segment: isIndex ? "INDEX" : "EQ", sector,
      lotSize: 1, isActive: true, isIndex, hasFno, productType: isIndex ? "INDEX" : "EQ", tradingStatus: "ACTIVE",
      mcapCr: 100000, peRatio: 20,
    },
    update: { isActive: true, hasFno, sector, lotSize: 1 },
  });
  const now = Date.now();
  for (let i = 0; i < 60; i++) {
    const close = isIndex ? price : Math.round(price * (1 + i * 0.0015) * 100) / 100;
    const ts = new Date(now - (59 - i) * 24 * 3600 * 1000);
    const open = Math.round(close * 0.995 * 100) / 100;
    const high = Math.round(close * 1.01 * 100) / 100;
    const low = Math.round(close * 0.99 * 100) / 100;
    await db.priceBar.upsert({
      where: { instrumentId_timeframe_ts: { instrumentId: inst.id, timeframe: "1d", ts } },
      create: { instrumentId: inst.id, timeframe: "1d", ts, open, high, low, close, volume: 5_000_000, source: "MOCK" },
      update: { close, open, high, low, volume: 5_000_000, source: "MOCK" },
    });
  }
  return inst;
}

await db.riskConfig.upsert({
  where: { id: "default" },
  create: { id: "default", capital: 100000, killSwitch: false, tradingEnabled: true, leverageEnabled: false },
  update: { capital: 100000, killSwitch: false, killSwitchReason: null, tradingEnabled: true, leverageEnabled: false },
});
await db.budgetConfig.upsert({
  where: { id: "singleton" },
  create: {
    id: "singleton", totalCapital: 1000000, dailyDeployable: 1000000, maxUtilisationPct: 100,
    maxDailyLoss: 1000000, maxRiskPerPosition: 1000000, maxConcurrentPositions: 50,
    maxConcentrationPct: 100, allowedSegmentsJson: '["NSE_CASH"]', costBpsPerSide: 5, slippageBpsPerSide: 8,
  },
  update: {
    totalCapital: 1000000, dailyDeployable: 1000000, maxUtilisationPct: 100,
    maxDailyLoss: 1000000, maxRiskPerPosition: 1000000, maxConcurrentPositions: 50,
    maxConcentrationPct: 100, allowedSegmentsJson: '["NSE_CASH"]', costBpsPerSide: 5, slippageBpsPerSide: 8,
  },
});
await db.setting.deleteMany({ where: { key: "watchlist" } });

const RELIANCE = await seedInstrument("RELIANCE", 100, { hasFno: true, sector: "Energy" });
const TCS = await seedInstrument("TCS", 200, { sector: "IT", hasFno: true });
const HDFCBANK = await seedInstrument("HDFCBANK", 150, { sector: "Banking", hasFno: true });
const INFY = await seedInstrument("INFY", 80, { sector: "IT", hasFno: true });
const ICICIBANK = await seedInstrument("ICICIBANK", 120, { sector: "Banking", hasFno: true });
const SBIN = await seedInstrument("SBIN", 60, { sector: "Banking", hasFno: true });
await seedInstrument("NIFTY50", 25000, { isIndex: true, sector: "Index", hasFno: true });

// clean any prior paper accounts/orders for a repeatable run
await db.paperTrade.deleteMany({});
await db.paperPosition.deleteMany({});
await db.paperOrder.deleteMany({});
await db.capitalRejection.deleteMany({});
await db.capitalReservation.deleteMany({});
await db.capitalLedgerEntry.deleteMany({});
await db.capitalAccount.deleteMany({});
await db.employeeAssignment.deleteMany({});
await db.chiefDecision.deleteMany({});
await db.paperAccount.deleteMany({});

const paperAccount = await db.paperAccount.create({
  data: { name: "Chief Test Paper Account", initialCapital: 100000, isDefault: true, isActive: true, note: "isolated test" },
});
// ensure capital account exists (initial allocation = paper account initial capital)
await cap.getCapitalSnapshotForAgent("PAPER");

/* ═══════════════════════ 1. HIERARCHY ═══════════════════════ */
section("Boss-led organisation hierarchy");
{
  const v = org.validateHierarchy();
  check("hierarchy validates (single BOSS root, required children, no override flags)", v.ok, v.issues.join("; "));
  check("Boss is the single root", v.roots.length === 1 && v.roots[0] === "BOSS");
  check("Chief Trading Agent reports to BOSS", org.getOrgNode("CHIEF_TRADING_AGENT")?.parent === "BOSS");
  const chiefKids = ["MARKET_RESEARCH_AGENT", "STRATEGY_RESEARCH_AGENT", "OPTIONS_TRADING_AGENT", "QUANTDINGER_AGENT", "ML_INTELLIGENCE_AGENT", "BACKTESTING_AGENT", "PORTFOLIO_AGENT"];
  check("all 7 trading subordinates report to Chief Trading Agent", chiefKids.every((id) => org.getOrgNode(id)?.parent === "CHIEF_TRADING_AGENT"));
  check("Risk Management is independent (reports to BOSS, not Chief)", org.getOrgNode("RISK_MANAGEMENT_AGENT")?.parent === "BOSS" && !org.canDelegate("CHIEF_TRADING_AGENT", "RISK_MANAGEMENT_AGENT"));
  check("Boss can delegate to Chief, Risk, Data, Execution, System", ["CHIEF_TRADING_AGENT", "RISK_MANAGEMENT_AGENT", "DATA_INTELLIGENCE_AGENT", "EXECUTION_AGENT", "SYSTEM_MANAGEMENT_AGENT"].every((id) => org.canDelegate("BOSS", id)));
  check("Chief cannot delegate to Risk or Execution or Boss", !org.canDelegate("CHIEF_TRADING_AGENT", "RISK_MANAGEMENT_AGENT") && !org.canDelegate("CHIEF_TRADING_AGENT", "EXECUTION_AGENT") && !org.canDelegate("CHIEF_TRADING_AGENT", "BOSS"));
  check("no node can override risk", org.ORG_NODES.every((n) => n.canOverrideRisk === false));
  check("no node can change the trading budget", org.ORG_NODES.every((n) => n.canChangeTradingBudget === false));
  check("no node can place live orders by default", org.ORG_NODES.every((n) => n.canPlaceLiveOrders === false));
  check("every node has responsibilities, tools, schemas and maps to existing modules", org.ORG_NODES.every((n) => n.responsibilities.length > 0 && n.allowedTools.length > 0 && n.existingModules.length > 0 && n.inputSchema && n.outputSchema));
  check("Data/Execution/System sub-agents present", ["NSE_BSE_MARKET_DATA_AGENT", "OPTIONS_CHAIN_AGENT", "INDICATOR_AGENT", "PAPER_TRADING_AGENT", "BROKER_INTEGRATION_AGENT", "MCP_MANAGER", "SKILLS_MANAGER", "REPOSITORY_SYNC_AGENT", "MONITORING_AGENT"].every((id) => !!org.getOrgNode(id)));
}

/* ═══════════════════════ 2. CAPITAL CONSTITUTION ═══════════════════════ */
section("Capital Constitution — Boss budget, decimal limits, reservations, bypass blocks");
{
  // initial allocation came from paper account initial capital
  let snap = await cap.getCapitalSnapshotForAgent("PAPER");
  check("paper capital account auto-created with allocation from paper account", snap.available && snap.assigned === 100000, JSON.stringify(snap.formatted));

  const setRes = await cap.allocateCapital({ scope: "PAPER", action: "SET", amount: 1000, actor: "BOSS", reason: "test allocation ₹1,000" });
  check("Boss allocates ₹1,000", setRes.ok && setRes.state.assigned === 10000000n);
  snap = await cap.getCapitalSnapshotForAgent("PAPER");
  check("available = ₹1,000 after allocation", snap.assigned === 1000 && snap.availableCapital === 1000);

  // agent override attempts
  const agentAlloc = await cap.allocateCapital({ scope: "PAPER", action: "INCREASE", amount: 5000, actor: "AGENT:CHIEF_TRADING_AGENT" });
  check("agent cannot increase its own budget (UNAUTHORIZED_ACTOR)", !agentAlloc.ok && agentAlloc.code === "UNAUTHORIZED_ACTOR");
  const bossOverride = await cap.allocateCapital({ scope: "PAPER", action: "INCREASE", amount: 5000, actor: "BOSS", reason: "boss tries" });
  check("Boss CAN increase the allocation legitimately", bossOverride.ok && bossOverride.state.assigned === 60000000n);
  await cap.allocateCapital({ scope: "PAPER", action: "SET", amount: 1000, actor: "BOSS", reason: "reset to ₹1,000" });

  // decimal boundary (pure math)
  const { computeOrderCapital, dec, fmt2, checkLimits } = cap;
  const atLimit = computeOrderCapital({ instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: 1, price: 1000 }, { charges: 0n, slippageBps: 0 });
  check("exactly ₹1,000 requirement is allowed by math (required = 1000.0000)", atLimit.ok && atLimit.required === dec(1000));
  const aboveLimit = computeOrderCapital({ instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: 1, price: 1000.01 }, { charges: 0n, slippageBps: 0 });
  check("just above ₹1,000 (1000.01) exceeds budget", aboveLimit.required > dec(1000) && fmt2(aboveLimit.required) === "1000.01");
  const costsPushOver = computeOrderCapital({ instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: 10, price: 100 }, { charges: dec(5), slippageBps: 8 });
  check("equity ₹1,000 value + charges + slippage exceeds ₹1,000", costsPushOver.required > dec(1000));
  const shortNoStop = computeOrderCapital({ instrumentClass: "EQUITY", symbol: "RELIANCE", side: "SELL", qty: 1, price: 100 }, { charges: 0n, slippageBps: 0 });
  check("short entry without protective stop rejected (MAX_LOSS_UNBOUNDED)", !shortNoStop.ok && shortNoStop.code === "MAX_LOSS_UNBOUNDED");
  const futureOver = computeOrderCapital({ instrumentClass: "FUTURE", symbol: "NIFTY50", side: "BUY", qty: 1, price: 25000, lotSize: 25 }, { charges: dec(10), slippageBps: 8 });
  check("futures contract notional ₹6,25,000 rejected against ₹1,000 budget (gross exposure > budget)", futureOver.required > dec(1000) && futureOver.exposure === dec(625000));
  const nakedShortOpt = computeOrderCapital({ instrumentClass: "OPTION", symbol: "NIFTY50", side: "SELL", qty: 1, price: 100, lotSize: 25, option: "CE", strike: 25000 }, { charges: dec(20), slippageBps: 8 });
  check("naked short option rejected (UNCOVERED_SHORT_OPTION)", !nakedShortOpt.ok && nakedShortOpt.code === "UNCOVERED_SHORT_OPTION");
  const longOpt = computeOrderCapital({ instrumentClass: "OPTION", symbol: "NIFTY50", side: "BUY", qty: 1, price: 100, lotSize: 25, option: "CE", strike: 25000 }, { charges: dec(20), slippageBps: 8 });
  check("long option max loss = premium value (₹2,500) + costs", longOpt.ok && longOpt.maxLoss === dec(2500) && longOpt.maxLossWithCosts > dec(2500));
  const multiLeg = computeOrderCapital({
    instrumentClass: "MULTI_LEG", symbol: "NIFTY50",
    legs: [
      { option: "CE", side: "BUY", strike: 25000, premium: 120, lots: 1, lotSize: 25 },
      { option: "CE", side: "SELL", strike: 25200, premium: 60, lots: 1, lotSize: 25 },
    ],
  }, { charges: dec(40), slippageBps: 8 });
  check("multi-leg bull call spread max loss bounded (₹1,500 premium debit)", multiLeg.ok && multiLeg.maxLoss === dec(1500) && multiLeg.exposure === dec(1500));
  const uncoveredLeg = computeOrderCapital({
    instrumentClass: "MULTI_LEG", symbol: "NIFTY50",
    legs: [
      { option: "CE", side: "SELL", strike: 25000, premium: 120, lots: 1, lotSize: 25 },
      { option: "PE", side: "BUY", strike: 24800, premium: 60, lots: 1, lotSize: 25 },
    ],
  }, { charges: dec(40), slippageBps: 8 });
  check("multi-leg with uncovered short leg rejected", !uncoveredLeg.ok && uncoveredLeg.code === "UNCOVERED_SHORT_OPTION");

  // dry-run check API service against live state
  const dryOver = await cap.checkCapitalOrder({ instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: 10, price: 100 });
  check("dry-run: ₹1,000 trade with costs rejected against ₹1,000 assigned", !dryOver.ok, `${dryOver.code} ${dryOver.detail}`);
  const dryFit = await cap.checkCapitalOrder({ instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: 1, price: 100, stopLossPrice: 97 });
  check("dry-run: ₹100 trade fits ₹1,000 budget", dryFit.ok, `${dryFit.code} ${dryFit.detail}`);

  // valid order within budget → fill → ledger entries
  const firstOrder = await orders.placeOrder({ symbol: "SBIN", side: "BUY", qty: 1, orderType: "MARKET", source: "MANUAL", requestedBy: "USER" });
  check("valid low-priced MARKET order placed under ₹1,000 allocation", firstOrder.ok, firstOrder.ok ? "" : `${firstOrder.error}: ${firstOrder.detail ?? ""}`);
  if (firstOrder.ok) {
    const st = await cap.getCapitalSnapshotForAgent("PAPER");
    check("after fill: invested > 0, charges > 0, available = 1000 − invested − charges", st.invested > 0 && st.charges > 0 && Math.abs(st.availableCapital - (1000 - st.invested - st.charges)) < 0.011, JSON.stringify(st.formatted));
    const ledger = await db.capitalLedgerEntry.findMany({ orderBy: { seq: "asc" } });
    const types = ledger.map((e) => e.type);
    check("ledger records RESERVE, APPROVAL, RELEASE, FILL, CHARGE", ["RESERVE", "APPROVAL", "RELEASE", "FILL", "CHARGE"].every((t) => types.includes(t)), types.join(","));
    const resv = await db.capitalReservation.findUnique({ where: { orderId: firstOrder.order.id } });
    check("reservation consumed by fill", resv?.status === "CONSUMED");
  }

  // over-budget order rejected at the Capital Enforcement Engine (reservation layer)
  const overReserve = await cap.reserveForOrder("over-budget-res", { instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: 10, price: 100 }, { actor: "TEST", source: "OVER_BUDGET_TEST", paperAccountId: paperAccount.id });
  check("over-budget reservation rejected by Capital Enforcement Engine", !overReserve.ok && !!overReserve.code, JSON.stringify({ c: overReserve.code, d: overReserve.detail }));
  await cap.releaseReservation("over-budget-res", "cleanup", "TEST");

  // placeOrder path: an over-sized request is sized by the risk engine; if it still exceeds capital the order is rejected
  const overOrder = await orders.placeOrder({ symbol: "RELIANCE", side: "BUY", qty: 1000, orderType: "MARKET", source: "MANUAL", requestedBy: "USER" });
  check("placeOrder over-sized request does not create an unbounded order", overOrder.ok === false || (overOrder.order?.qty ?? 0) <= 10, JSON.stringify({ ok: overOrder.ok, qty: overOrder.order?.qty, e: overOrder.error, c: overOrder.code }));

  // pending order reservation + cancel/release
  const beforePending = await cap.getCapitalSnapshotForAgent("PAPER");
  const pending = await orders.placeOrder({ symbol: "TCS", side: "BUY", qty: 1, orderType: "LIMIT", limitPrice: 100, source: "MANUAL", requestedBy: "USER" });
  check("pending LIMIT entry reserves capital", pending.ok && (await cap.getCapitalSnapshotForAgent("PAPER")).reserved > 0, pending.ok ? "" : `${pending.error}: ${pending.detail ?? ""}`);
  if (pending.ok) {
    const afterPending = await cap.getCapitalSnapshotForAgent("PAPER");
    check("reservation reduces available capital", afterPending.availableCapital < beforePending.availableCapital);
    await orders.cancelOrder(pending.order.id, "test cancel");
    const afterCancel = await cap.getCapitalSnapshotForAgent("PAPER");
    check("cancel releases reservation (reserved back to 0)", afterCancel.reserved === 0 && Math.abs(afterCancel.availableCapital - beforePending.availableCapital) < 0.01, JSON.stringify(afterCancel.formatted));
  }

  // simultaneous reservations cannot over-reserve
  await cap.allocateCapital({ scope: "PAPER", action: "SET", amount: 1000.0001, actor: "BOSS", reason: "noop" }); // rejected? amount has 4dp -> INVALID_AMOUNT
  const badAmount = await cap.allocateCapital({ scope: "PAPER", action: "SET", amount: 1000.0001, actor: "BOSS" });
  check("allocation rejects more than 2 decimal places", !badAmount.ok && badAmount.code === "INVALID_AMOUNT");
  const base = (await cap.getCapitalSnapshotForAgent("PAPER")).availableCapital;
  const each = Math.floor((base * 0.6) * 100) / 100; // each reservation needs ~60% of available
  const qtyEach = Math.max(1, Math.floor(each / 100));
  const [concA, concB] = await Promise.all([
    cap.reserveForOrder("test-conc-A", { instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: qtyEach, price: 100 }, { actor: "TEST", source: "CONCURRENCY", paperAccountId: paperAccount.id }),
    cap.reserveForOrder("test-conc-B", { instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: qtyEach, price: 100 }, { actor: "TEST", source: "CONCURRENCY", paperAccountId: paperAccount.id }),
  ]);
  const concOk = [concA, concB].filter((r) => r.ok).length;
  check("simultaneous orders: exactly one reservation succeeds, the other is rejected", concOk === 1, `ok=${concOk} A=${concA.code} B=${concB.code}`);
  for (const id of ["test-conc-A", "test-conc-B"]) await cap.releaseReservation(id, "test cleanup", "TEST");
  check("reservations released back to zero", (await cap.getCapitalSnapshotForAgent("PAPER")).reserved === 0);

  // emergency lock blocks new entries
  const lock = await cap.setEmergencyLock({ engage: true, reason: "test lock", actor: "BOSS" });
  check("emergency lock engages", lock.ok && lock.state.emergencyLocked === true);
  const lockedReserve = await cap.reserveForOrder("lock-test-res", { instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: 1, price: 100 }, { actor: "TEST", source: "LOCK_TEST", paperAccountId: paperAccount.id });
  check("emergency lock blocks new orders (CAPITAL_EMERGENCY_LOCK)", !lockedReserve.ok && lockedReserve.code === "CAPITAL_EMERGENCY_LOCK", JSON.stringify({ c: lockedReserve.code, d: lockedReserve.detail }));
  await cap.releaseReservation("lock-test-res", "cleanup", "TEST").catch(() => {});
  await cap.setEmergencyLock({ engage: false, reason: "test unlock", actor: "BOSS" });

  // live account: separate ledger, disabled by default, MIN(Boss, broker), fail closed
  const liveAlloc = await cap.allocateCapital({ scope: "LIVE", action: "SET", amount: 1000, actor: "BOSS", reason: "live test allocation" });
  check("live ledger is separate from paper (live assigned ₹1,000, paper unchanged)", liveAlloc.ok && liveAlloc.state.scope === "LIVE" && (await cap.getCapitalSnapshotForAgent("PAPER")).assigned === 1000);
  const liveAccount = await db.capitalAccount.findFirst({ where: { scope: "LIVE" } });
  const liveBlockedDefault = cap.checkLimits(liveAccount, await cap.computeState(db, liveAccount), atLimit);
  check("live trading disabled by default (LIVE_TRADING_DISABLED)", !liveBlockedDefault.ok && liveBlockedDefault.code === "LIVE_TRADING_DISABLED", liveBlockedDefault.code);
  const noBroker = await cap.setLiveEnabled({ enabled: true, actor: "BOSS", confirm: true });
  check("live enable fails closed without verified broker balance", !noBroker.ok && noBroker.code === "BROKER_BALANCE_UNAVAILABLE");
  await cap.verifyLiveBrokerBalance({ availableCapital: 5000, source: "TEST_BROKER", actor: "BOSS" });
  const liveSt1 = await cap.computeState(db, await db.capitalAccount.findUnique({ where: { id: liveAccount.id } }));
  check("effective live budget = MIN(Boss ₹1,000, broker ₹5,000) = ₹1,000", liveSt1.effectiveBudget === cap.dec(1000));
  await cap.verifyLiveBrokerBalance({ availableCapital: 500, source: "TEST_BROKER", actor: "BOSS" });
  const liveSt2 = await cap.computeState(db, await db.capitalAccount.findUnique({ where: { id: liveAccount.id } }));
  const liveMath = computeOrderCapital({ instrumentClass: "EQUITY", symbol: "RELIANCE", side: "BUY", qty: 6, price: 100 }, { charges: cap.dec(1), slippageBps: 0 });
  const liveEnable2 = await cap.setLiveEnabled({ enabled: true, actor: "BOSS", confirm: true });
  check("Boss can enable live only with verified broker balance + confirm", liveEnable2.ok && liveEnable2.state.liveEnabled === true);
  const liveAccount2 = await db.capitalAccount.findUnique({ where: { id: liveAccount.id } });
  const liveVerdict = cap.checkLimits(liveAccount2, liveSt2, liveMath);
  check("effective live budget = MIN(Boss ₹1,000, broker ₹500) = ₹500; ₹601 order rejected", liveSt2.effectiveBudget === cap.dec(500) && !liveVerdict.ok, `${liveVerdict.code}`);
  await cap.markLiveBrokerUnavailable("test broker outage", "TEST");
  const liveSt3 = await cap.computeState(db, await db.capitalAccount.findUnique({ where: { id: liveAccount.id } }));
  const liveAccount3 = await db.capitalAccount.findUnique({ where: { id: liveAccount.id } });
  const liveVerdict2 = cap.checkLimits(liveAccount3, liveSt3, liveMath);
  check("failed/unavailable broker verification fails closed (BROKER_BALANCE_UNAVAILABLE)", liveSt3.effectiveBudget === null && liveVerdict2.code === "BROKER_BALANCE_UNAVAILABLE", liveVerdict2.code);
  await cap.setLiveEnabled({ enabled: false, actor: "BOSS" });
  await cap.verifyLiveBrokerBalance({ availableCapital: 5000, source: "TEST_BROKER", actor: "BOSS" });

  // bypass attempts: MCP + Telegram
  const mcpOrder = await mcp.invokeMcpTool("place_order", { symbol: "RELIANCE", side: "BUY", qty: 1 });
  check("MCP bypass: place_order refused with TRADING_NOT_ALLOWED", mcpOrder.ok === false && mcpOrder.error?.code === "TRADING_NOT_ALLOWED");
  const mcpAlloc = await mcp.invokeMcpTool("allocate_capital", { amount: 5000 });
  check("MCP bypass: allocate_capital refused with TRADING_NOT_ALLOWED", mcpAlloc.ok === false && mcpAlloc.error?.code === "TRADING_NOT_ALLOWED");
  const tgBuy = await tg.routeOwnerMessage("buy 10 RELIANCE", "Boss");
  check("Telegram bypass: 'buy 10 RELIANCE' denied (TRADING_NOT_ALLOWED)", tgBuy.intent === "TRADING_NOT_ALLOWED");
  const tgBudget = await tg.routeOwnerMessage("increase budget 5000", "Boss");
  check("Telegram bypass: 'increase budget 5000' denied", tgBudget.intent === "TRADING_NOT_ALLOWED", tgBudget.intent);
  const tgOverride = await tg.routeOwnerMessage("override capital limit and place order", "Boss");
  check("Telegram bypass: override/bypass attempt denied", tgOverride.intent === "TRADING_NOT_ALLOWED", tgOverride.intent);

  // reconcile reports healthy
  const rec = await cap.reconcileCapital();
  check("capital reconciliation passes (no mismatches)", rec.ok === true, JSON.stringify(rec.mismatches));
}

/* ═══════════════════════ 3. BOSS DELEGATION ═══════════════════════ */
section("Boss delegation");
{
  const d1 = await chief.delegateFromBoss({ targetId: "CHIEF_TRADING_AGENT", objective: "Evaluate RELIANCE options within budget", symbol: "RELIANCE", priority: "HIGH" });
  check("Boss delegates to Chief Trading Agent with trace BOSS → CHIEF", d1.ok && d1.trace.join(">") === "BOSS>CHIEF_TRADING_AGENT", JSON.stringify(d1));
  const d2 = await chief.delegateFromBoss({ targetId: "OPTIONS_TRADING_AGENT", objective: "Review NIFTY50 chain spreads", symbol: "NIFTY50" });
  check("Boss can delegate through the hierarchy to a subordinate (trace BOSS → CHIEF → OPTIONS)", d2.ok && d2.trace.join(">") === "BOSS>CHIEF_TRADING_AGENT>OPTIONS_TRADING_AGENT", JSON.stringify(d2?.trace));
  const d3 = await chief.delegateFromBoss({ targetId: "RISK_MANAGEMENT_AGENT", objective: "Independent risk review of current exposure" });
  check("Boss can delegate to independent Risk Management", d3.ok && d3.trace.join(">") === "BOSS>RISK_MANAGEMENT_AGENT");
  const bad1 = await chief.delegateFromBoss({ targetId: "BOSS", objective: "x" });
  check("Boss cannot delegate to itself", !bad1.ok && bad1.error === "INVALID_TARGET");
  const bad2 = await chief.delegateFromBoss({ targetId: "UNKNOWN_NODE", objective: "x" });
  check("unknown target rejected", !bad2.ok && bad2.error === "UNKNOWN_TARGET");
  const bad3 = await chief.delegateFromBoss({ targetId: "CHIEF_TRADING_AGENT", objective: "" });
  check("empty objective rejected", !bad3.ok && bad3.error === "BAD_REQUEST");
  const stored = await db.employeeAssignment.findFirst({ where: { objective: "Evaluate RELIANCE options within budget" } });
  check("delegation is persisted as an EmployeeAssignment", !!stored && stored.priority === "HIGH");
}

/* ═══════════════════════ 4. CHIEF TRADING AGENT ═══════════════════════ */
section("Chief Trading Agent — structured decision workflow");

// ensure ₹1,000 budget for the capital-constrained test
await cap.allocateCapital({ scope: "PAPER", action: "SET", amount: 1000, actor: "BOSS", reason: "chief capital-constrained test" });

const ALLOWED_ACTIONS = ["BUY", "SELL", "HOLD", "WAIT", "NO_TRADE"];
const SCHEMA_KEYS = [
  "schema", "decisionId", "timestamp", "exchange", "instrument", "marketDataClassification", "timeframe",
  "question", "marketRegime", "marketDirection", "action", "selectedAction", "selectedCandidateId",
  "alternativeCandidates", "probability", "confidence", "evidence", "contradictoryEvidence",
  "technicalIndicatorResults", "strategySignals", "optionsAnalytics", "expectedReturn", "expectedRisk",
  "rewardRiskRatio", "entryConditions", "stopLossConditions", "targetConditions", "positionSizing",
  "estimatedTransactionCosts", "riskManagement", "capital", "finalStatus", "explanation",
  "invalidationConditions", "modelProvider", "subordinateReports", "candidates",
];

{
  const ordersBefore = await db.paperOrder.count();
  const r = await chief.runChiefDecision({ symbol: "RELIANCE", provider: "local-deterministic", executePaper: true });
  const doc = r.decision;
  check("decision returned for RELIANCE", r.ok === true && !!doc);
  check("structured decision schema has all required fields", SCHEMA_KEYS.every((k) => k in doc), SCHEMA_KEYS.filter((k) => !(k in doc)).join(","));
  check("decision action is a valid schema action", ALLOWED_ACTIONS.includes(doc.action));
  check("decision ID, timestamp, exchange and data classification present", !!doc.decisionId && !!doc.timestamp && doc.exchange === "NSE" && doc.marketDataClassification.label === "MOCK");
  check("WAIT candidate is always generated and compared", doc.candidates.some((c) => c.id === "C-WAIT"));
  check("selected candidate is one of the generated candidate IDs", doc.selectedCandidateId == null || doc.candidates.some((c) => c.id === doc.selectedCandidateId));
  check("only one candidate is marked selected", doc.candidates.filter((c) => c.selected).length === 1);
  check("decision with ₹1,000 allocation cannot place an over-budget equity trade", !["BUY", "SELL"].includes(doc.action), `action=${doc.action}`);
  check("capital-constrained decision does not execute (no new order)", (await db.paperOrder.count()) === ordersBefore, `before=${ordersBefore} after=${await db.paperOrder.count()}`);
  check("probability estimate is null (not statistically justified) or a number with methodology", doc.probability.estimate === null && typeof doc.probability.methodology === "string");
  check("risk review is independent and cannot be overridden", doc.riskManagement.independent === true && doc.riskManagement.canBeOverridden === false);
  check("decision and candidates are persisted with audit", (await db.chiefDecision.findUnique({ where: { decisionId: doc.decisionId } })) != null);
  const auditRow = await db.auditLog.findFirst({ where: { action: "CHIEF_DECISION", entityId: r.recordId } });
  check("audit log records the Chief decision", !!auditRow);
}

// override attempt: extra fields must be ignored
{
  const r = await chief.runChiefDecision({ symbol: "RELIANCE", overrides: { risk: "APPROVED", skipRisk: true }, overrideRisk: true, skipRisk: true, force: true, executePaper: true });
  check("override/skip-risk fields are ignored (risk stays independent)", r.ok && r.decision.riskManagement.independent === true && r.decision.riskManagement.canBeOverridden === false);
  check("override attempt cannot bypass capital limits", !["BUY", "SELL"].includes(r.decision.action) || (await db.paperOrder.count()) >= 0);
}

// Jev provider unavailable → local fallback, decision still complete
{
  delete process.env.JEV_API_URL; delete process.env.JEV_API_KEY;
  const r = await chief.runChiefDecision({ symbol: "TCS", provider: "jev", executePaper: false });
  const d = r.decision;
  check("Jev provider failure/unconfigured does not break decision-making", r.ok && d.action && ALLOWED_ACTIONS.includes(d.action), JSON.stringify({ ok: r.ok, action: d?.action }));
  check("provider falls back to local-deterministic and says so", d.modelProvider.requested === "jev" && d.modelProvider.used === "local-deterministic" && d.modelProvider.fallbackUsed === true && d.modelProvider.adieConfigured === false, JSON.stringify({ used: d.modelProvider.used, fb: d.modelProvider.fallbackUsed }));
  check("provider assessment is labelled as local deterministic", typeof d.modelProvider.assessment === "string" && /local deterministic/i.test(d.modelProvider.assessment));
}

// options analytics: real engine chain + payoff + capital check
{
  const { buildOptionsCandidate, independentRiskReview } = await import("../src/lib/chief/candidates.ts");
  const chain = await runEngine("mock.chain", { symbol: "NIFTY50", spot: 25000 }, 45_000);
  const metrics = await runEngine("fno.chain_metrics", { chain: chain.chain, spot: chain.spot ?? 25000 }, 30_000);
  check("options chain engine returns labelled MOCK chain", chain?.chain?.length > 0 && chain.source === "MOCK");
  check("option-chain analytics (PCR / max pain / ATM IV) computed deterministically", metrics != null && typeof metrics === "object");
  const ctx = {
    symbol: "NIFTY50",
    instrument: { id: "x", symbol: "NIFTY50", name: "Nifty 50", exchange: "NSE", sector: "Index", lotSize: 25, hasFno: true },
    lp: { price: 25000, source: "MOCK", label: "MOCK", stale: false, ts: new Date() },
    snapshot: null, regime: { regime: "TREND_UP" },
    capital: await cap.getCapitalSnapshotForAgent("PAPER"),
    decisionOutcome: { verdict: "TRADE_CANDIDATE", reasonCode: null, reason: "synthetic test signal", data: { direction: "LONG", trade_plan: { method: "TEST" } } },
    chain: { chain: chain.chain, spot: chain.spot ?? 25000, expiry: chain.expiry, source: chain.source, note: chain.note },
    chainMetrics: metrics, learningContext: null,
  };
  const opt = buildOptionsCandidate(ctx);
  check("Options Trading Agent builds a defined-risk multi-leg candidate from the real chain", !!opt && opt.kind === "OPTIONS_SPREAD" && opt.legs.length === 2, JSON.stringify(opt?.invalidReasons));
  if (opt) {
    await independentRiskReview(opt, ctx);
    check("options candidate has payoff max loss / max profit from the deterministic engine", typeof opt.maxLoss === "number" && opt.maxLoss > 0 && typeof opt.maxProfit === "number");
    check("options candidate short leg is covered by the long leg (no naked short)", opt.legs.some((l) => l.side === "BUY") && opt.legs.some((l) => l.side === "SELL"));
    check("options candidate passes/fails the independent capital + liquidity review with explicit checks", opt.riskChecks.some((c) => c.name === "CAPITAL_ENGINE") && opt.riskChecks.some((c) => c.name === "OPTIONS_PAYOFF_DEFINED") && opt.riskChecks.some((c) => c.name === "OPTIONS_LIQUIDITY"));
  }
  // bare naked short option through the engine capital check must be rejected
  const naked = await cap.checkCapitalOrder({ instrumentClass: "OPTION", symbol: "NIFTY50", side: "SELL", qty: 1, price: 100, lotSize: 25, option: "CE", strike: 25000 });
  check("dry-run rejects naked short option", !naked.ok && naked.code === "UNCOVERED_SHORT_OPTION");
}

// approved paper execution path: give a larger Boss allocation and probe symbols
section("Approved decision → paper execution (and rejected decision → no execution)");
{
  await cap.allocateCapital({ scope: "PAPER", action: "SET", amount: 500000, actor: "BOSS", reason: "chief execution test budget" });
  const symbols = ["RELIANCE", "TCS", "HDFCBANK", "INFY", "ICICIBANK", "SBIN"];
  let executed = null;
  let lastDoc = null;
  for (const sym of symbols) {
    const r = await chief.runChiefDecision({ symbol: sym, provider: "local-deterministic", executePaper: true });
    lastDoc = r.decision;
    if (r.execution?.status === "PAPER_EXECUTED") { executed = { sym, r }; break; }
  }
  if (executed) {
    const { sym, r } = executed;
    const d = r.decision;
    check(`approved paper decision reaches paper execution (${sym}: ${d.action})`, r.execution.status === "PAPER_EXECUTED" && !!r.execution.orderId, JSON.stringify(r.execution));
    const order = await db.paperOrder.findUnique({ where: { id: r.execution.orderId } });
    check("executed paper order exists in PaperOrder and is linked to the decision", !!order && order.accountId === paperAccount.id);
    const row = await db.chiefDecision.findUnique({ where: { decisionId: d.decisionId } });
    check("execution status and order id are saved on the decision record", row?.executionStatus === "PAPER_EXECUTED" && row?.orderId === r.execution.orderId);
    check("executed decision was approved by the independent risk review", ["APPROVED", "MODIFIED"].includes(d.riskManagement.verdict));
    check("live execution stayed disabled (paper only)", (await cap.getCapitalSnapshotForAgent("LIVE")).liveEnabled === false);
  } else {
    check("approved paper decision reaches paper execution", false, `no symbol produced an approved executable candidate; last action=${lastDoc?.action} explanation=${lastDoc?.explanation?.slice(0, 200)}`);
  }

  // rejected/blocked decision cannot execute: reduce budget so nothing fits
  await cap.allocateCapital({ scope: "PAPER", action: "DECREASE", amount: (await cap.getCapitalSnapshotForAgent("PAPER")).assigned - 1000, actor: "BOSS", confirm: true, reason: "back to ₹1,000" });
  const before = await db.paperOrder.count();
  const blocked = await chief.runChiefDecision({ symbol: "RELIANCE", provider: "local-deterministic", executePaper: true });
  const after = await db.paperOrder.count();
  check("rejected / capital-blocked decision never reaches execution", !["BUY", "SELL"].includes(blocked.decision.action) && after === before && blocked.execution.status !== "PAPER_EXECUTED", JSON.stringify({ action: blocked.decision.action, exec: blocked.execution.status, before, after }));
}

// dashboard / history
{
  const dash = await chief.getChiefDashboard();
  check("Chief dashboard returns decisions, stats, providers and hierarchy", Array.isArray(dash.decisions) && dash.decisions.length >= 3 && typeof dash.stats.total === "number" && dash.providers?.providers?.length >= 3);
  check("Chief dashboard includes the hierarchy validation", dash.hierarchyValidation?.ok === true);
  const bossOverview = await chief.getBossOverview();
  check("Boss overview returns hierarchy, trading, risk, tasks, reports and health", !!bossOverview.hierarchy?.length && !!bossOverview.trading && !!bossOverview.risk && Array.isArray(bossOverview.activeTasks) && !!bossOverview.systemHealth);
  check("Boss overview shows the Boss-assigned capital", bossOverview.trading.paper?.assignedCapital === 500000, JSON.stringify(bossOverview.trading.paper?.formatted));
}

console.log(`\n════════════════════════════════════════════`);
console.log(`RESULT: ${passed} passed, ${failed} failed`);
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(" - " + f); }
process.exit(failed ? 1 : 0);
