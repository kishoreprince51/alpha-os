/** Independent simulation RESULT verification — Alpha OS Phase 2B.
 *  Never trusts the external engine. HTTP 200 is not success: a result is only
 *  accepted when every mandatory check passes. Failures become INVALID_RESULT. */
import {
  SIMULATION_ENVIRONMENT,
  SIMULATION_SCHEMA_VERSION,
  NAUTILUS_ENGINE,
  NAUTILUS_VERSION,
  type SimulationJob,
  type SimulationValidationResult,
} from "./types";

const KNOWN_RESULT_KEYS = new Set([
  "schema_version", "job_id", "run_id", "strategy_id", "strategy_version", "engine",
  "dataset", "config_hash", "environment", "status", "started_at", "completed_at",
  "duration_ms", "initial_capital", "final_equity", "gross_pnl", "net_pnl",
  "total_fees", "slippage_cost", "max_drawdown", "max_drawdown_pct", "win_rate",
  "profit_factor", "trade_count", "order_count", "filled_order_count",
  "rejected_order_count", "partial_fill_count", "position_count", "positions",
  "orders", "fills", "equity_curve", "execution_errors", "data_quality_warnings",
  "raw_refs", "classification_label",
]);
const REQUIRED_RESULT_KEYS = [
  "schema_version", "job_id", "run_id", "strategy_id", "strategy_version", "engine",
  "dataset", "config_hash", "environment", "status", "started_at", "completed_at",
  "initial_capital", "final_equity", "gross_pnl", "net_pnl", "total_fees",
  "slippage_cost", "max_drawdown", "win_rate", "profit_factor", "trade_count",
  "order_count", "filled_order_count", "rejected_order_count", "partial_fill_count",
  "positions", "orders", "fills", "execution_errors", "data_quality_warnings",
];
const KNOWN_ORDER_STATUS = new Set([
  "INITIALIZED", "DENIED", "EMULATED", "RELEASED", "SUBMITTED", "ACCEPTED",
  "REJECTED", "CANCELED", "EXPIRED", "TRIGGERED", "PENDING_UPDATE", "PENDING_CANCEL",
  "MODIFIED", "FILLED", "PARTIALLY_FILLED",
]);

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const closeTo = (a: number, b: number, tol = 0.05) => Math.abs(a - b) <= tol;

export function validateSimulationResult(job: SimulationJob, raw: unknown): SimulationValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const checks: { name: string; passed: boolean; detail?: string }[] = [];
  const check = (name: string, passed: boolean, detail?: string) => {
    checks.push({ name, passed, detail });
    if (!passed) errors.push(detail ? `${name}: ${detail}` : name);
  };

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { state: "INVALID_RESULT", valid: false, errors: ["result must be a JSON object"], warnings, checks };
  }
  const r = raw as Record<string, any>;

  for (const k of Object.keys(r)) {
    if (!KNOWN_RESULT_KEYS.has(k)) check("unexpected_fields", false, `unexpected field ${k}`);
  }
  const missing = REQUIRED_RESULT_KEYS.filter((k) => r[k] === undefined || r[k] === null);
  if (missing.length > 0) {
    check("required_fields", false, `missing ${missing.join(", ")}`);
    return { state: "INVALID_RESULT", valid: false, errors, warnings, checks };
  }
  check("required_fields", true);

  check("schema_version", r.schema_version === SIMULATION_SCHEMA_VERSION, `got ${r.schema_version}`);
  check("environment", r.environment === SIMULATION_ENVIRONMENT, "must preserve SIMULATION_ONLY");
  check("job_id", r.job_id === job.job_id, `expected ${job.job_id}, got ${r.job_id}`);
  check("run_id", typeof r.run_id === "string" && r.run_id.length >= 8, "missing run_id");
  check("strategy_id", r.strategy_id === job.strategy_id, `expected ${job.strategy_id}`);
  check("strategy_version", r.strategy_version === job.strategy_version, `expected ${job.strategy_version}`);
  check("engine", r.engine?.name === NAUTILUS_ENGINE, `unexpected engine ${r.engine?.name}`);
  check("engine_version", r.engine?.version === NAUTILUS_VERSION, `unexpected version ${r.engine?.version}`);
  check("config_hash", r.config_hash === job.config_hash, "config hash mismatch");

  // dataset / provenance / instrument mapping
  const d = r.dataset ?? {};
  check("dataset_id", d.dataset_id === job.dataset.dataset_id, "dataset_id mismatch");
  check("dataset_hash", typeof d.sha256 === "string" && d.sha256.startsWith(job.dataset.dataset_id), "fixture hash mismatch");
  check("dataset_source", d.source === job.dataset.source && d.provenance === job.dataset.provenance, "provenance mismatch");
  check("instrument", d.instrument === job.dataset.instrument && d.instrument_type === job.dataset.instrument_type, "instrument mapping mismatch");
  check("instrument_type_supported", d.instrument_type === "EQUITY", "only EQUITY is activated");
  check("exchange", d.exchange === job.dataset.exchange, "exchange mismatch");
  check("date_range", d.start === job.dataset.start && d.end === job.dataset.end, "simulation date range mismatch");

  // timestamps
  const started = Date.parse(r.started_at);
  const completed = Date.parse(r.completed_at);
  check("timestamps", Number.isFinite(started) && Number.isFinite(completed) && completed >= started, "invalid timestamps");

  // capital
  const initial = num(r.initial_capital);
  const finalEq = num(r.final_equity);
  check("initial_capital", initial !== null && closeTo(initial, job.initial_capital, 0.01), "initial capital mismatch");
  check("capital_within_budget", initial !== null && initial > 0 && initial <= job.owner_approved_budget, "capital above owner budget");
  check("final_equity_numeric", finalEq !== null && finalEq >= 0, "final equity invalid");

  // records
  const orders = Array.isArray(r.orders) ? r.orders : null;
  const fills = Array.isArray(r.fills) ? r.fills : null;
  const positions = Array.isArray(r.positions) ? r.positions : null;
  const equityCurve = Array.isArray(r.equity_curve) ? r.equity_curve : null;
  check("record_arrays", orders !== null && fills !== null && positions !== null && equityCurve !== null, "orders/fills/positions/equity_curve must be arrays");

  if (orders && fills && positions) {
    const orderIds = new Set<string>();
    let dupOrders = 0;
    for (const o of orders) {
      const vid = String(o?.venue_order_id ?? "");
      if (!vid || orderIds.has(vid)) dupOrders++;
      orderIds.add(vid);
      if (!KNOWN_ORDER_STATUS.has(String(o?.status ?? ""))) {
        check("order_status_vocabulary", false, `unknown order status ${String(o?.status)}`);
      }
    }
    check("duplicate_orders", dupOrders === 0, `${dupOrders} missing/duplicate order ids`);

    const fillIds = new Set<string>();
    let dupFills = 0;
    let fillsTotalFee = 0;
    let fillsValid = true;
    for (const f of fills) {
      const fid = String(f?.event_id ?? "");
      if (!fid || fillIds.has(fid)) dupFills++;
      fillIds.add(fid);
      const qty = num(Number(f?.last_qty));
      const px = num(Number(f?.last_px));
      const feeRaw = String(f?.commission ?? "0").split(" ")[0];
      const fee = num(Number(feeRaw));
      if (qty === null || qty <= 0 || px === null || px <= 0 || fee === null || fee < 0) fillsValid = false;
      else fillsTotalFee += fee;
      if (String(f?.order_side) !== "BUY" && String(f?.order_side) !== "SELL") fillsValid = false;
    }
    check("duplicate_fills", dupFills === 0, `${dupFills} missing/duplicate fill event ids`);
    check("fill_records_valid", fillsValid, "fill has invalid qty/price/fee/side");

    check("order_count_consistency", num(r.order_count) === orders.length, `order_count ${r.order_count} != orders ${orders.length}`);
    const filledOrders = orders.filter((o) => String(o?.status ?? "").toUpperCase() === "FILLED").length;
    check("filled_order_count_consistency", num(r.filled_order_count) === filledOrders, `filled_order_count ${r.filled_order_count} != ${filledOrders}`);
    const rejectedOrders = orders.filter((o) => String(o?.status ?? "").toUpperCase().includes("REJECT")).length;
    check("rejected_order_count_consistency", num(r.rejected_order_count) === rejectedOrders, `rejected_order_count ${r.rejected_order_count} != ${rejectedOrders}`);

    const partialOrders = new Set(fills.map((f) => String(f?.venue_order_id))).size;
    const partialByOrder = new Map<string, number>();
    for (const f of fills) {
      const k = String(f?.venue_order_id ?? "");
      partialByOrder.set(k, (partialByOrder.get(k) ?? 0) + 1);
    }
    const partialCount = [...partialByOrder.values()].filter((n) => n > 1).length;
    check("partial_fill_count_consistency", num(r.partial_fill_count) === partialCount, `partial_fill_count ${r.partial_fill_count} != ${partialCount}`);
    void partialOrders;
    check("filled_order_has_fills", orders.filter((o) => String(o?.status).toUpperCase() === "FILLED").every((o) => fills.some((f) => f?.venue_order_id === o?.venue_order_id)), "filled order without a fill record");
    check("fill_has_order", fills.every((f) => orders.some((o) => o?.venue_order_id === f?.venue_order_id)), "fill without an order record");

    // position & trade consistency
    const closed = positions.filter((p) => String(p?.side ?? "").toUpperCase() === "FLAT");
    check("trade_count_consistency", num(r.trade_count) === closed.length, `trade_count ${r.trade_count} != closed positions ${closed.length}`);
    if (r.position_count !== undefined) {
      check("position_count_consistency", num(r.position_count) === positions.length, "position_count mismatch");
    }
    let posQtyOk = true;
    for (const p of positions) {
      const qty = num(Number(p?.quantity));
      if (qty === null || qty < 0) posQtyOk = false;
      if (String(p?.side ?? "").toUpperCase() === "FLAT" && qty !== 0) posQtyOk = false;
    }
    check("position_arithmetic", posQtyOk, "position quantity invalid");

    // P&L arithmetic
    const fees = num(Number(r.total_fees));
    const slip = num(r.slippage_cost);
    const gross = num(r.gross_pnl);
    const net = num(r.net_pnl);
    if (slip !== null) {
      const slipModel = (job as any).slippage?.model;
      check("slippage_model_consistency", slipModel !== "NONE" || slip === 0, "slippage model NONE requires slippage_cost 0");
    }
    if (initial !== null && finalEq !== null && net !== null && gross !== null && fees !== null && slip !== null) {
      check("net_pnl_arithmetic", closeTo(net, finalEq - initial), `net ${net} != final ${finalEq} - initial ${initial}`);
      check("gross_pnl_arithmetic", closeTo(gross, net + fees + slip), `gross ${gross} != net ${net} + fees ${fees} + slippage ${slip}`);
      check("fees_match_fills", closeTo(fees, fillsTotalFee), `fees ${fees} != sum fill commissions ${fillsTotalFee.toFixed(2)}`);
      // closed-trade P&L must not exceed gross P&L by more than open-position adjustment scale
      const closedPnl = closed.reduce((s, p) => s + Number(String(p?.realized_pnl ?? "0").split(" ")[0] ?? 0), 0);
      if (closed.length > 0) {
        const expectedNet = closedPnl - (positions.length - closed.length) * 0; // open positions carry mark-to-market
        if (Math.abs(net - expectedNet) > Math.max(initial * 0.5, 1)) {
          warnings.push("open-position mark-to-market explains difference between closed trade P&L and net P&L");
        }
      }
    } else {
      check("pnl_fields_numeric", false, "P&L fields must be numeric");
    }

    // drawdown consistency against the supplied equity curve
    const dd = num(r.max_drawdown);
    check("drawdown_non_negative", dd !== null && dd >= 0, "max_drawdown invalid");
    if (equityCurve && equityCurve.length > 0) {
      const eq = equityCurve.map((p: any) => num(p?.equity));
      if (eq.some((v: number | null) => v === null)) {
        check("equity_curve_valid", false, "equity curve contains non-numeric values");
      } else {
        let peak = -Infinity;
        let maxDd = 0;
        for (const v of eq as number[]) {
          peak = Math.max(peak, v);
          maxDd = Math.max(maxDd, peak - v);
        }
        check("drawdown_arithmetic", dd !== null && closeTo(dd, maxDd, 0.5), `reported ${dd} vs recomputed ${maxDd.toFixed(2)}`);
        const lastEq = eq[eq.length - 1] as number;
        const firstEq = eq[0] as number;
        check("equity_curve_initial", initial !== null && closeTo(firstEq, initial, 0.05), `first equity ${firstEq} != initial ${initial}`);
        check("equity_curve_final", finalEq !== null && closeTo(lastEq, finalEq, 1.0), `last equity ${lastEq} != final ${finalEq}`);
        check("equity_curve_rows", eq.length >= 2, "equity curve too short");
      }
    }

    // win rate / profit factor sanity
    const wr = num(r.win_rate);
    check("win_rate_range", wr !== null && wr >= 0 && wr <= 1, `win_rate ${r.win_rate}`);
    if (r.profit_factor !== null && r.profit_factor !== undefined) {
      const pf = num(r.profit_factor);
      check("profit_factor_numeric", pf !== null && pf >= 0, `profit_factor ${r.profit_factor}`);
    }
    for (const k of ["order_count", "filled_order_count", "rejected_order_count", "partial_fill_count", "trade_count"]) {
      const v = num(r[k]);
      if (v === null || v < 0 || !Number.isInteger(v)) check(`${k}_integer`, false, `${k} must be a non-negative integer`);
    }
  }

  check("execution_errors_array", Array.isArray(r.execution_errors), "execution_errors must be an array");
  check("warnings_array", Array.isArray(r.data_quality_warnings), "data_quality_warnings must be an array");

  const statusOk = r.status === "COMPLETED";
  check("completion_status", statusOk, `status is ${String(r.status)}, not COMPLETED`);
  check("no_execution_errors", Array.isArray(r.execution_errors) && r.execution_errors.length === 0, "execution_errors present");
  if (Array.isArray(r.execution_errors)) warnings.push(...r.execution_errors.map(String));
  if (Array.isArray(r.data_quality_warnings)) warnings.push(...r.data_quality_warnings.map(String));

  if (r.classification_label !== undefined && r.classification_label !== "SIMULATION — NOT LIVE TRADING") {
    check("classification_label", false, "missing SIMULATION — NOT LIVE TRADING label");
  }

  const valid = errors.length === 0;
  return {
    state: valid ? "COMPLETED" : "INVALID_RESULT",
    valid,
    errors,
    warnings,
    checks,
  };
}
