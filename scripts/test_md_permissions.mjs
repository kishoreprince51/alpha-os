/**
 * MARKET-DATA PERMISSION BYPASS TESTS (master-prompt §5).
 * Run:
 *   rm -f db/test-perm.db && DATABASE_URL=file:../db/test-perm.db bun run scripts/db_migrate.ts --db file:../db/test-perm.db
 *   DATABASE_URL=file:../db/test-perm.db LLM_PROVIDER=none bun --conditions=react-server scripts/test_md_permissions.mjs
 *
 * Every test attempts an UNAUTHORIZED access through a real interface and
 * asserts REJECTION — not that a UI button is hidden.
 */
process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = "none";

const results = [];
let passed = 0, failed = 0;
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    passed++;
  } catch (e) {
    results.push({ name, ok: false, error: String(e?.message ?? e).slice(0, 200) });
    failed++;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || "assertion failed"); }
function section(t) { results.push({ name: `── ${t}`, ok: null }); }

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-perm.db");
  process.exit(1);
}

const { db } = await import("../src/lib/db.ts");
const cfg = await import("../src/lib/market-data/config.ts");
const ent = await import("../src/lib/market-data/entitlements.ts");
const prices = await import("../src/lib/prices.ts");

/* fixture: one instrument + bars from three sources (one unknown) */
await db.priceBar.deleteMany({});
await db.marketQuote.deleteMany({});
await db.priceBar.deleteMany({ where: { instrument: { symbol: { in: ["PERMTEST", "PERMTEST2"] } } } });
await db.instrument.deleteMany({ where: { symbol: { in: ["PERMTEST", "PERMTEST2"] } } });
const inst = await db.instrument.create({
  data: { symbol: "PERMTEST", name: "Permission Probe", exchange: "NSE", segment: "EQ", sector: "IT", lotSize: 1 },
});
const day = (i) => new Date(Date.now() - (140 - i) * 86400_000);
// disjoint dates per source: MOCK days 0-59, YAHOO days 60-89, GHOST days 90-119
for (let i = 0; i < 60; i++) {
  await db.priceBar.create({ data: { instrumentId: inst.id, timeframe: "1d", ts: day(i),
    open: 100, high: 101, low: 99, close: 100 + i * 0.01, volume: 1e6, source: "MOCK" } });
}
for (let i = 0; i < 30; i++) {
  await db.priceBar.create({ data: { instrumentId: inst.id, timeframe: "1d", ts: day(60 + i),
    open: 100, high: 101, low: 99, close: 100 + i * 0.01, volume: 1e6, source: "YAHOO" } });
  await db.priceBar.create({ data: { instrumentId: inst.id, timeframe: "1d", ts: day(90 + i),
    open: 100, high: 101, low: 99, close: 100 + i * 0.01, volume: 1e6, source: "GHOST_SOURCE" } });
}

section("purpose vocabulary fails closed");
await test("unknown purpose string throws via resolvePurpose", async () => {
  let threw = false;
  try { ent.resolvePurpose("STEAL_DATA"); } catch (e) { threw = e instanceof ent.UnknownPurposeError; }
  assert(threw, "unknown purpose must throw UnknownPurposeError");
});
await test("null purpose throws via resolvePurpose (no implicit purpose)", async () => {
  let threw = false;
  try { ent.resolvePurpose(null); } catch { threw = true; }
  assert(threw);
});
await test("valid purposes resolve", async () => {
  assert(ent.resolvePurpose("RESEARCH") === "RESEARCH");
  assert(ent.resolvePurpose("display") === "DISPLAY"); // case-insensitive
});

section("source-permission hard gate");
await test("unknown source fails closed (GHOST_SOURCE)", async () => {
  let threw = false;
  try { await ent.assertSourcePermitted("GHOST_SOURCE", "RESEARCH"); } catch (e) {
    threw = e instanceof ent.PermissionDeniedError;
  }
  assert(threw, "unknown source must be denied");
});
await test("YAHOO denied for RESEARCH (informational-only source)", async () => {
  let threw = false;
  try { await ent.assertSourcePermitted("YAHOO", "RESEARCH"); } catch (e) {
    threw = e instanceof ent.PermissionDeniedError;
  }
  assert(threw);
});
await test("TEJHQ permitted for RESEARCH", async () => {
  await ent.assertSourcePermitted("TEJHQ", "RESEARCH");
});
await test("expired permission is rejected even for a listed purpose", async () => {
  await db.marketDataSource.create({ data: { id: "EXPIRED_SRC", name: "Expired", category: "FREE_PUBLIC",
    adapterFile: "none", enabled: false, permissionCategory: "RESEARCH_EOD",
    permissionsJson: JSON.stringify({ permittedPurposes: ["RESEARCH"], expiresAt: "2020-01-01T00:00:00Z" }) } }).catch(() => {});
  let threw = false;
  try { await ent.assertSourcePermitted("EXPIRED_SRC", "RESEARCH"); } catch (e) {
    threw = e instanceof ent.PermissionDeniedError && String(e.message).includes("expired");
  }
  assert(threw, "expired permission must be rejected");
});
await test("DB-recorded permittedPurposes list narrows (never widens)", async () => {
  await db.marketDataSource.create({ data: { id: "NARROWED_SRC", name: "Narrowed", category: "FREE_PUBLIC",
    adapterFile: "none", enabled: false, permissionCategory: "RESEARCH_EOD",
    permissionsJson: JSON.stringify({ permittedPurposes: ["DISPLAY"] }) } }).catch(() => {});
  let threw = false;
  try { await ent.assertSourcePermitted("NARROWED_SRC", "RESEARCH"); } catch {
    threw = true; // built-in list would allow RESEARCH — DB record narrows it
  }
  assert(threw);
});

section("bar filtering fails closed per row");
await test("filterBarsByPurpose withholds YAHOO and GHOST rows for RESEARCH", async () => {
  const rows = await db.priceBar.findMany({ where: { instrumentId: inst.id } });
  const res = ent.filterBarsByPurpose(rows, "RESEARCH");
  assert(res.withheld.every((r) => r.source !== "MOCK"), "MOCK must never be withheld for RESEARCH");
  assert(res.blockedSources.includes("YAHOO") && res.blockedSources.includes("GHOST_SOURCE"));
  assert(res.permitted.length === 60 && res.withheld.length === 60, `permitted=${res.permitted.length} withheld=${res.withheld.length}`);
});
await test("unknown purpose to filterBarsByPurpose still fails closed", async () => {
  const rows = await db.priceBar.findMany({ where: { instrumentId: inst.id } });
  const res = ent.filterBarsByPurpose(rows, /** @type {any} */ ("NOT_A_PURPOSE"));
  assert(res.permitted.length === 0, "unknown purpose must permit NOTHING");
});

section("getBars interface (training/research path)");
await test("getBars with purpose=RESEARCH returns MOCK rows only, with source labels", async () => {
  const bars = await prices.getBars(inst.id, "1d", 500, "RESEARCH");
  assert(bars.length === 60, `expected 60 MOCK rows, got ${bars.length}`);
  assert(bars.every((b) => b.source === "MOCK"));
});
await test("getBars without purpose still returns rows but marks sources (internal use only)", async () => {
  const bars = await prices.getBars(inst.id, "1d", 500);
  assert(bars.length === 120, "no purpose → no filtering (rows must carry source labels)");
  assert(bars.every((b) => typeof b.source === "string"), "source lineage must be present");
});

section("paper pricing interface (ORDER_PRICING)");
await test("labeled price resolves MOCK (permitted for ORDER_PRICING)", async () => {
  const lp = await prices.getLastLabeledPrice(inst.id);
  assert(lp && lp.source === "MOCK", `expected MOCK price, got ${lp?.source}`);
});
await test("pricing refuses unofficial-only instrument (fail closed)", async () => {
  const inst2 = await db.instrument.create({
    data: { symbol: "PERMTEST2", name: "Yahoo-only", exchange: "NSE", segment: "EQ", sector: "IT", lotSize: 1 },
  });
  await db.priceBar.create({ data: { instrumentId: inst2.id, timeframe: "1d", ts: new Date(),
    open: 10, high: 11, low: 9, close: 10, volume: 1e5, source: "YAHOO" } });
  const lp = await prices.getLastLabeledPrice(inst2.id);
  assert(lp === null, "a YAHOO-only instrument must have NO labeled pricing (fail closed)");
});

section("export gate (REDISTRIBUTION)");
await test("export of third-party-source data is denied", async () => {
  let threw = false;
  try { await ent.assertExportAllowed(["TEJHQ"]); } catch (e) {
    threw = e instanceof ent.PermissionDeniedError;
  }
  assert(threw, "TEJHQ export must be denied");
});
await test("export of MOCK-only data is permitted", async () => {
  await ent.assertExportAllowed(["MOCK"]);
});
await test("mixed export is denied", async () => {
  let threw = false;
  try { await ent.assertExportAllowed(["MOCK", "TEJHQ"]); } catch { threw = true; }
  assert(threw);
});

/* summary */
console.log("\n" + "─".repeat(72));
for (const r of results) {
  if (r.ok === null) { console.log(`\n${r.name}`); continue; }
  console.log(`${r.ok ? "✅" : "❌"} ${r.name}${r.ok ? "" : ` — ${r.error}`}`);
}
console.log("─".repeat(72));
console.log(`PERMISSION BYPASS TESTS: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
