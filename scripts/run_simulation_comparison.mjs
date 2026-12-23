/** End-to-end Phase 2B comparison runner: executes one real NautilusTrader
 *  simulation through the Alpha OS adapter, then compares it with the existing
 *  Alpha engine result on the same TEST_ONLY fixture. SIMULATION_ONLY. */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  buildSimulationJob,
} from "../src/lib/simulation/nautilus-adapter.ts";
import { submitSimulationJob } from "../src/lib/simulation/nautilus-adapter.ts";
import { compareEngines } from "../src/lib/simulation/compare.ts";

const root = process.cwd();
const fixture = path.join(root, "experiments", "nautilus_poc", "fixtures", "test_only_RELIANCE_daily_240.csv");
const sha = crypto.createHash("sha256").update(fs.readFileSync(fixture)).digest("hex");
const rows = fs.readFileSync(fixture, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && !l.startsWith("ts,")).length;

const job = buildSimulationJob({
  job_id: "compare-nautilus-001",
  strategy_id: "ALPHA-SMA-CROSS",
  strategy_version: "1.0.0",
  dataset_id: sha.slice(0, 16),
  dataset_path: "fixtures/test_only_RELIANCE_daily_240.csv",
  dataset_rows: rows,
  strategy_type: "SMA_CROSS",
  strategy_params: { fast: 20, slow: 50 },
  initial_capital: 100000,
  owner_approved_budget: 100000,
  quantity: 10,
  fee_per_fill: 20,
});

const submission = await submitSimulationJob(job, { force: true });
if (submission.state !== "COMPLETED" || !submission.result) {
  console.error("COMPARISON_NAUTILUS_FAILED", submission.state, submission.errors);
  process.exit(1);
}
const alpha = JSON.parse(fs.readFileSync(path.join(root, "experiments", "nautilus_poc", "out", "alpha_engine_result.json"), "utf8"));
const comparison = compareEngines(alpha, submission.result);
const out = {
  generated_at: new Date().toISOString(),
  environment: "SIMULATION_ONLY",
  label: "SIMULATION — NOT LIVE TRADING",
  job_id: job.job_id,
  run_id: submission.result.run_id,
  alpha_engine: alpha.metrics,
  nautilus_engine: {
    initial_capital: submission.result.initial_capital,
    final_equity: submission.result.final_equity,
    gross_pnl: submission.result.gross_pnl,
    net_pnl: submission.result.net_pnl,
    total_fees: submission.result.total_fees,
    slippage_cost: submission.result.slippage_cost,
    max_drawdown: submission.result.max_drawdown,
    max_drawdown_pct: submission.result.max_drawdown_pct,
    win_rate: submission.result.win_rate,
    profit_factor: submission.result.profit_factor,
    trade_count: submission.result.trade_count,
    order_count: submission.result.order_count,
    filled_order_count: submission.result.filled_order_count,
    rejected_order_count: submission.result.rejected_order_count,
    partial_fill_count: submission.result.partial_fill_count,
    position_count: submission.result.position_count,
    data_quality_warnings: submission.result.data_quality_warnings,
  },
  validation: submission.validation,
  comparison,
};
const outFile = path.join(root, "experiments", "nautilus_poc", "out", "phase2b_comparison.json");
fs.writeFileSync(outFile, JSON.stringify(out, null, 2), "utf8");
console.log("COMPARISON_OK", outFile);
console.log("ALPHA", JSON.stringify(out.alpha_engine));
console.log("NAUTILUS", JSON.stringify(out.nautilus_engine));
console.log("SAME_DATASET", comparison.sameDataset, "MEANINGFUL", comparison.meaningfulAdditionalValidation);
