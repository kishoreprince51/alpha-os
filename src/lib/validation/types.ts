/** Phase 3 — shared types for the 13-stage Strategy Validation Pipeline.
 *  RESEARCH / PAPER QUALIFICATION ONLY — never live trading. */

export const VALIDATION_LABEL = "STRATEGY VALIDATION — RESEARCH / PAPER QUALIFICATION ONLY — NOT LIVE TRADING";

export const STAGE_STATUSES = ["NOT_STARTED", "RUNNING", "PASSED", "FAILED", "BLOCKED", "REQUIRES_REVIEW"] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

export const FINAL_DECISIONS = [
  "REJECTED",
  "REQUIRES_REMEDIATION",
  "INSUFFICIENT_EVIDENCE",
  "PAPER_TRADING_ELIGIBLE",
  "PAPER_TRADING_FAILED",
  "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW",
] as const;
export type FinalDecision = (typeof FINAL_DECISIONS)[number];

export const REVALIDATION_TRIGGERS = [
  "strategy_logic_changed",
  "parameter_changed",
  "indicator_changed",
  "dataset_changed",
  "data_provider_changed",
  "instrument_changed",
  "execution_model_changed",
  "ml_model_changed",
  "performance_deterioration",
  "data_quality_problem",
] as const;
export type RevalidationTrigger = (typeof REVALIDATION_TRIGGERS)[number];

export const STAGE_DEFINITIONS = [
  { id: 1, key: "STRATEGY_DEFINITION", name: "Strategy Definition" },
  { id: 2, key: "SOURCE_AND_DATA_VERIFICATION", name: "Source and Data Verification" },
  { id: 3, key: "STRATEGY_LOGIC_VERIFICATION", name: "Strategy Logic Verification" },
  { id: 4, key: "BIAS_AND_LEAKAGE_DETECTION", name: "Bias and Leakage Detection" },
  { id: 5, key: "HISTORICAL_BACKTESTING", name: "Historical Backtesting" },
  { id: 6, key: "COST_AND_EXECUTION_MODELLING", name: "Cost and Execution Modelling" },
  { id: 7, key: "ROBUSTNESS_AND_PARAMETER_SENSITIVITY", name: "Robustness and Parameter Sensitivity" },
  { id: 8, key: "WALK_FORWARD_AND_OOS_VALIDATION", name: "Walk-Forward and Out-of-Sample Validation" },
  { id: 9, key: "MARKET_REGIME_TESTING", name: "Market-Regime Testing" },
  { id: 10, key: "INDEPENDENT_SIMULATION_COMPARISON", name: "Independent Simulation Comparison" },
  { id: 11, key: "ML_AND_PREDICTION_VALIDATION", name: "ML and Prediction Validation" },
  { id: 12, key: "PAPER_TRADING_QUALIFICATION", name: "Paper-Trading Qualification" },
  { id: 13, key: "FINAL_INDEPENDENT_REVIEW", name: "Final Independent Review and Qualification" },
] as const;

export type ValidationCriterion = { name: string; passed: boolean; detail: string };

export type ValidationStageResult = {
  id: number;
  key: string;
  name: string;
  mandatory: boolean;
  status: StageStatus;
  passed: boolean;
  criteria: ValidationCriterion[];
  reasons: string[];
  warnings: string[];
  metrics: Record<string, any>;
  evidence_label: string;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
};

export type ValidationFingerprints = {
  dataset_fingerprint: string;
  strategy_fingerprint: string;
  config_hash: string;
  snapshot: Record<string, any>;
};

export type ValidationRecord = {
  engine_version: string;
  phase: "PHASE_3";
  run_id: string;
  environment: "VALIDATION_ONLY";
  securities_label: string;
  started_at: string;
  completed_at: string;
  strategy: { strategy_id: string; name?: string | null; version: string; engine_strategy: string; params: Record<string, any>; uses_ml: boolean };
  dataset: Record<string, any>;
  fingerprints: ValidationFingerprints;
  config: Record<string, any>;
  stages: ValidationStageResult[];
  stage_summary: Record<string, StageStatus>;
  stages_passed: number;
  stages_failed: number;
  stages_blocked: number;
  decision: FinalDecision;
  decision_reasons: string[];
  paper_trading_eligible: boolean;
  qualified_for_separate_owner_review: boolean;
  live_trading_authorized: false;
  owner_authority_required: true;
  automatic_promotion: false;
  paper: Record<string, any>;
  ml: Record<string, any>;
  regimes: Record<string, any>;
  engine_comparison: Record<string, any>;
  warnings: string[];
  rejection_reasons: string[];
  audit: { at: string; event: string; stage_id?: number; stage?: string; passed?: boolean; decision?: string }[];
  limitations: string[];
};

export type RevalidationInfo = {
  required: boolean;
  triggers: RevalidationTrigger[];
  invalidated_previous_run_ids: string[];
  notes: string[];
};

export type StoredValidationRun = {
  id: string;
  createdAt: string;
  status: string;
  trigger: string;
  strategy_id: string | null;
  strategy_version: string | null;
  decision: FinalDecision | null;
  stages_passed: number;
  live_trading_authorized: false;
  revalidation: RevalidationInfo;
  record: ValidationRecord;
  stages: { id: string; name: string; status: string; validation_status: string | null; error: string | null }[];
};
