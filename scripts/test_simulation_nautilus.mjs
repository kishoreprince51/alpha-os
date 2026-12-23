/** Phase 2B automated test suite for the Alpha OS ↔ NautilusTrader integration.
 *  Run: bun run scripts/test_simulation_nautilus.mjs
 *  Covers integration, financial arithmetic, security boundaries and reliability.
 *  Writes a machine-readable summary to experiments/nautilus_poc/out/phase2b_test_results.json. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  buildSimulationJob,
  cancelSimulationJob,
  getSimulationHealth,
  readJobState,
  savedResultPath,
  submitSimulationJob,
} from "../src/lib/simulation/nautilus-adapter.ts";
import { computeConfigHash, validateSimulationJob } from "../src/lib/simulation/job-validator.ts";
import { validateSimulationResult } from "../src/lib/simulation/result-validator.ts";
import { compareEngines } from "../src/lib/simulation/compare.ts";
import { evaluateSimulationStage } from "../src/lib/simulation/pipeline.ts";

const root = process.cwd();
const fixtureRel = "fixtures/test_only_RELIANCE_daily_240.csv";
const fixtureAbs = path.join(root, "experiments", "nautilus_poc", fixtureRel);
const sha = crypto.createHash("sha256").update(fs.readFileSync(fixtureAbs)).digest("hex");
const rows = fs.readFileSync(fixtureAbs, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && !l.startsWith("ts,")).length;

function makeJob(overrides = {}, jobId = null) {
  const job = buildSimulationJob({
    job_id: jobId ?? `test-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    strategy_id: "ALPHA-SMA-CROSS",
    strategy_version: "1.0.0",
    dataset_id: sha.slice(0, 16),
    dataset_path: fixtureRel,
    dataset_rows: rows,
    strategy_type: "SMA_CROSS",
    strategy_params: { fast: 20, slow: 50 },
    initial_capital: 100000,
    owner_approved_budget: 100000,
    quantity: 10,
    fee_per_fill: 20,
    ...overrides,
  });
  if (overrides.__rehash) {
    delete job.__rehash;
    job.config_hash = computeConfigHash(job);
  }
  return job;
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, result: "PASS" });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, result: "FAIL", error: String(e?.message ?? e) });
    console.log(`FAIL  ${name} :: ${String(e?.message ?? e).slice(0, 300)}`);
  }
}
const clone = (o) => JSON.parse(JSON.stringify(o));

// ── 1. JOB VALIDATION ───────────────────────────────────────────────────────
let baseJob;
let baseResult;
let baseValidation;

await test("JOB: canonical valid job passes validation and hash matches", async () => {
  baseJob = makeJob({}, "suite-base-001");
  const v = validateSimulationJob(baseJob);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.equal(baseJob.config_hash, computeConfigHash(baseJob));
  assert.equal(baseJob.environment, "SIMULATION_ONLY");
});

await test("JOB: missing required field rejected", async () => {
  const j = clone(baseJob); delete j.strategy_version;
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("strategy_version")));
});

await test("JOB: capital above owner-approved budget rejected", async () => {
  const j = clone(baseJob); j.initial_capital = 200000; j.owner_approved_budget = 100000; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("owner-approved")));
});

await test("JOB: hard budget ceiling (owner_approved_budget > 100000) rejected", async () => {
  const j = clone(baseJob); j.initial_capital = 150000; j.owner_approved_budget = 150000; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("hard simulation ceiling")));
});

await test("JOB: options instrument rejected explicitly", async () => {
  const j = clone(baseJob); j.dataset.instrument = "RELIANCE-24500-CE"; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("options/F&O")));
});

await test("JOB: futures instrument rejected explicitly", async () => {
  const j = clone(baseJob); j.dataset.instrument = "NIFTY_FUT"; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("options/F&O")));
});

await test("JOB: non-EQUITY instrument_type rejected", async () => {
  const j = clone(baseJob); j.dataset.instrument_type = "OPTION"; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("instrument_type")));
});

await test("JOB: dataset path traversal rejected", async () => {
  const j = clone(baseJob); j.dataset.path = "fixtures/../../service.py"; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("fixtures")));
});

await test("JOB: tampered config_hash rejected", async () => {
  const j = clone(baseJob); j.config_hash = "0000000000000000";
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("config_hash")));
});

await test("JOB: environment must be SIMULATION_ONLY", async () => {
  const j = clone(baseJob); j.environment = "LIVE"; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("SIMULATION_ONLY")));
});

await test("JOB: unsupported execution/slippage assumptions rejected", async () => {
  const j = clone(baseJob); j.slippage = { model: "PERCENTAGE", bps: 5 }; j.execution = { model: "TICK" }; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("slippage")));
  assert.ok(v.errors.some((e) => e.includes("execution")));
});

await test("JOB: bad job_id (path characters) rejected", async () => {
  const j = clone(baseJob); j.job_id = "../../evil"; j.config_hash = computeConfigHash(j);
  const v = validateSimulationJob(j);
  assert.equal(v.ok, false);
});

await test("JOB: rejected by API layer does not create any state file", async () => {
  const j = clone(baseJob); j.job_id = "reject-api-001"; j.initial_capital = 999999; j.config_hash = computeConfigHash(j);
  const res = await submitSimulationJob(j);
  assert.equal(res.state, "REJECTED");
  assert.equal(readJobState("reject-api-001"), null);
});

// ── 2. REAL INTEGRATION (isolated WSL Python 3.14 / Nautilus) ───────────────
await test("INTEGRATION: service health exposes Python 3.14 and Nautilus 2.0.0rc11", async () => {
  const h = await getSimulationHealth();
  assert.equal(h.engine_available, true, JSON.stringify(h));
  assert.equal(h.python_version, "3.14.4");
  assert.equal(h.nautilus_version, "2.0.0rc11");
  assert.equal(h.environment, "SIMULATION_ONLY");
  assert.ok(h.disk_usage_mb !== null && h.disk_usage_mb >= 0);
});

await test("INTEGRATION: real job submitted, completed and independently validated", async () => {
  const res = await submitSimulationJob(baseJob, { force: true });
  baseResult = res.result;
  baseValidation = res.validation;
  assert.equal(res.state, "COMPLETED", JSON.stringify(res.errors));
  assert.ok(res.result);
  assert.ok(res.validation?.valid, JSON.stringify(res.validation?.errors));
  assert.equal(res.result.environment, "SIMULATION_ONLY");
  assert.equal(res.result.status, "COMPLETED");
  assert.equal(res.result.job_id, baseJob.job_id);
  assert.equal(res.result.config_hash, baseJob.config_hash);
  assert.equal(res.result.engine.version, "2.0.0rc11");
  assert.equal(res.result.classification_label, "SIMULATION — NOT LIVE TRADING");
  assert.ok(res.validation.checks.length >= 25);
  assert.ok(res.result.orders.length > 0 && res.result.fills.length > 0);
  assert.ok(res.result.equity_curve.length > 100, "detailed equity curve returned, not only aggregates");
  assert.ok(fs.existsSync(savedResultPath(baseJob.job_id)));
});

await test("INTEGRATION: result retrieval returns persisted state and result", async () => {
  const st = readJobState(baseJob.job_id);
  assert.equal(st.state, "COMPLETED");
  assert.equal(st.config_hash, baseJob.config_hash);
  const saved = JSON.parse(fs.readFileSync(savedResultPath(baseJob.job_id), "utf8"));
  assert.equal(saved.run_id, baseResult.run_id);
});

await test("INTEGRATION: job idempotency returns cached result without rerunning", async () => {
  const res = await submitSimulationJob(baseJob);
  assert.equal(res.idempotentReplay, true);
  assert.equal(res.state, "COMPLETED");
  assert.equal(res.result.run_id, baseResult.run_id);
  assert.equal(res.durationMs, 0);
});

await test("INTEGRATION: duplicate job id with different config is rejected", async () => {
  const j = clone(baseJob);
  j.strategy.params = { fast: 5, slow: 15 };
  j.config_hash = computeConfigHash(j);
  const res = await submitSimulationJob(j);
  assert.equal(res.state, "REJECTED");
  assert.ok(res.errors.some((e) => e.includes("DUPLICATE_JOB_CONFLICT")));
});

await test("INTEGRATION: timeout produces FAILED, not success", async () => {
  const j = makeJob({}, "suite-timeout-001");
  const res = await submitSimulationJob(j, { timeoutMs: 1, force: true });
  assert.equal(res.state, "FAILED");
  assert.ok(res.errors.includes("SIMULATION_TIMEOUT"));
  assert.equal(readJobState("suite-timeout-001").state, "FAILED");
});

await test("INTEGRATION: engine process failure is reported as FAILED", async () => {
  const j = makeJob({ strategy_params: { fast: "not-a-number", slow: 50 } }, "suite-crash-001");
  const res = await submitSimulationJob(j, { force: true });
  assert.equal(res.state, "FAILED", JSON.stringify(res.errors));
  assert.ok(Array.isArray(res.errors) && res.errors.length > 0);
});

await test("INTEGRATION: cancellation of a running job results in CANCELLED", async () => {
  const j = makeJob({}, "suite-cancel-001");
  const pending = submitSimulationJob(j, { force: true });
  await new Promise((r) => setTimeout(r, 80));
  const c = cancelSimulationJob("suite-cancel-001");
  assert.equal(c.state, "CANCELLED", JSON.stringify(c));
  const res = await pending;
  assert.equal(res.state, "CANCELLED");
  assert.equal(readJobState("suite-cancel-001").state, "CANCELLED");
});

await test("INTEGRATION: cancelling terminal job is a no-op with terminal state; unknown job rejected", async () => {
  const c = cancelSimulationJob(baseJob.job_id);
  assert.equal(c.state, "COMPLETED");
  const u = cancelSimulationJob("does-not-exist-999");
  assert.equal(u.state, "REJECTED");
  assert.ok(u.errors.includes("JOB_NOT_FOUND"));
});

await test("INTEGRATION: repeated run is deterministic (repeatability)", async () => {
  const j = makeJob({}, "suite-repeat-001");
  const r1 = await submitSimulationJob(j, { force: true });
  assert.equal(r1.state, "COMPLETED");
  assert.equal(r1.result.final_equity, baseResult.final_equity);
  assert.equal(r1.result.net_pnl, baseResult.net_pnl);
  assert.equal(r1.result.trade_count, baseResult.trade_count);
  assert.equal(r1.result.order_count, baseResult.order_count);
  assert.equal(r1.result.max_drawdown, baseResult.max_drawdown);
});

// ── 3. RESULT VALIDATION / FINANCIAL ARITHMETIC ─────────────────────────────
await test("RESULT: baseline real result passes all independent checks", async () => {
  assert.equal(baseValidation.valid, true, JSON.stringify(baseValidation.errors));
});

await test("FINANCIAL: gross P&L arithmetic inconsistency rejected", async () => {
  const v = validateSimulationResult(baseJob, { ...clone(baseResult), gross_pnl: baseResult.gross_pnl + 7 });
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("gross_pnl_arithmetic")));
});

await test("FINANCIAL: tampered net_pnl only is rejected", async () => {
  const v = validateSimulationResult(baseJob, { ...clone(baseResult), net_pnl: baseResult.net_pnl + 1 });
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("net_pnl_arithmetic")));
});

await test("FINANCIAL: fees must equal sum of fill commissions", async () => {
  const v = validateSimulationResult(baseJob, { ...clone(baseResult), total_fees: baseResult.total_fees + 5 });
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("fees_match_fills")));
});

await test("FINANCIAL: initial capital must match the job and stay within budget", async () => {
  const r = clone(baseResult);
  r.initial_capital = 200000; r.equity_curve[0].equity = 200000;
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("initial_capital")));
  assert.ok(v.errors.some((e) => e.includes("capital_within_budget")));
});

await test("FINANCIAL: drawdown must be non-negative and match the equity curve", async () => {
  const r = clone(baseResult);
  r.max_drawdown = r.max_drawdown + 999;
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("drawdown_arithmetic")));
});

await test("FINANCIAL: position arithmetic rejects FLAT position with non-zero quantity", async () => {
  const r = clone(baseResult);
  const flat = r.positions.find((p) => p.side === "FLAT");
  flat.quantity = "10";
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("position_arithmetic")));
});

await test("FINANCIAL: fill record validation rejects negative price and bad side", async () => {
  const r = clone(baseResult);
  r.fills[0].last_px = "-5";
  r.fills[0].order_side = "SHORT";
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("fill_records_valid")));
});

await test("FINANCIAL: partial fill count consistency (mismatch rejected, correct recount accepted)", async () => {
  const r = clone(baseResult);
  const extra = clone(r.fills[0]);
  extra.event_id = "partial-fill-test-event";
  extra.commission = "0.00 INR";
  r.fills.push(extra);
  const bad = validateSimulationResult(baseJob, r);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((e) => e.includes("partial_fill_count_consistency")));
  r.partial_fill_count = r.partial_fill_count + 1;
  const good = validateSimulationResult(baseJob, r);
  assert.equal(good.valid, true, JSON.stringify(good.errors));
});

await test("FINANCIAL: nonzero slippage under NONE model rejected", async () => {
  const r = clone(baseResult);
  r.slippage_cost = 10; r.gross_pnl = r.gross_pnl + 10;
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("slippage_model_consistency")));
});

await test("RESULT: duplicate fill event rejected", async () => {
  const r = clone(baseResult);
  r.fills.push(clone(r.fills[0]));
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("duplicate_fills")));
});

await test("RESULT: duplicate / missing order ids rejected", async () => {
  const r = clone(baseResult);
  const o = clone(r.orders[0]);
  o.status = "INITIALIZED";
  r.orders.push(o);
  r.order_count += 1;
  // recompute filled count is now mismatched too
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("duplicate_orders")));
});

await test("RESULT: unexpected result fields rejected", async () => {
  const v = validateSimulationResult(baseJob, { ...clone(baseResult), broker_order_id: "X-1" });
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("unexpected_fields")));
});

await test("RESULT: missing required field rejected", async () => {
  const r = clone(baseResult); delete r.net_pnl;
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("net_pnl")));
});

await test("RESULT: job id / run id / config hash mismatch rejected", async () => {
  assert.equal(validateSimulationResult(baseJob, { ...clone(baseResult), job_id: "other-job" }).valid, false);
  assert.equal(validateSimulationResult(baseJob, { ...clone(baseResult), run_id: "" }).valid, false);
  assert.equal(validateSimulationResult(baseJob, { ...clone(baseResult), config_hash: "deadbeefdeadbeef" }).valid, false);
});

await test("RESULT: wrong strategy version rejected", async () => {
  const v = validateSimulationResult(baseJob, { ...clone(baseResult), strategy_version: "9.9.9" });
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("strategy_version")));
});

await test("RESULT: wrong dataset provenance / instrument / date range rejected", async () => {
  const r = clone(baseResult);
  r.dataset.source = "BROKER_LIVE"; r.dataset.instrument = "INFY"; r.dataset.end = "2030-01-01";
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("dataset_source")));
  assert.ok(v.errors.some((e) => e.includes("instrument")));
  assert.ok(v.errors.some((e) => e.includes("date_range")));
});

await test("RESULT: incomplete / failed / RUNNING results are INVALID_RESULT (HTTP 200 not success)", async () => {
  for (const status of ["RUNNING", "FAILED", "REJECTED", "QUEUED"]) {
    const v = validateSimulationResult(baseJob, { ...clone(baseResult), status });
    assert.equal(v.valid, false, status);
    assert.equal(v.state, "INVALID_RESULT");
  }
  const withError = clone(baseResult); withError.execution_errors = ["engine crash"];
  assert.equal(validateSimulationResult(baseJob, withError).valid, false);
});

await test("RESULT: unsupported/invalid order status rejected", async () => {
  const r = clone(baseResult);
  r.orders[0].status = "EXECUTED_LIVE";
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("order_status_vocabulary")));
});

await test("RESULT: SIMULATION_ONLY and label preserved; tampered label rejected", async () => {
  const v = validateSimulationResult(baseJob, { ...clone(baseResult), environment: "LIVE", classification_label: "LIVE TRADING" });
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("environment")));
  assert.ok(v.errors.some((e) => e.includes("classification_label")));
});

await test("RESULT: duplicate fill qty/order arithmetic mismatch rejected (trade_count)", async () => {
  const r = clone(baseResult); r.trade_count = 99;
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes("trade_count_consistency")));
});

// ── 4. PIPELINE STAGE DECISION ──────────────────────────────────────────────
await test("PIPELINE: validated positive result does NOT auto-promote", async () => {
  const d = evaluateSimulationStage(baseValidation, baseResult);
  assert.equal(d.passed, true);
  assert.equal(d.autoPromote, false);
  assert.equal(d.progression, "AWAITING_EXISTING_PIPELINE_REVIEW");
  assert.equal(d.mappedStage, "VALIDATE");
});

await test("PIPELINE: invalid result fails the stage", async () => {
  const d = evaluateSimulationStage({ state: "INVALID_RESULT", valid: false, errors: ["bad pnl"], warnings: [], checks: [] }, baseResult);
  assert.equal(d.passed, false);
  assert.equal(d.status, "FAILED");
  assert.equal(d.autoPromote, false);
});

// ── 5. COMPARISON ───────────────────────────────────────────────────────────
await test("COMPARISON: same dataset on both engines, differences explained, repeatable", async () => {
  const alpha = JSON.parse(fs.readFileSync(path.join(root, "experiments", "nautilus_poc", "out", "alpha_engine_result.json"), "utf8"));
  const c = compareEngines(alpha, baseResult);
  assert.equal(c.sameDataset, true);
  assert.equal(c.sameStrategyConditions, true);
  assert.equal(c.meaningfulAdditionalValidation, true);
  assert.ok(c.differencesExplained.length >= 4);
  assert.ok(c.rows.length >= 10);
  const netRow = c.rows.find((r) => r.metric === "Net P&L (INR)");
  assert.ok(netRow && typeof netRow.explanation === "string" && netRow.explanation.length > 20);
  // repeatability of the comparison on the same engine outputs
  const c2 = compareEngines(alpha, baseResult);
  assert.deepEqual(c2.rows, c.rows);
});

// ── 6. SECURITY BOUNDARIES (static + contract) ──────────────────────────────
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const simFiles = [
  "src/lib/simulation/types.ts",
  "src/lib/simulation/job-validator.ts",
  "src/lib/simulation/result-validator.ts",
  "src/lib/simulation/nautilus-adapter.ts",
  "src/lib/simulation/compare.ts",
];

await test("SECURITY: simulation modules do not import ledger, OMS, risk, paper or DB modules", async () => {
  const forbidden = /from\s+["']@\/(lib\/(db|paper|paper-orders|risklib|capital|backtest)|.*prisma)/;
  for (const f of simFiles) {
    assert.equal(forbidden.test(read(f)), false, `forbidden import in ${f}`);
  }
});

await test("SECURITY: no broker credentials or live-order handlers in simulation code", async () => {
  const all = [...simFiles, "src/app/api/simulation/nautilus/route.ts", "experiments/nautilus_poc/service.py"].map(read).join("\n");
  assert.equal(/BROKER_API|API_SECRET|ACCESS_TOKEN|ZERODHA|KITE_|ANGEL_|place_order|live_order/i.test(all), false);
  assert.equal(/requests\.|urllib|http:\/\/|https:\/\//.test(read("experiments/nautilus_poc/service.py")), false);
});

await test("SECURITY: simulation API route is owner-guarded and has no live execution action", async () => {
  const route = read("src/app/api/simulation/nautilus/route.ts");
  assert.ok(route.includes("ownerGuard()"));
  assert.ok((route.match(/ownerGuard\(\)/g) ?? []).length >= 2);
  assert.equal(/placeOrder|place_order|\/api\/orders|broker.*submit|executeOrder/i.test(route), false);
  const actions = [...route.matchAll(/action === "([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(actions.sort(), ["cancel", "health", "status", "submit"]);
});

await test("SECURITY: no live-order endpoints exist under the simulation API tree", async () => {
  const dir = path.join(root, "src", "app", "api", "simulation");
  const entries = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else entries.push(path.relative(dir, p).replace(/\\/g, "/")); } };
  walk(dir);
  assert.deepEqual(entries, ["nautilus/route.ts"]);
});

await test("SECURITY: pipeline attachment writes only EvidenceRecord/PipelineStage/AuditLog, never strategies or trading tables", async () => {
  const p = read("src/lib/simulation/pipeline.ts");
  const writes = [...p.matchAll(/db\.(\w+)\.(create|update|upsert|delete|updateMany|deleteMany)\(/g)].map((m) => `${m[1]}.${m[2]}`);
  assert.ok(writes.every((w) => ["evidenceRecord.create", "pipelineStage.create"].includes(w)), writes.join(","));
  assert.equal(/strategyRegistry|backtestRun|paperOrder|paperPosition|capitalLedger|omsOrder/i.test(p), false);
});

await test("SECURITY: service.py enforces SIMULATION_ONLY, EQUITY only and fixture path containment", async () => {
  const s = read("experiments/nautilus_poc/service.py");
  assert.ok(s.includes('ALLOWED_INSTRUMENT_TYPES = ("EQUITY",)'));
  assert.ok(s.includes('environment must be SIMULATION_ONLY'));
  assert.ok(s.includes("dataset path escapes fixtures directory"));
  assert.ok(s.includes("initial_capital exceeds owner-approved simulation budget"));
  assert.equal(/^\s*(?:import|from)\s+(?:requests|urllib|socket|http|subprocess|zerodha|kiteconnect|smartapi|alpha)\b/m.test(s), false);
});

await test("SECURITY: adapter writes only under experiments/nautilus_poc/out and has no network calls", async () => {
  const a = read("src/lib/simulation/nautilus-adapter.ts");
  assert.ok(a.includes("const OUT_DIR = path.join(NAUTILUS_ROOT, \"out\")"));
  assert.equal(/fetch\(|axios|http\.request|https\.request|net\.connect/.test(a), false);
  assert.equal(/writeFileSync\((?!.*(OUT_DIR|JOBS_DIR|jobFile|statePath|savedResultPath|tmp))/s.test(a), false);
});

await test("SECURITY: result claims cannot change capital authority (no capital/risk fields applied)", async () => {
  const r = clone(baseResult);
  r.new_capital_limit = 10000000;
  const v = validateSimulationResult(baseJob, r);
  assert.equal(v.valid, false); // unexpected field rejected, never applied
  const p = read("src/lib/simulation/pipeline.ts");
  assert.equal(/capitalLedger|capitalAccount|updateMany|riskConfig|paperPosition/i.test(p), false);
});

// ── 7. SUMMARY ──────────────────────────────────────────────────────────────
const outDir = path.join(root, "experiments", "nautilus_poc", "out");
const summary = {
  generated_at: new Date().toISOString(),
  environment: "SIMULATION_ONLY",
  label: "SIMULATION — NOT LIVE TRADING",
  total: results.length,
  passed: results.filter((r) => r.result === "PASS").length,
  failed: results.filter((r) => r.result === "FAIL").length,
  results,
};
fs.writeFileSync(path.join(outDir, "phase2b_test_results.json"), JSON.stringify(summary, null, 2), "utf8");
console.log(`\nSUMMARY: ${summary.passed}/${summary.total} passed, ${summary.failed} failed`);
process.exit(summary.failed > 0 ? 1 : 0);
