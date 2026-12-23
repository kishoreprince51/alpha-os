import { ownerGuard } from "@/lib/auth";
/** Strategy backtesting API — run deterministic backtests via the engine and
 * persist results (BacktestRun). Data source labels are carried honestly. */
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runEngine } from "@/lib/engine";
import { getBars } from "@/lib/prices";
import { resolvePurpose, assertSourcePermitted, PermissionDeniedError } from "@/lib/market-data/entitlements";
import { classifyBacktest } from "@/lib/backtest/verdict";
export const runtime = "nodejs";

const STRATEGIES = ["SMA_CROSS", "RSI_REVERSION", "BREAKOUT_20", "SUPERTREND"];

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const runs = await db.backtestRun.findMany({ orderBy: { createdAt: "desc" }, take: 25 });
    return ok({
      strategies: STRATEGIES,
      runs: runs.map((r) => ({
        id: r.id, strategy: r.strategy, symbol: r.symbol, dataSource: r.dataSource,
        train: JSON.parse(r.trainJson), test: JSON.parse(r.testJson),
        folds: JSON.parse(r.foldsJson), monthly: JSON.parse(r.monthlyJson),
        chargesTotal: r.chargesTotal, slippageRs: r.slippageRs, buyHoldPct: r.buyHoldPct,
        verdict: r.verdict, note: r.note, createdAt: r.createdAt,
      })),
      disclaimer: "Backtests are SIMULATED history (next-bar execution, date-aware statutory charges, spread slippage). Past performance does NOT guarantee future results.",
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const symbol = String(body.symbol || "").toUpperCase();
    const strategy = String(body.strategy || "SMA_CROSS").toUpperCase();
    if (!STRATEGIES.includes(strategy)) {
      return fail("BAD_REQUEST", `strategy must be one of: ${STRATEGIES.join(", ")}`);
    }
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst) return fail("INSTRUMENT_NOT_FOUND", `${symbol} is not in the local universe`, 404);
    // ENTITLEMENT GATE (master-prompt §5): backtests consume data for RESEARCH
    // (caller may request another validated purpose). Every selected bar's
    // source must permit the purpose — a violating source aborts the run.
    let purpose;
    try {
      purpose = resolvePurpose(String(body.purpose || "RESEARCH"));
    } catch (e) {
      return fail("BAD_REQUEST", String((e as Error).message), 422);
    }
    const days = Math.min(Number(body.days ?? 500), 1500);
    const from = new Date(Date.now() - days * 86400_000);
    const bars = await db.priceBar.findMany({
      where: { instrumentId: inst.id, timeframe: "1d", ts: { gte: from } },
      orderBy: { ts: "asc" }, take: 2000,
    });
    try {
      const sources = [...new Set(bars.map((b) => b.source))];
      for (const src of sources) {
        await assertSourcePermitted(src, purpose, { actor: "API:backtest" });
      }
    } catch (e) {
      if (e instanceof PermissionDeniedError) {
        return fail("MARKET_DATA_PERMISSION_DENIED", String((e as Error).message), 403);
      }
      throw e;
    }
    if (bars.length < 80) {
      return fail("INSUFFICIENT_DATA", `${symbol} has ${bars.length} daily bars; backtests need ≥80. Sync real EOD history first (POST /api/market-data/history) or use the MOCK research dataset.`, 422);
    }
    const sources = [...new Set(bars.map((b) => b.source))];
    // Source-consistent backtests (audit §6.2): a run must never silently mix
    // providers. Mixed history is rejected unless the caller explicitly selects
    // one source; an explicit multi-source mode is NOT implemented (it would
    // require normalization + a documented blending policy).
    const requestedSource = String(body.source || "").toUpperCase();
    let engineBarsRaw = bars;
    if (requestedSource) {
      engineBarsRaw = bars.filter((b) => String(b.source).toUpperCase() === requestedSource);
      if (engineBarsRaw.length < 80) {
        return fail("INSUFFICIENT_DATA",
          `source ${requestedSource} has ${engineBarsRaw.length} daily bars for ${symbol}; backtests need ≥80.`, 422);
      }
    } else if (sources.length > 1) {
      return fail("MIXED_SOURCE_UNSUPPORTED",
        `${symbol} history mixes providers (${sources.join("+")}). Pass ?source= to select ONE provider; ` +
        "multi-source blending is not implemented (it would require normalization and a documented policy).", 422);
    }
    const runSources = [...new Set(engineBarsRaw.map((b) => b.source))];
    const dataSource = runSources.every((s) => s === "MOCK") ? "MOCK" : runSources.join("+");
    const engineBars = engineBarsRaw.map((b) => ({ ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume }));
    const result = await runEngine<any>("backtest.run", {
      bars: engineBars,
      strategy,
      params: body.params ?? {},
      config: {
        capital: Number(body.capital ?? 100000),
        risk_pct_per_trade: Number(body.riskPct ?? 0.5),
        train_split_pct: Number(body.trainSplitPct ?? 70),
        folds: Number(body.folds ?? 3),
        data_source: dataSource,
        data_license: dataSource === "MOCK" ? "self-generated synthetic data" : "provider terms apply",
        data_permission_purpose: purpose,
        ...(body.config ?? {}),
      },
    }, 120_000);
    // verdict: multi-axis classification (audit defect BT-01). Beating a more
    // negative benchmark is NOT profitability and is NEVER labelled "EDGE".
    const testRet = result.test?.net_return_pct ?? 0;
    const bh = result.buy_hold_test_pct ?? 0;
    const classification = classifyBacktest({
      testNetReturnPct: testRet,
      benchmarkReturnPct: bh,
      nTrades: result.test?.n_trades ?? 0,
      trainNetReturnPct: result.train?.net_return_pct ?? null,
      maxDrawdownPct: result.test?.max_drawdown_pct ?? null,
      sharpe: result.test?.sharpe ?? null,
      profitFactor: result.test?.profit_factor ?? null,
      winRatePct: result.test?.win_rate_pct ?? null,
    });
    const verdict = classification.primary;
    const run = await db.backtestRun.create({
      data: {
        strategy, symbol,
        paramsJson: JSON.stringify(result.params ?? {}),
        configJson: JSON.stringify(result.config ?? {}),
        dataSource,
        trainJson: JSON.stringify(result.train ?? {}),
        testJson: JSON.stringify(result.test ?? {}),
        foldsJson: JSON.stringify(result.folds ?? []),
        equityJson: JSON.stringify((result.test_equity_curve_tail ?? []).slice(-120)),
        monthlyJson: JSON.stringify(result.test_monthly_returns_pct ?? {}),
        chargesTotal: result.charges_total ?? 0,
        slippageRs: result.slippage_total ?? 0,
        buyHoldPct: result.buy_hold_test_pct ?? null,
        verdict,
        note: `${result.note} bars=${result.bars_used} (dropped ${result.bars_dropped_malformed}); source=${dataSource}; ${classification.summary}`,
      },
    });
    await db.auditLog.create({
      data: { actor: "SYSTEM", action: "BACKTEST_RUN", entity: "BacktestRun", entityId: run.id,
        summary: `${strategy} on ${symbol} (${dataSource}): OOS ${testRet}% vs B&H ${bh}% → ${classification.summary}`,
        detailsJson: JSON.stringify({ test: result.test, verdict, classification }) },
    }).catch(() => {});
    return ok({
      run, classification, result: {
        ...result, dataSource,
        equityCurve: result.test_equity_curve_tail,
        monthly: result.test_monthly_returns_pct,
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
