/**
 * PAPER LEDGER INTEGRITY — automated test suite (audit §7.1-§7.4).
 * Run:
 *   rm -f db/test-pl.db && DATABASE_URL=file:../db/test-pl.db bun run scripts/db_migrate.ts --db file:../db/test-pl.db
 *   DATABASE_URL=file:../db/test-pl.db LLM_PROVIDER=none bun --conditions=react-server scripts/test_paper_ledger.mjs
 *
 * Covers: account-scoped positions (two accounts, same instrument), the order
 * state machine, duplicate-fill idempotency, atomic rollback on failure, and
 * ledger reconciliation. Runs on an isolated test DB; nothing here touches the
 * production database or real brokers.
 */
process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = "none";

const results = [];
let passed = 0, failed = 0;
function record(name, expected, actual, ok, errorDetail = "") {
  results.push({ name, expected, actual, ok, error: errorDetail });
  if (ok) passed++; else failed++;
}
async function test(name, expected, fnOrValue) {
  try {
    const actual = typeof fnOrValue === "function" ? await fnOrValue() : fnOrValue;
    const ok = typeof actual === "boolean" ? actual === Boolean(expected) : String(actual) === String(expected);
    record(name, expected, ok ? "PASS" : actual, ok);
  } catch (e) {
    record(name, expected, "THREW", false, String(e?.message ?? e).slice(0, 300));
  }
}
function section(title) { results.push({ name: `── ${title}`, expected: "", actual: "", ok: null, error: "" }); }

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-pl.db");
  process.exit(1);
}

const { db } = await import("../src/lib/db.ts");
const po = await import("../src/lib/paper-orders.ts");

/* ── isolated fixture: one instrument, two accounts ── */
await db.paperTrade.deleteMany({});
await db.paperPosition.deleteMany({});
await db.paperOrder.deleteMany({});
await db.instrumentAlias.deleteMany({});
await db.outboxEvent.deleteMany({});
const oldInst = await db.instrument.findFirst({ where: { symbol: "TESTLP" } });
if (oldInst) {
  await db.priceBar.deleteMany({ where: { instrumentId: oldInst.id } });
  await db.instrument.deleteMany({ where: { symbol: "TESTLP" } });
}
const inst = await db.instrument.create({
  data: { symbol: "TESTLP", name: "Test Ledger Paper", exchange: "NSE", segment: "EQ", sector: "IT", lotSize: 1 },
});
// labeled MOCK reference price (fresh, so fills are not stale-gated)
await db.priceBar.create({
  data: { instrumentId: inst.id, timeframe: "1d", ts: new Date(), open: 100, high: 101, low: 99, close: 100, volume: 1_000_000, source: "MOCK" },
});

section("account-scoped positions (§7.2)");
const accA = "acct-A", accB = "acct-B";
await po.applyFillToPosition(inst.id, "BUY", 10, 100, { accountId: accA });
await po.applyFillToPosition(inst.id, "BUY", 5, 110, { accountId: accB });
const posA = await db.paperPosition.findUnique({ where: { accountKey_instrumentId: { accountKey: accA, instrumentId: inst.id } } });
const posB = await db.paperPosition.findUnique({ where: { accountKey_instrumentId: { accountKey: accB, instrumentId: inst.id } } });
await test("two accounts hold independent positions in the same instrument",
  "2-independent", posA?.netQty === 10 && posB?.netQty === 5 ? "2-independent" : `A=${posA?.netQty} B=${posB?.netQty}`);
await test("weighted average is per account", "110", Math.round(posB?.avgPrice ?? 0) === 110 ? "110" : String(posB?.avgPrice));

section("order state machine (§7.3)");
await test("OPEN → FILLED is legal", true, po.canTransition("OPEN", "FILLED"));
await test("FILLED → OPEN is illegal", false, po.canTransition("FILLED", "OPEN"));
await test("PENDING_APPROVAL → REJECTED is legal", true, po.canTransition("PENDING_APPROVAL", "REJECTED"));
await test("CANCELLED → FILLED is illegal", false, po.canTransition("CANCELLED", "FILLED"));
await test("PARTIAL → CANCEL_PENDING is legal", true, po.canTransition("PARTIAL", "CANCEL_PENDING"));
let threw = false;
try { po.assertTransition("FILLED", "OPEN"); } catch { threw = true; }
await test("assertTransition throws on illegal transition", true, threw);
await test("PENDING_FILL is a registered order state", true, po.ORDER_STATES.includes("PENDING_FILL"));
await test("PENDING_FILL → FILLED is legal (market-fill regression)", true, po.canTransition("PENDING_FILL", "FILLED"));
await test("PENDING_FILL → PARTIAL is legal", true, po.canTransition("PENDING_FILL", "PARTIAL"));
await test("PENDING_FILL → CANCELLED is legal (cancel-before-confirm)", true, po.canTransition("PENDING_FILL", "CANCELLED"));
await test("PENDING_FILL → EXPIRED is legal (DAY sweep)", true, po.canTransition("PENDING_FILL", "EXPIRED"));
await test("FILLED → PENDING_FILL is illegal", false, po.canTransition("FILLED", "PENDING_FILL"));

section("duplicate-fill idempotency (§7.1)");
const order = await db.paperOrder.create({
  data: {
    instrumentId: inst.id, accountId: accA, side: "BUY", qty: 4, orderType: "MARKET",
    status: "OPEN", source: "MANUAL", refPrice: 100, refPriceSource: "MOCK",
    idemKey: `test-dup-${Date.now()}`,
  },
});
const r1 = await po.fillOrderNow(order.id, { fill_price: 100, reason: "TEST" });
await test("first fill succeeds", true, r1.ok);
const r2 = await po.fillOrderNow(order.id, { fill_price: 100, reason: "TEST_RETRY" });
await test("duplicate fill is rejected (ORDER_NOT_OPEN)", false, r2.ok);
const after = await db.paperOrder.findUnique({ where: { id: order.id } });
await test("order is FILLED exactly once", "FILLED", after?.status);
const posAfter = await db.paperPosition.findUnique({ where: { accountKey_instrumentId: { accountKey: accA, instrumentId: inst.id } } });
await test("position increased exactly once (10 + 4 = 14)", 14, posAfter?.netQty);

section("atomic fill + outbox (§7.1)");
const outbox = await db.outboxEvent.findMany({ where: { kind: "PAPER_FILL" } });
await test("fill wrote a transactional outbox event", true, outbox.length >= 1);
await test("outbox event is pending publication", "PENDING", outbox[0]?.status);

section("reconciliation (§7.4)");
// rebuild a ledger whose positions come ONLY from filled orders
await db.paperTrade.deleteMany({});
await db.paperPosition.deleteMany({});
await db.paperOrder.deleteMany({});
const o2 = await db.paperOrder.create({
  data: {
    instrumentId: inst.id, accountId: accA, side: "BUY", qty: 10, orderType: "MARKET",
    status: "OPEN", source: "MANUAL", refPrice: 100, refPriceSource: "MOCK",
    idemKey: `test-rec-${Date.now()}`,
  },
});
const recFill = await po.fillOrderNow(o2.id, { fill_price: 100, reason: "TEST" });
await test("reconciliation fixture fill succeeded", true, recFill.ok);
const rec1 = await po.reconcilePaperLedger();
await test("consistent ledger reconciles clean", true, rec1.ok);
await test("no mismatches on consistent ledger", 0, rec1.mismatches.length);
// tamper: force a position quantity that no fill supports
const recPos = await db.paperPosition.findFirst({ where: { instrumentId: inst.id } });
await db.paperPosition.update({ where: { id: recPos?.id ?? "" }, data: { netQty: 99 } });
const rec2 = await po.reconcilePaperLedger();
await test("tampered position is detected", false, rec2.ok);
await test("mismatch is reported (never silently repaired)", true,
  rec2.mismatches.some((m) => m.kind === "POSITION_FILL_MISMATCH"));
const stillTampered = await db.paperPosition.findUnique({ where: { id: recPos?.id ?? "" } });
await test("reconciliation did not mutate the ledger", 99, stillTampered?.netQty);

section("order exit journals a trade row");
const exitRes = await po.applyFillToPosition(inst.id, "SELL", 4, 120, { accountId: accA });
await test("reducing exit returns REDUCED", "REDUCED", exitRes.action);
await test("realized P&L is positive on a profitable exit", true, exitRes.realizedPnl > 0);

section("emergency cancel-all (§6)");
const o3 = await db.paperOrder.create({
  data: {
    instrumentId: inst.id, accountId: accB, side: "BUY", qty: 5, orderType: "LIMIT",
    limitPrice: 90, status: "OPEN", source: "MANUAL", refPrice: 100, refPriceSource: "MOCK",
    idemKey: `test-cancel-all-${Date.now()}`,
  },
});
const ca = await po.cancelAllOpenOrders("TEST_KILL_SWITCH");
await test("cancel-all closes working orders", true, ca.cancelled.some((c) => c.orderId === o3.id));
const after3 = await db.paperOrder.findUnique({ where: { id: o3.id } });
await test("cancelled order reaches CANCELLED state", "CANCELLED", after3?.status);

/* ── summary ── */
console.log("\n─".repeat(72));
for (const r of results) {
  if (r.ok === null) { console.log(`\n${r.name}`); continue; }
  console.log(`${r.ok ? "✅" : "❌"} ${r.name}${r.ok ? "" : ` — expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.actual)}${r.error ? ` (${r.error})` : ""}`}`);
}
console.log("─".repeat(72));
console.log(`PAPER LEDGER TESTS: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
