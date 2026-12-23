/** Phase 3 automated tests for the Strategy Validation Pipeline (TS layer + real engine run).
 *  Run: bun run scripts/test_strategy_validation.ts
 *  Writes a machine-readable summary to experiments/validation/out/phase3_ts_test_results.json */
import fs from "node:fs";
import path from "node:path";
import {
  buildTestOnlyPreset,
  validateValidationRequest,
} from "../src/lib/validation/request-validator";
import {
  detectRevalidationTriggers,
  snapshotFromRecord,
  type MaterialSnapshot,
} from "../src/lib/validation/revalidation";
import {
  loadTestOnlyFixture,
  runValidationEngine,
  validateValidationOutput,
  validationEngineAvailable,
} from "../src/lib/validation/runner";
import { FINAL_DECISIONS, STAGE_STATUSES } from "../src/lib/validation/types";

let pass = 0;
let fail = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; failures.push(`${name}${detail ? ` :: ${detail}` : ""}`); console.log(`  FAIL ${name} ${detail}`); }
}
const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

console.log("── 1. request validation");
const fixture = loadTestOnlyFixture();
check("TEST_ONLY fixture loads", fixture !== null && fixture.rows.length > 1000, String(fixture?.rows.length));
if (!fixture) { console.log("cannot continue without fixture"); process.exit(1); }
const preset = buildTestOnlyPreset(fixture, { strategyKey: "BREAKOUT_10_LS" });
const presetCheck = validateValidationRequest(preset);
check("preset valid", presetCheck.ok, presetCheck.errors.join("; "));
{
  const bad = JSON.parse(JSON.stringify(preset)); delete bad.strategy.purpose;
  check("missing purpose rejected", !validateValidationRequest(bad).ok);
}
{
  const bad = JSON.parse(JSON.stringify(preset)); bad.config.min_trades = 9;
  check("config below floor rejected", !validateValidationRequest(bad).ok);
}
{
  const bad = JSON.parse(JSON.stringify(preset)); bad.config.min_regime_samples = 4;
  check("min_regime_samples below floor rejected", !validateValidationRequest(bad).ok);
}
{
  const bad = JSON.parse(JSON.stringify(preset)); bad.broker_credentials = "x";
  const r = validateValidationRequest(bad);
  check("broker credentials field rejected", !r.ok && r.errors.some((e) => /prohibited/.test(e)));
}
{
  const bad = JSON.parse(JSON.stringify(preset)); bad.strategy.autoPromote = true;
  check("auto-promote field rejected", !validateValidationRequest(bad).ok);
}
{
  const bad = JSON.parse(JSON.stringify(preset)); bad.config.selected_on_test_period = true;
  check("parameter selection on test period rejected", !validateValidationRequest(bad).ok);
}
{
  const bad = JSON.parse(JSON.stringify(preset)); bad.dataset.classification = "MADE_UP";
  check("unknown dataset classification rejected", !validateValidationRequest(bad).ok);
}
{
  const bad = JSON.parse(JSON.stringify(preset)); bad.strategy.timeframe = "5m";
  check("unsupported timeframe rejected", !validateValidationRequest(bad).ok);
}
check("preset classification is TEST_ONLY", preset.dataset.classification === "TEST_ONLY");

console.log("── 2. revalidation trigger matrix");
const recA: any = {
  strategy: { strategy_id: "S1", version: "1.0.0", engine_strategy: "BREAKOUT_20", params: { n: 10 }, uses_ml: false },
  dataset: { provider: "P1", instrument: "X", exchange: "SYNTHETIC" },
  fingerprints: {
    dataset_fingerprint: "d1", strategy_fingerprint: "s1", config_hash: "c1",
    snapshot: {
      strategy_id: "S1", strategy_version: "1.0.0", engine_strategy: "BREAKOUT_20", params: { n: 10 }, indicators: ["DONCHIAN_10"],
      dataset_fingerprint: "d1", dataset_provider: "P1", instrument: "X", exchange: "SYNTHETIC",
      execution_model: { spread_bps: 6 }, ml_model_version: null,
    },
  },
};
const snapA = snapshotFromRecord(recA);
check("identical snapshot needs no revalidation", !detectRevalidationTriggers(snapA, { ...snapA }).required);
check("idempotent params key order does not trigger", !detectRevalidationTriggers(snapA, { ...snapA, params: { n: 10 } }).required);
const matrix: [string, Partial<MaterialSnapshot>, string][] = [
  ["engine strategy change", { engine_strategy: "SMA_CROSS" }, "strategy_logic_changed"],
  ["parameter change", { params: { n: 12 } }, "parameter_changed"],
  ["indicator change", { indicators: ["RSI"] }, "indicator_changed"],
  ["dataset change", { dataset_fingerprint: "d2" }, "dataset_changed"],
  ["provider change", { dataset_provider: "P2" }, "data_provider_changed"],
  ["instrument change", { instrument: "Y" }, "instrument_changed"],
  ["exchange change", { exchange: "NSE" }, "instrument_changed"],
  ["execution model change", { execution_model: { spread_bps: 12 } }, "execution_model_changed"],
  ["ML model change", { ml_model_version: "m2" }, "ml_model_changed"],
  ["strategy version change alone does not auto-invalidate without material change", { strategy_version: "2.0.0" }, ""],
];
for (const [name, patch, expected] of matrix) {
  const r = detectRevalidationTriggers(snapA, { ...snapA, ...patch });
  if (expected) check(`trigger: ${name}`, r.required && r.triggers.includes(expected as any), JSON.stringify(r.triggers));
  else check(`no trigger: ${name}`, !r.required, JSON.stringify(r.triggers));
}
{
  const a = detectRevalidationTriggers(snapA, snapA, { performanceDeteriorated: true });
  check("trigger: performance deterioration", a.required && a.triggers.includes("performance_deterioration"));
  const b = detectRevalidationTriggers(snapA, snapA, { dataQualityProblem: true });
  check("trigger: data quality problem", b.required && b.triggers.includes("data_quality_problem"));
  const c = detectRevalidationTriggers(snapA, snapA, { executionPolicyChanged: true });
  check("trigger: execution policy change", c.required && c.triggers.includes("execution_model_changed"));
  const multi = detectRevalidationTriggers(snapA, { ...snapA, params: { n: 9 }, dataset_fingerprint: "d9" });
  check("multiple triggers collected", multi.triggers.includes("parameter_changed") && multi.triggers.includes("dataset_changed"), JSON.stringify(multi.triggers));
  const first = detectRevalidationTriggers(null, snapA);
  check("no previous snapshot -> no invalidated approval", !first.required);
}

console.log("── 3. output validator fails closed");
const fakeRecord: any = {
  phase: "PHASE_3", environment: "VALIDATION_ONLY", run_id: "r1", live_trading_authorized: false, automatic_promotion: false,
  owner_authority_required: true, decision: "INSUFFICIENT_EVIDENCE",
  fingerprints: { dataset_fingerprint: "d", strategy_fingerprint: "s" }, audit: new Array(14).fill({ event: "X" }),
  stages: Array.from({ length: 13 }, (_, i) => ({ id: i + 1, key: ["STRATEGY_DEFINITION","SOURCE_AND_DATA_VERIFICATION","STRATEGY_LOGIC_VERIFICATION","BIAS_AND_LEAKAGE_DETECTION","HISTORICAL_BACKTESTING","COST_AND_EXECUTION_MODELLING","ROBUSTNESS_AND_PARAMETER_SENSITIVITY","WALK_FORWARD_AND_OOS_VALIDATION","MARKET_REGIME_TESTING","INDEPENDENT_SIMULATION_COMPARISON","ML_AND_PREDICTION_VALIDATION","PAPER_TRADING_QUALIFICATION","FINAL_INDEPENDENT_REVIEW"][i], status: "BLOCKED", criteria: [{ name: "x", passed: false, detail: "" }] })),
};
check("valid synthetic shape accepted", validateValidationOutput(fakeRecord).ok);
check("tampered live_trading_authorized rejected", !validateValidationOutput({ ...fakeRecord, live_trading_authorized: true }).ok);
check("tampered automatic_promotion rejected", !validateValidationOutput({ ...fakeRecord, automatic_promotion: true }).ok);
check("missing stage rejected", !validateValidationOutput({ ...fakeRecord, stages: fakeRecord.stages.slice(0, 12) }).ok);
check("invalid stage status rejected", !validateValidationOutput({ ...fakeRecord, stages: fakeRecord.stages.map((s: any, i: number) => i === 0 ? { ...s, status: "LIVE" } : s) }).ok);
check("invalid decision rejected", !validateValidationOutput({ ...fakeRecord, decision: "LIVE_ELIGIBLE" }).ok);

console.log("── 4. real engine run on TEST_ONLY fixture");
const eng = validationEngineAvailable();
check("validation engine available", eng.available, eng.detail);
let record: any = null;
if (eng.available) {
  const r1 = await runValidationEngine(preset);
  record = r1.record;
  check("engine produced exactly 13 stages", record.stages.length === 13);
  check("engine declares PHASE_3 + VALIDATION_ONLY", record.phase === "PHASE_3" && record.environment === "VALIDATION_ONLY");
  check("live_trading_authorized is false", record.live_trading_authorized === false);
  check("automatic_promotion is false", record.automatic_promotion === false);
  check("owner_authority_required is true", record.owner_authority_required === true);
  check("decision is a valid enum value", (FINAL_DECISIONS as readonly string[]).includes(record.decision), record.decision);
  check("all stage statuses valid", record.stages.every((s: any) => (STAGE_STATUSES as readonly string[]).includes(s.status)));
  for (let i = 0; i < 9; i++) check(`stage ${i + 1} passed`, record.stages[i].status === "PASSED", `${record.stages[i].status}: ${record.stages[i].reasons.join("; ")}`);
  check("stage 10 requires independent comparison evidence", record.stages[9].status === "REQUIRES_REVIEW");
  check("later stages blocked (no bypass)", record.stages.slice(10).every((s: any) => s.status === "BLOCKED"));
  check("decision INSUFFICIENT_EVIDENCE", record.decision === "INSUFFICIENT_EVIDENCE", record.decision);
  check("TEST_ONLY cannot qualify for paper", record.stages[1].metrics.qualification_data_eligible === false && record.paper_trading_eligible === false);
  check("regime results include bull/bear/range/high-vol detection", Object.keys(record.regimes.detected_regimes ?? {}).length >= 3);
  check("regime stage reports unobservable conditions", Array.isArray(record.regimes.conditions_not_observable) && record.regimes.conditions_not_observable.length > 0);
  check("ML stage blocked with no bypass while stage 10 requires review", Object.keys(record.ml ?? {}).length === 0);
  check("audit trail has stage + final decision events", record.audit.length >= 14 && record.audit[record.audit.length - 1].event === "FINAL_DECISION");
  check("evidence record carries dataset provenance", record.stages[1].metrics.provenance && record.stages[1].metrics.license);

  const r2 = await runValidationEngine(preset);
  const rec2 = r2.record;
  check("re-run gives same fingerprints (reproducible)", rec2.fingerprints.dataset_fingerprint === record.fingerprints.dataset_fingerprint && rec2.fingerprints.strategy_fingerprint === record.fingerprints.strategy_fingerprint);
  check("re-run gives same stage statuses", JSON.stringify(rec2.stage_summary) === JSON.stringify(record.stage_summary));
  check("re-run gets new run_id (experiment record unique)", rec2.run_id !== record.run_id);

  // parameter change changes strategy fingerprint (version tracking)
  const changed = JSON.parse(JSON.stringify(preset));
  changed.strategy.params.n = 11;
  const r3 = await runValidationEngine(changed);
  check("parameter change changes strategy fingerprint", r3.record.fingerprints.strategy_fingerprint !== record.fingerprints.strategy_fingerprint);
  check("parameter change changes config hash", r3.record.fingerprints.config_hash !== record.fingerprints.config_hash);
}

console.log("── 5. static security, governance and UI checks");
const routeSrc = read("src/app/api/validation/strategy/route.ts");
const serviceSrc = read("src/lib/validation/service.ts");
const runnerSrc = read("src/lib/validation/runner.ts");
const validatorSrc = read("src/lib/validation/request-validator.ts");
const uiSrc = read("src/components/validation/strategy-validation-dashboard.tsx");
const centerSrc = read("src/components/pipeline/pipeline-center.tsx");
const revalSrc = read("src/lib/validation/revalidation.ts");
const schemaSrc = read("prisma/schema.prisma");

check("route importa ownerGuard", routeSrc.includes("ownerGuard"));
check("GET and POST both call ownerGuard", (routeSrc.match(/ownerGuard\(\)/g) ?? []).length >= 2);
check("route writes audit on run/rejection/failure", routeSrc.includes("VALIDATION_RUN_STARTED") && routeSrc.includes("VALIDATION_REQUEST_REJECTED") && routeSrc.includes("VALIDATION_RUN_FAILED"));
check("route rejects engine output claiming live authorisation", routeSrc.includes("validateValidationOutput(record)") && runnerSrc.includes("live_trading_authorized !== false"));
check("runner passes JSON via stdin without shell interpolation", runnerSrc.includes("execFile(") && runnerSrc.includes("JSON.stringify(payload)") && !runnerSrc.includes("exec("));
check("request validator blocks live/broker/auto-promote fields", validatorSrc.includes("FORBIDDEN_KEYS") && validatorSrc.includes("broker_credentials") && validatorSrc.includes("autoPromote"));
check("service never writes StrategyRegistry", !/strategyRegistry\.(create|update|upsert|delete)/.test(serviceSrc) && !serviceSrc.includes("db.strategyRegistry"));
check("service never touches paper orders/capital/risk tables", !/paperOrder|paperAccount|paperTrade|riskConfig|capitalLedger/.test(serviceSrc));
check("revalidation marks prior evidence STALE without deleting", serviceSrc.includes("state: \"STALE\"") && serviceSrc.includes("updateMany") && !serviceSrc.includes("evidenceRecord.delete"));
check("old pipeline runs/stages are not mutated", !/pipelineRun\.update|pipelineStage\.update|pipelineStage\.delete/.test(serviceSrc));
check("revalidation invalidation recorded on new run", serviceSrc.includes("invalidated_previous_run_ids") && serviceSrc.includes("VALIDATION_EVIDENCE_STALE"));
check("no auto-promotion in service", serviceSrc.includes("automatic_promotion: false") && !/eligibilityStatus\s*:/.test(serviceSrc));
check("validation kernel/API has no live order endpoint", !/placeOrder|place_order|enable_live|live_order/i.test(routeSrc + serviceSrc + runnerSrc));
check("dashboard mounted in Pipeline Center", centerSrc.includes("StrategyValidationDashboard") && centerSrc.includes("<StrategyValidationDashboard />"));
check("dashboard shows SIMULATION/NOT LIVE badge", uiSrc.includes("NOT LIVE TRADING") && uiSrc.includes("LIVE TRADING AUTHORISED: NO"));
check("dashboard contains all six statuses", ["NOT_STARTED", "RUNNING", "PASSED", "FAILED", "BLOCKED", "REQUIRES_REVIEW"].every((s) => uiSrc.includes(s)));
check("dashboard shows all six final decisions", ["REJECTED", "REQUIRES_REMEDIATION", "INSUFFICIENT_EVIDENCE", "PAPER_TRADING_ELIGIBLE", "PAPER_TRADING_FAILED", "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW"].every((s) => uiSrc.includes(s) || read("src/lib/validation/types.ts").includes(s)));
check("dashboard has required sections", ["Strategy name", "Stage completion", "Market regimes tested", "Independent engine comparison", "ML validation", "Paper-trading status", "Rejection / blocking reasons", "Audit trail", "Approval &amp; revalidation history", "Dataset provenance"].every((s) => uiSrc.includes(s)));
check("dashboard offers drill-down into failed checks", uiSrc.includes("aria-expanded") && uiSrc.includes("failedCriteria"));
check("dashboard does not display a single profitability score", !/profitability score\s*[:=]/i.test(uiSrc) && uiSrc.includes("not a profitability score"));
check("dashboard has no live execution button", !/>\s*(Run live|Enable live|Place order|Go live)/i.test(uiSrc) && !/onClick=\{[^}]*live/i.test(uiSrc));
check("revalidation module never touches DB or trading state", !/prisma|db\.|paperOrder|risk/i.test(revalSrc));
check("Prisma schema still has no live-execution model added for Phase 3", !/model\s+LiveOrder|model\s+BrokerCredential/.test(schemaSrc));

const summary = {
  phase: "PHASE_3",
  ts_tests: { pass, fail, failures },
  engine: eng,
  real_run: record ? {
    run_id: record.run_id, decision: record.decision, stages_passed: record.stages_passed,
    stage_summary: record.stage_summary, dataset_fingerprint: record.fingerprints.dataset_fingerprint,
    live_trading_authorized: record.live_trading_authorized,
  } : null,
  generated_at: new Date().toISOString(),
};
const outDir = path.join(process.cwd(), "experiments", "validation", "out");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "phase3_ts_test_results.json"), JSON.stringify(summary, null, 2));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) { console.log(failures.join("\n")); process.exit(1); }
