/**
 * MARKET DATA ENGINEERING — automated test suite.
 * Run:  DATABASE_URL=file:../db/test-md.db bun run scripts/test_market_data.mjs
 * (after pushing the schema to the test DB — see scripts/md_test_setup.sh)
 *
 * Unit + integration tests over the real modules with an isolated test DB and
 * a labelled MOCK provider (never real endpoints, except the explicitly
 * marked live-verification section which is run separately).
 */
process.env.ALPHA_TEST_MODE = "1";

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

/* ── env must be set before importing the modules ── */
if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-md.db");
  process.exit(1);
}

const { loadMdConfig, resolveEnabled, purposeAllowed, allowedPurposes } = await import("../src/lib/market-data/config.ts");
const { validateQuote, validateBar, validateOptionContract, detectConflict, findMissingSessions, DEFAULT_VALIDATION_CONFIG } = await import("../src/lib/market-data/validation.ts");
const { classifyFreshness } = await import("../src/lib/market-data/freshness.ts");
const { normaliseTejhqBars, normaliseYahooQuote, normaliseMcpIndexQuote, resampleBars, standardiseSymbol } = await import("../src/lib/market-data/normalise.ts");
const { parseIstTimestamp, getSessionInfo, istDayKey } = await import("../src/lib/market-data/session.ts");
const { computeGreeks, impliedVol, bsPrice, deriveExpiryCandidates } = await import("../src/lib/market-data/greeks.ts");
const { politeFetch, ProviderHttpError } = await import("../src/lib/market-data/http.ts");
const { ALL_CAPABILITIES, testProviderConnection, capabilityById } = await import("../src/lib/market-data/registry.ts");
const { mockTestQuote, mockTestBars, MOCK_PROVIDER_ID } = await import("../src/lib/market-data/adapters/mock.ts");
const { ingestQuote, detectAndMarkConflicts, selectBestQuote, syncEodBars } = await import("../src/lib/market-data/engine.ts");
const { db } = await import("../src/lib/db.ts");
const { managerMessageToCeo } = await import("../src/lib/approvals.ts");

const now = () => new Date();

/* ═══════════════ 1. Zero-budget configuration policy ═══════════════ */
section("1. Zero-budget configuration policy");

await test("t1a: NSE MCP CM enabled by default (free public)", true, () => resolveEnabled("NSE_MCP_CM", loadMdConfig()).enabled);
await test("t1b: TejHQ enabled by default (free dataset)", true, () => resolveEnabled("TEJHQ", loadMdConfig()).enabled);
await test("t1c: Yahoo fallback enabled by default", true, () => resolveEnabled("YAHOO", loadMdConfig()).enabled);
await test("t1d: TrueData disabled by default (paid)", true, () => resolveEnabled("TRUEDATA", loadMdConfig()).enabled === false);
await test("t1e: GFDL disabled by default (paid)", true, () => resolveEnabled("GFDL", loadMdConfig()).enabled === false);
await test("t1f: market depth disabled by default (no authorised feed)", true, () => resolveEnabled("MARKET_DEPTH", loadMdConfig()).enabled === false);

await test("t2: paid vendor with env flag but NO credentials stays disabled (CREDENTIALS_REQUIRED)", "MISSING", () => {
  const prev = process.env.ENABLE_TRUEDATA;
  process.env.ENABLE_TRUEDATA = "true";
  try {
    const r = resolveEnabled("TRUEDATA", loadMdConfig());
    return r.enabled ? `unexpectedly enabled (${r.reason})` : r.authStatus;
  } finally { process.env.ENABLE_TRUEDATA = prev; }
});

await test("t3: paid vendor with env flag AND credentials resolves enabled at runtime layer", true, () => {
  const prevU = process.env.TRUEDATA_USER, prevT = process.env.TRUEDATA_TOKEN, prevE = process.env.ENABLE_TRUEDATA;
  process.env.ENABLE_TRUEDATA = "true"; process.env.TRUEDATA_USER = "u"; process.env.TRUEDATA_TOKEN = "t";
  try { return resolveEnabled("TRUEDATA", loadMdConfig()).enabled; }
  finally {
    process.env.TRUEDATA_USER = prevU; process.env.TRUEDATA_TOKEN = prevT; process.env.ENABLE_TRUEDATA = prevE;
  }
});

await test("t4a: INFORMATIONAL_ONLY cannot feed RESEARCH_EVIDENCE (MCP quotes never become recommendation evidence)", true, () => purposeAllowed("INFORMATIONAL_ONLY", "RESEARCH_EVIDENCE") === false);
await test("t4b: RESEARCH_EOD can feed RESEARCH_EVIDENCE (TejHQ)", true, () => purposeAllowed("RESEARCH_EOD", "RESEARCH_EVIDENCE"));
await test("t4c: UNOFFICIAL_DISPLAY cannot feed ORDER_PRICING (Yahoo never prices orders)", true, () => purposeAllowed("UNOFFICIAL_DISPLAY", "ORDER_PRICING") === false);
await test("t4d: TRAINING never allowed for any third-party source", false, () => ["INFORMATIONAL_ONLY", "RESEARCH_EOD", "UNOFFICIAL_DISPLAY", "AUTHORISED_LIVE"].every((c) => !purposeAllowed(c, "TRAINING")));
await test("t4e: REDISTRIBUTION never allowed", false, () => ["INFORMATIONAL_ONLY", "RESEARCH_EOD", "UNOFFICIAL_DISPLAY", "AUTHORISED_LIVE"].every((c) => !purposeAllowed(c, "REDISTRIBUTION")));
await test("t4f: RESTRICTED (blocked sources) allows nothing", 0, () => allowedPurposes("RESTRICTED").length);

/* ═══════════════ 2. Validation rules ═══════════════ */
section("2. Validation rules (Data Validation Agent)");

await test("t5: fully valid quote passes validation", "VALID", () => validateQuote(mockTestQuote("TESTOK")).status);
await test("t6: high < low → QUARANTINED (HIGH_LOW_VIOLATION)", "QUARANTINED", () => validateQuote(mockTestQuote("TESTHL", { high: 90, low: 100 })).status);
await test("t7: high < open → QUARANTINED", "QUARANTINED", () => validateQuote(mockTestQuote("TESTHO", { high: 95, open: 100, low: 90, ltp: 94 })).status);
await test("t8: low > close → QUARANTINED", "QUARANTINED", () => validateQuote(mockTestQuote("TESTLC", { low: 105, close: 100, high: 110, ltp: 104 })).status);
await test("t9: negative volume → QUARANTINED (NEGATIVE_VOLUME)", "QUARANTINED", () => validateQuote(mockTestQuote("TESTNV", { volume: -5 })).status);
await test("t10: zero price → QUARANTINED (PRICE_OUT_OF_RANGE)", "QUARANTINED", () => validateQuote(mockTestQuote("TESTZP", { ltp: 0, open: null, high: null, low: null, close: null })).status);
await test("t11: future exchange timestamp → QUARANTINED (BAD_TIMESTAMP)", "QUARANTINED", () => validateQuote(mockTestQuote("TESTFT", { exchangeTs: new Date(Date.now() + 3600_000) })).status);
await test("t12: 30% jump flags WARNING but stays VALID (investigate, don't block)", "VALID", () => {
  const v = validateQuote(mockTestQuote("TESTJUMP", { open: 100, high: 131, low: 99, close: 130, ltp: 130, prevClose: 100 }));
  return v.failedWarnings.includes("UNEXPECTED_JUMP") ? v.status : "warning not raised";
});
await test("t13: quote without ANY price → QUARANTINED (NO_PRICE)", "QUARANTINED", () => validateQuote(mockTestQuote("TESTNP", { ltp: null, open: null, high: null, low: null, close: null, volume: 100 })).status);
await test("t14: missing exchange timestamp → WARNING only", true, () => {
  const v = validateQuote(mockTestQuote("TESTMTS", { exchangeTs: null }));
  return v.status === "VALID" && v.failedWarnings.includes("MISSING_EXCHANGE_TS");
});
await test("t15: valid bar passes; OHLC-violating bar quarantined", "QUARANTINED", () => {
  const bars = mockTestBars("TESTBAR", 3);
  if (validateBar(bars[0]).status !== "VALID") return "valid bar failed";
  const bad = { ...bars[0], high: 1, low: 2 };
  return validateBar(bad).status;
});
await test("t16: implausible volume (1e12) → WARNING", true, () => {
  const v = validateQuote(mockTestQuote("TESTIV", { volume: 1e12 }));
  return v.failedWarnings.includes("VOLUME_IMPLAUSIBLE") && v.status === "VALID";
});
await test("t17: configurable thresholds respected (jump 5% custom)", true, () => {
  const cfg = { ...DEFAULT_VALIDATION_CONFIG, jumpPct: 5 };
  const v = validateQuote(mockTestQuote("TESTCFG", { close: 130, prevClose: 100, ltp: 130 }), cfg);
  return v.failedWarnings.includes("UNEXPECTED_JUMP");
});

/* ═══════════════ 3. Normalisation ═══════════════ */
section("3. Normalisation (Data Normalisation Agent)");

await test("t18: TejHQ row → canonical bar with IST date → UTC ts", true, () => {
  const bars = normaliseTejhqBars("RELIANCE", [{ date: "2026-11-11", open: 1228.1, high: 1300, low: 1214.2, close: 1300, volume: 88121121 }], { endpoint: "test" });
  return bars.length === 1 && bars[0].source === "TEJHQ" && bars[0].ts.toISOString().startsWith("2026-11-10T18:30") && bars[0].open === 1228.1 && bars[0].provenance.rawDigest?.length === 32;
});
await test("t19: Yahoo ^NSEI → canonical INDEX quote NIFTY 50 (unofficial)", true, () => {
  const q = normaliseYahooQuote("^NSEI", { regularMarketPrice: 25255.05, chartPreviousClose: 25044.65, regularMarketTime: Math.floor(Date.now() / 1000) - 60 }, { endpoint: "test" });
  return q.symbol === "NIFTY 50" && q.instrumentType === "INDEX" && q.source === "YAHOO" && q.changePct != null;
});
await test("t20: Yahoo RELIANCE.NS → EQUITY", "EQUITY", () => normaliseYahooQuote("RELIANCE.NS", { regularMarketPrice: 1335 }, {}).instrumentType);
await test("t21: MCP index quote with NSE timestamp format parses to IST-correct UTC", true, () => {
  const q = normaliseMcpIndexQuote({ nseTimestamp: "12-Nov-2026 11:49:34", index: { indexName: "NIFTY 50", lastPrice: 25255.05, previousClose: 25044.65, percentChange: 0.84 } }, { endpoint: "test" });
  return q.symbol === "NIFTY 50" && q.exchangeTs?.toISOString() === "2026-11-12T06:19:34.000Z";
});
await test("t22: symbol standardisation map", true, () => standardiseSymbol("^NSEI", "YAHOO") === "NIFTY 50" && standardiseSymbol("RELIANCE.NS", "YAHOO") === "RELIANCE" && standardiseSymbol("reliance", "TEJHQ") === "RELIANCE");
await test("t23: 5m bars resample to 15m with derived=true", true, () => {
  // days=5 guarantees ≥1 weekday bar even when the suite runs on a weekend
  // (mockTestBars skips weekends); anchor to a 15m-aligned minute so all
  // three sub-bars land in one bucket
  const base = mockTestBars("TESTRS", 5);
  if (!base.length) return false;
  const anchor = new Date(base[0].ts);
  anchor.setUTCMinutes(0, 0, 0);
  const five = [0, 5, 10].map((m) => ({
    ts: new Date(anchor.getTime() + m * 60_000), timeframe: "5m",
    open: 1, high: 2, low: 0.5, close: 1.5, volume: 100,
    source: "MOCK", validationStatus: "VALID", provenance: {}, exchange: "NSE", symbol: "TESTRS",
  }));
  const out = resampleBars(five, 15, "15m");
  return out.length === 1 && out[0].derived === true && out[0].timeframe === "15m"
    && out[0].high === 2 && out[0].low === 0.5 && out[0].volume === 300;
});

/* ═══════════════ 4. Freshness classification ═══════════════ */
section("4. Freshness (honest data-status engine)");

await test("t24: EOD source, fresh trading date → HISTORICAL", "HISTORICAL", () =>
  classifyFreshness({ latencyClass: "EOD", exchangeTs: new Date(Date.now() - 2 * 3600_000), receivedTs: now() }).freshness);
await test("t25: EOD source, > 40h old → STALE", "STALE", () =>
  classifyFreshness({ latencyClass: "EOD", exchangeTs: new Date(Date.now() - 41 * 3600_000), receivedTs: now() }).freshness);
await test("t26: delayed quote inside open session, age 120s → DELAYED (never LIVE)", "DELAYED", () =>
  classifyFreshness({ latencyClass: "NEAR_REAL_TIME_DELAYED", exchangeTs: new Date(Date.now() - 120_000), receivedTs: now(), session: { phase: "OPEN", dayKey: istDayKey(), istTime: "11:00", isTradingDay: true } }).freshness);
await test("t27: delayed quote inside open session, age 30min → STALE", "STALE", () =>
  classifyFreshness({ latencyClass: "NEAR_REAL_TIME_DELAYED", exchangeTs: new Date(Date.now() - 1800_000), receivedTs: now(), session: { phase: "OPEN", dayKey: istDayKey(), istTime: "11:00", isTradingDay: true } }).freshness);
await test("t28: outside session (evening), last close 3h old → NOT stale", true, () =>
  classifyFreshness({ latencyClass: "NEAR_REAL_TIME_DELAYED", exchangeTs: new Date(Date.now() - 3 * 3600_000), receivedTs: now(), session: { phase: "POST_CLOSE", dayKey: istDayKey(), istTime: "19:00", isTradingDay: true } }).isStale === false);
await test("t29: no exchange timestamp + unofficial source → INDICATIVE", "INDICATIVE", () =>
  classifyFreshness({ latencyClass: "INDICATIVE", exchangeTs: null, receivedTs: now() }).freshness);
await test("t30: no exchange timestamp + strict source → UNAVAILABLE", "UNAVAILABLE", () =>
  classifyFreshness({ latencyClass: "NEAR_REAL_TIME_DELAYED", exchangeTs: null, receivedTs: now() }).freshness);
await test("t31: weekend close 20h old → NOT stale (missing update ≠ stale outside session)", true, () =>
  classifyFreshness({ latencyClass: "NEAR_REAL_TIME_DELAYED", exchangeTs: new Date(Date.now() - 20 * 3600_000), receivedTs: now(), session: { phase: "WEEKEND", dayKey: istDayKey(), istTime: "11:00", isTradingDay: false } }).isStale === false);

/* ═══════════════ 5. Conflicts & source selection ═══════════════ */
section("5. Conflicting providers & selection rules");

await test("t32: 0.1% spread → no conflict", true, () => detectConflict({ ltp: 100.0 }, { ltp: 100.1 }).conflicted === false);
await test("t33: 2% spread → conflict", true, () => detectConflict({ ltp: 100.0 }, { ltp: 102.0 }).conflicted === true);

await test("t34: two divergent stored observations both preserved + marked CONFLICTED", true, async () => {
  await db.marketQuote.deleteMany({ where: { symbol: "CONFLICTX" } });
  await ingestQuote(mockTestQuote("CONFLICTX", { open: 99, high: 101, low: 98, close: 100, ltp: 100, prevClose: 99, source: "SRC_A" }));
  await ingestQuote(mockTestQuote("CONFLICTX", { open: 99, high: 104, low: 98, close: 103, ltp: 103, prevClose: 99, source: "SRC_B" }));
  await detectAndMarkConflicts("CONFLICTX");
  const rows = await db.marketQuote.findMany({ where: { symbol: "CONFLICTX" } });
  return rows.length === 2 && rows.every((r) => r.freshness === "CONFLICTED");
});

await test("t35: selectBestQuote prefers the fresher higher-quality source; fallback does not displace it", true, async () => {
  await db.marketQuote.deleteMany({ where: { symbol: "SELECTX" } });
  const freshTs = new Date();
  await ingestQuote(mockTestQuote("SELECTX", { ltp: 200, source: "YAHOO", exchangeTs: freshTs })); // fallback-ish, fresher
  await ingestQuote(mockTestQuote("SELECTX", { ltp: 199, source: "NSE_MCP_CM", exchangeTs: new Date(Date.now() - 30_000) })); // better class, slightly older
  const best = await selectBestQuote("NSE", "SELECTX");
  return best?.quote?.sourceId === "NSE_MCP_CM" && best.alternatives.length === 1;
});

/* ═══════════════ 6. Option Greeks (DERIVED) ═══════════════ */
section("6. F&O Greeks calculator (Black-Scholes, DERIVED-labelled)");

await test("t36: ATM call delta ≈ 0.5", true, () => {
  const g = computeGreeks({ type: "CE", spot: 25000, strike: 25000, expiry: new Date(Date.now() + 7 * 86400_000), volatility: 0.15 });
  return g.delta != null && Math.abs(g.delta - 0.5) < 0.03;
});
await test("t37: put delta negative", true, () => {
  const g = computeGreeks({ type: "PE", spot: 25000, strike: 25000, expiry: new Date(Date.now() + 7 * 86400_000), volatility: 0.15 });
  return g.delta != null && g.delta < 0;
});
await test("t38: long call theta negative (time decay)", true, () => {
  const g = computeGreeks({ type: "CE", spot: 25000, strike: 25000, expiry: new Date(Date.now() + 7 * 86400_000), volatility: 0.15 });
  return g.theta != null && g.theta < 0;
});
await test("t39: vega positive", true, () => {
  const g = computeGreeks({ type: "CE", spot: 25000, strike: 25000, expiry: new Date(Date.now() + 7 * 86400_000), volatility: 0.15 });
  return g.vega != null && g.vega > 0;
});
await test("t40: expired contract → nulls, never fabricated", true, () => {
  const g = computeGreeks({ type: "CE", spot: 100, strike: 100, expiry: new Date(Date.now() - 86400_000), volatility: 0.2 });
  return g.delta == null && g.gamma == null;
});
await test("t41: implied vol recovery within 1%", true, () => {
  const S = 25000, K = 25000, T = 7 / 365, r = 0.065, q = 0.012, sigma = 0.18;
  const price = bsPrice("CE", S, K, T, r, q, sigma);
  const iv = impliedVol("CE", S, K, T, r, q, price);
  return iv != null && Math.abs(iv - sigma) / sigma < 0.01;
});
await test("t42: derived expiry candidates land on Thursdays", true, () =>
  deriveExpiryCandidates(new Date(), 3).every((d) => d.getUTCDay() === 4));
await test("t43: Greeks carry DERIVED marker + assumptions", true, () => {
  const g = computeGreeks({ type: "CE", spot: 100, strike: 100, expiry: new Date(Date.now() + 86400_000), volatility: 0.2 });
  return g.derived === true && g.assumptions.model === "BLACK_SCHOLES_1973" && g.assumptions.riskFreeRate > 0;
});
await test("t44: option contract without strike → QUARANTINED", "QUARANTINED", () => {
  const c = { exchange: "NSE", underlying: "NIFTY", instrumentType: "CE", expiry: new Date(Date.now() + 604800000), strike: null, receivedTs: new Date(), source: "TEST", validationStatus: "PENDING", provenance: {} };
  return validateOptionContract(c).status;
});
await test("t45: negative open interest → QUARANTINED", "QUARANTINED", () => {
  const c = { exchange: "NSE", underlying: "NIFTY", instrumentType: "CE", expiry: new Date(Date.now() + 604800000), strike: 25000, openInterest: -10, receivedTs: new Date(), source: "TEST", validationStatus: "PENDING", provenance: {} };
  return validateOptionContract(c).status;
});

/* ═══════════════ 7. Rate limits & connection failures (mocked transport) ═══════════════ */
section("7. Rate-limit handling & connection failures (mocked transport)");

const realFetch = globalThis.fetch;
async function withMockFetch(impl, fn) {
  globalThis.fetch = impl;
  try { return await fn(); } finally { globalThis.fetch = realFetch; }
}

await test("t46: 429 → RATE_LIMITED event, one bounded retry, then honest ProviderHttpError", true, async () => {
  let calls = 0;
  return withMockFetch(async () => {
    calls++;
    return new Response("too many requests", { status: 429 });
  }, async () => {
    try {
      await politeFetch("TESTPROV", "https://mock.test/x", { retries: 1 });
      return "no error raised";
    } catch (e) {
      return e instanceof ProviderHttpError && e.status === 429 && calls === 2; // exactly one retry
    }
  });
});
await test("t47: 401 is NOT retried (config error → immediate fail)", true, async () => {
  let calls = 0;
  return withMockFetch(async () => {
    calls++;
    return new Response("unauthorised", { status: 401 });
  }, async () => {
    try {
      await politeFetch("TESTPROV", "https://mock.test/y", { retries: 1 });
      return false;
    } catch (e) {
      return e instanceof ProviderHttpError && e.status === 401 && calls === 1;
    }
  });
});
await test("t48: 500 retried once with backoff then fails honestly", true, async () => {
  let calls = 0;
  return withMockFetch(async () => {
    calls++;
    return new Response("boom", { status: 500 });
  }, async () => {
    try {
      await politeFetch("TESTPROV2", "https://mock.test/z", { retries: 1 });
      return false;
    } catch (e) {
      return e.status === 500 && calls === 2;
    }
  });
});
await test("t49: min-interval spacing enforced between requests", true, async () => {
  const times = [];
  return withMockFetch(async () => {
    times.push(Date.now());
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }, async () => {
    const t0 = Date.now();
    await politeFetch("SPACING", "https://mock.test/a", { retries: 0 });
    await politeFetch("SPACING", "https://mock.test/b", { retries: 0 });
    const gapMs = (times[1] ?? 0) - (times[0] ?? 0);
    const total = Date.now() - t0;
    return gapMs >= 900 && total >= 900; // ≥ ~1s spacing for the default provider interval
  });
});
await test("t50: network timeout recorded as TIMEOUT feed event", true, async () => {
  return withMockFetch(async () => { throw new DOMException("signal timed out", "TimeoutError"); }, async () => {
    try {
      await politeFetch("TIMEOUTP", "https://mock.test/t", { retries: 0 });
      return false;
    } catch {
      const ev = await db.marketDataFeedEvent.findFirst({ where: { sourceId: "TIMEOUTP", kind: "TIMEOUT" } });
      return !!ev;
    }
  });
});

/* ═══════════════ 8. Session & market calendar ═══════════════ */
section("8. Market holidays & exchange session boundaries");

await test("t51: NSE timestamp format parses IST→UTC", "2026-11-12T06:19:34.000Z", () => parseIstTimestamp("12-Nov-2026 11:49:34")?.toISOString());
await test("t51b: naive MCP 'YYYY-MM-DD HH:MM:SS' parses as IST wall clock", "2026-11-12T07:29:28.000Z", () => parseIstTimestamp("2026-11-12 12:59:28")?.toISOString());
await test("t51c: TejHQ date with explicit offset respected", "2026-11-10T18:30:00.000Z", () => parseIstTimestamp("2026-11-11T00:00:00+05:30")?.toISOString());
await test("t52: garbage timestamp → null (not fabricated)", null, () => parseIstTimestamp("not-a-date"));
await test("t53: seeded holiday 2026-11-10 → HOLIDAY phase", "HOLIDAY", async () => {
  // self-contained fixture: the test seeds its own holiday row (idempotent),
  // so the suite is deterministic on ANY fresh database — it must never
  // depend on leftover state from a previous run
  await db.marketHoliday.upsert({
    where: { exchange_date: { exchange: "NSE", date: "2026-11-10" } },
    create: { id: "NSE:2026-11-10", exchange: "NSE", date: "2026-11-10", name: "Diwali (test fixture)", sessionType: "CLOSED", source: "VERIFIED_PROBE" },
    update: { sessionType: "CLOSED" },
  });
  const info = await getSessionInfo("NSE", new Date("2026-11-10T06:00:00Z")); // 11:30 IST
  return info.phase;
});
await test("t54: muhurat special session 2026-11-08 hours honoured", "SPECIAL", async () => {
  await db.marketHoliday.upsert({
    where: { exchange_date: { exchange: "NSE", date: "2026-11-08" } },
    create: { id: "NSE:2026-11-08", exchange: "NSE", date: "2026-11-08", name: "Muhurat (test fixture)", sessionType: "SPECIAL", open: "18:15", close: "19:45", source: "VERIFIED_PROBE" },
    update: { sessionType: "SPECIAL", open: "18:15", close: "19:45" },
  });
  const info = await getSessionInfo("NSE", new Date("2026-11-08T13:00:00Z")); // 18:30 IST — inside 18:15–19:45
  return info.phase;
});
await test("t55: normal trading Wednesday 11:00 IST → OPEN", "OPEN", async () => {
  const info = await getSessionInfo("NSE", new Date("2026-11-11T05:30:00Z")); // 11:00 IST Wed
  return info.phase;
});
await test("t56: weekend → WEEKEND", "WEEKEND", async () => {
  const info = await getSessionInfo("NSE", new Date("2026-11-14T05:30:00Z")); // Sat 11:00 IST
  return info.phase;
});
await test("t57: findMissingSessions skips weekends (only weekdays flagged)", true, () => {
  // Mon 2026-11-09 .. Fri 2026-11-13, missing Wed
  const missing = findMissingSessions(["2026-11-09", "2026-11-10", "2026-11-12", "2026-11-13"]);
  return JSON.stringify(missing) === JSON.stringify(["2026-11-11"]);
});

/* ═══════════════ 9. Storage integrity (isolated DB) ═══════════════ */
section("9. Database failures, duplicates & storage integrity");

await test("t58: ingestQuote stores a VALID quote; re-ingest updates (upsert, no duplicates)", true, async () => {
  await db.marketQuote.deleteMany({ where: { symbol: "UPSERTX" } });
  await ingestQuote(mockTestQuote("UPSERTX", { ltp: 100, source: "SRCA" }));
  await ingestQuote(mockTestQuote("UPSERTX", { ltp: 101, source: "SRCA" }));
  const rows = await db.marketQuote.findMany({ where: { symbol: "UPSERTX" } });
  return rows.length === 1 && rows[0].ltp === 101 && rows[0].validationStatus === "VALID";
});
await test("t59: critical validation failure → quarantine row, NOT in trusted stream", true, async () => {
  const before = await db.marketQuote.count({ where: { symbol: "QUARX" } });
  const res = await ingestQuote(mockTestQuote("QUARX", { high: 90, low: 100, source: "SRCQ" }));
  const after = await db.marketQuote.count({ where: { symbol: "QUARX" } });
  const q = await db.marketDataQuarantine.findFirst({ where: { symbol: "QUARX" }, orderBy: { createdAt: "desc" } });
  return res === "QUARANTINED" && before === after && !!q && q.reason === "HIGH_LOW_VIOLATION";
});
await test("t60: syncEodBars append-only — dates at/before last stored bar are skipped", true, async () => {
  const sym = "SYNCTEST";
  await db.instrument.upsert({
    where: { symbol: sym },
    create: { symbol: sym, name: "Sync Test", exchange: "NSE", segment: "EQ", sector: "TEST" },
    update: {},
  });
  const inst = await db.instrument.findUnique({ where: { symbol: sym } });
  await db.priceBar.deleteMany({ where: { instrumentId: inst.id } });
  await db.priceBar.create({
    data: { instrumentId: inst.id, timeframe: "1d", ts: new Date("2026-11-05T10:00:00Z"), open: 1, high: 2, low: 0.5, close: 1.5, volume: 100, source: "TEJHQ" },
  });
  // mock the HTTP transport: TejHQ-shaped rows before AND after the last stored date
  return withMockFetch(async () => new Response(JSON.stringify({
    data: [
      { date: "2026-11-04", open: 10, high: 11, low: 9, close: 10.5, volume: 1000 }, // older → skipped
      { date: "2026-11-06", open: 10.5, high: 11.5, low: 10, close: 11, volume: 1100 }, // newer → stored
    ],
  }), { status: 200, headers: { "content-type": "application/json" } }), async () => {
    const res = await syncEodBars([sym], 7);
    const rows = await db.priceBar.findMany({ where: { instrumentId: inst.id, timeframe: "1d" }, orderBy: { ts: "asc" } });
    return res.stored === 1 && res.skipped === 1 && rows.length === 2 && rows[1].ts.toISOString().startsWith("2026-11-05T18:30") && rows[1].source === "TEJHQ";
  });
});
await test("t61: mock provider is labelled TEST (never presented as market data)", true, () => {
  const q = mockTestQuote("LABELX");
  return q.source === MOCK_PROVIDER_ID && q.provenance.testFixture === true;
});

/* ═══════════════ 10. Adapter registry & honest statuses ═══════════════ */
section("10. Adapter registry & honest statuses");

await test("t62: all capability ids unique", true, () => new Set(ALL_CAPABILITIES.map((c) => c.id)).size === ALL_CAPABILITIES.length);
await test("t63: paid vendors require Owner approval", true, () => ["TRUEDATA", "GFDL", "MARKET_DEPTH"].every((id) => capabilityById(id)?.requiresOwnerApproval));
await test("t64: TrueData connection test without creds fails HONESTLY (no connection attempted)", true, async () => {
  const r = await testProviderConnection("TRUEDATA");
  return r.ok === false && r.detail.includes("Disabled");
});
await test("t65: market depth never claimed available without an authorised feed", "DISABLED_PENDING_REVIEW", () => capabilityById("MARKET_DEPTH")?.integrationStatus);
await test("t66: blocked endpoints report BLOCKED_NETWORK honestly", "BLOCKED_NETWORK", () => capabilityById("BSE_PUBLIC")?.integrationStatus);
await test("t67: NSE MCP capability carries informational-only permission", "INFORMATIONAL_ONLY", () => capabilityById("NSE_MCP_CM")?.permissionCategory);
await test("t68: TejHQ capability carries research-EOD permission", "RESEARCH_EOD", () => capabilityById("TEJHQ")?.permissionCategory);

/* ═══════════════ 11. Department communication ═══════════════ */
section("11. Department ↔ CEO communication");

await test("t69: manager report from DATA_ENG_MANAGER reaches the CEO (ManagerMessage)", true, async () => {
  const m = await managerMessageToCeo("DATA_ENG_MANAGER", "DATA_ENG", "TEST REPORT — automated test message; please ignore.", { test: true }, "LOW", `test-${Date.now()}`);
  const found = await db.managerMessage.findUnique({ where: { id: m.id } });
  return found?.toRole === "MASTER_MANAGER" && found?.deptKey === "DATA_ENG";
});

await test("t70: quality report records real counts from the test DB", true, async () => {
  const { runQualityReport } = await import("../src/lib/market-data/engine.ts");
  const r = await runQualityReport(1);
  return r.checked >= 0 && typeof r.successRate === "number";
});

/* ═══════════════ summary ═══════════════ */
console.log("\n═══════════════════════════════════════════════════════════");
console.log(`  MARKET DATA ENGINEERING TEST SUITE — ${passed} passed, ${failed} failed`);
console.log("═══════════════════════════════════════════════════════════");
for (const r of results) {
  if (r.ok === null) { console.log(`\n${r.name}`); continue; }
  console.log(`  ${r.ok ? "✔" : "✘"} ${r.name}${r.ok ? "" : `  → expected: ${r.expected} | got: ${r.actual}${r.error ? ` | ${r.error}` : ""}`}`);
}
if (failed > 0) process.exit(1);
await db.$disconnect();
