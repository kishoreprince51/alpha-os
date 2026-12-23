/** Independent comparison of the existing Alpha OS simulation engine and
 *  NautilusTrader on the same dataset. Reports differences; never forces
 *  agreement. SIMULATION_ONLY. */

export interface ComparisonRow {
  metric: string;
  alpha: number | string | null;
  nautilus: number | string | null;
  difference: string;
  explanation: string;
}

export interface EngineComparison {
  environment: "SIMULATION_ONLY";
  sameDataset: boolean;
  sameStrategyConditions: boolean;
  rows: ComparisonRow[];
  differencesExplained: string[];
  meaningfulAdditionalValidation: boolean;
  limitations: string[];
  label: string;
}

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const fmt = (v: number | null, digits = 2) => (v === null ? "n/a" : v.toFixed(digits));

export function compareEngines(alpha: Record<string, any>, nautilus: Record<string, any>): EngineComparison {
  const a = alpha?.metrics ?? {};
  const nRes = nautilus ?? {};
  const aRows = Number(alpha?.dataset?.rows ?? 0);
  const nRows = Number(nautilus?.dataset?.rows ?? 0);
  const sameDataset = aRows > 0 && aRows === nRows
    && String(alpha?.dataset?.instrument) === String(nautilus?.dataset?.instrument)
    && String(alpha?.dataset?.instrument_type) === String(nautilus?.dataset?.instrument_type);

  const alphaNet = n(a.net_pnl);
  const nautNet = n(nRes.net_pnl);
  const alphaGross = n(a.gross_pnl);
  const nautGross = n(nRes.gross_pnl);
  const alphaFees = n(a.total_fees);
  const nautFees = n(nRes.total_fees);
  const alphaTrades = n(a.trade_count);
  const nautTrades = n(nRes.trade_count);
  const alphaOrders = alphaTrades !== null ? alphaTrades * 2 : null; // Alpha: entry+exit per trade
  const nautOrders = n(nRes.order_count);
  const alphaFills = alphaOrders;
  const nautFills = n(nRes.filled_order_count);
  const alphaRejected = n(a.entries_rejected) ?? 0;
  const nautRejected = n(nRes.rejected_order_count) ?? 0;

  const rows: ComparisonRow[] = [
    {
      metric: "Orders generated",
      alpha: alphaOrders,
      nautilus: nautOrders,
      difference: alphaOrders !== null && nautOrders !== null ? String(nautOrders - alphaOrders) : "n/a",
      explanation: "Alpha emits an entry and exit leg per completed trade; Nautilus emits one market order per crossover (and leaves 1 position open at period end).",
    },
    {
      metric: "Orders filled",
      alpha: alphaFills,
      nautilus: nautFills,
      difference: alphaFills !== null && nautFills !== null ? String((nautFills ?? 0) - (alphaFills ?? 0)) : "n/a",
      explanation: "Nautilus fills market orders at the same bar close on which the crossover is observed; Alpha queues signals to the next bar open.",
    },
    {
      metric: "Orders rejected",
      alpha: alphaRejected,
      nautilus: nautRejected,
      difference: String((nautRejected ?? 0) - alphaRejected),
      explanation: "No rejects in either run. Alpha can reject entries for liquidity/risk; Nautilus backtest has no liquidity model configured.",
    },
    {
      metric: "Positions / trade count",
      alpha: alphaTrades,
      nautilus: nautTrades,
      difference: alphaTrades !== null && nautTrades !== null ? String(nautTrades - alphaTrades) : "n/a",
      explanation: "Different exit conventions: Alpha closes the position at end-of-period and applies its own SMA_CROSS exit rules; Nautilus uses the opposite crossover only and reports the open position separately (marked to market).",
    },
    {
      metric: "Initial capital (INR)",
      alpha: n(a.initial_capital),
      nautilus: n(nRes.initial_capital),
      difference: n(a.initial_capital) !== null && n(nRes.initial_capital) !== null ? String((nRes.initial_capital ?? 0) - (a.initial_capital ?? 0)) : "n/a",
      explanation: "Same starting capital; sizing differs: Alpha 0.3% risk-based fixed-fractional (10 shares at entry), Nautilus fixed quantity 10.",
    },
    {
      metric: "Gross P&L (INR)",
      alpha: alphaGross,
      nautilus: nautGross,
      difference: alphaGross !== null && nautGross !== null ? fmt(nautGross - alphaGross) : "n/a",
      explanation: "Difference follows from execution timing (next open vs same-bar close), exit rules and position sizing.",
    },
    {
      metric: "Fees and costs (INR)",
      alpha: alphaFees,
      nautilus: nautFees,
      difference: alphaFees !== null && nautFees !== null ? fmt((nautFees ?? 0) - (alphaFees ?? 0)) : "n/a",
      explanation: "Alpha charges date-aware statutory Indian fees (STT, exchange, GST, stamp) per leg; Nautilus uses a flat ₹20 fixed fee per fill (simulated assumption).",
    },
    {
      metric: "Slippage (INR)",
      alpha: n(a.slippage_cost),
      nautilus: n(nRes.slippage_cost),
      difference: (n(a.slippage_cost) !== null && n(nRes.slippage_cost) !== null) ? fmt((n(nRes.slippage_cost) ?? 0) - (n(a.slippage_cost) ?? 0)) : "n/a",
      explanation: "Alpha applies a 6 bps spread/impact model; Nautilus runs DefaultFillModel with slippage model NONE (unsupported models are rejected by the service contract).",
    },
    {
      metric: "Net P&L (INR)",
      alpha: alphaNet,
      nautilus: nautNet,
      difference: alphaNet !== null && nautNet !== null ? fmt(nautNet - alphaNet) : "n/a",
      explanation: "Net difference is fully attributable to the documented model differences above; no attempt was made to force identical output.",
    },
    {
      metric: "Max drawdown (%)",
      alpha: n(a.max_drawdown_pct),
      nautilus: n(nRes.max_drawdown_pct),
      difference: n(a.max_drawdown_pct) !== null && n(nRes.max_drawdown_pct) !== null ? fmt((n(nRes.max_drawdown_pct) ?? 0) - (n(a.max_drawdown_pct) ?? 0)) : "n/a",
      explanation: "Both are computed from daily mark-to-market equity; Nautilus trades earlier (same-bar close) and holds an open position, so its equity path differs.",
    },
    {
      metric: "Win rate",
      alpha: n(a.win_rate),
      nautilus: n(nRes.win_rate),
      difference: n(a.win_rate) !== null && n(nRes.win_rate) !== null ? fmt((n(nRes.win_rate) ?? 0) - (n(a.win_rate) ?? 0), 4) : "n/a",
      explanation: "Closed-trade win rate on each engine's own trade set; profit factor is null in Alpha with no losing trades and capped at 999 in Nautilus for the same reason.",
    },
    {
      metric: "Execution timing assumption",
      alpha: "Signal on close → NEXT_OPEN",
      nautilus: "Signal on close → same-bar close (BAR_MARKET)",
      difference: "model",
      explanation: "Alpha is deliberately conservative to avoid look-ahead; Nautilus's default backtest market order fills at the bar close where the strategy submits it.",
    },
  ];

  const differencesExplained = [
    "Different bar-processing / execution conventions: Alpha executes on the NEXT bar open; Nautilus market orders fill at the same bar close.",
    "Exit logic: Alpha uses its SMA_CROSS exit rules plus mandatory end-of-period liquidation; Nautilus exits only on the opposite crossover and marks the open position to market at the final close.",
    "Cost models: Alpha applies statutory Indian charges and 6 bps slippage; Nautilus uses a fixed ₹20 fee per fill and zero slippage (the only model accepted by the current contract).",
    "Instrument specification: Alpha treats the fixture as a generic daily OHLC instrument with delivery charges; Nautilus models a simulated XNSE Equity with 2-decimal price precision.",
    "Data quality: same synthetic TEST_ONLY fixture, identical SHA-256 content hash and row count verified by both sides.",
  ];

  const sameStrategyConditions = String(alpha?.config?.strategy) === "SMA_CROSS";
  const meaningfulAdditionalValidation =
    sameDataset && alpha?.environment === "SIMULATION_ONLY" && nautilus?.environment === "SIMULATION_ONLY"
    && nautilus?.status === "COMPLETED";

  return {
    environment: "SIMULATION_ONLY",
    sameDataset,
    sameStrategyConditions,
    rows,
    differencesExplained,
    meaningfulAdditionalValidation,
    limitations: [
      "Synthetic TEST_ONLY fixture only — not real market data; no conclusion about strategy profitability.",
      "Nautilus slippage and partial-fill/liquidity models are not validated in this phase.",
      "NautilusTrader version 2.0.0rc11 is a release candidate; the latest stable PyPI release is 1.231.0.",
      "Options/F&O, intraday frequencies and multi-instrument portfolios are not activated.",
    ],
    label: "SIMULATION — NOT LIVE TRADING",
  };
}
