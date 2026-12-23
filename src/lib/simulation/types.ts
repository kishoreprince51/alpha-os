/** Shared contracts for the Alpha OS — NautilusTrader simulation boundary.
 *  SIMULATION_ONLY: nothing in this module can touch capital, OMS, risk or broker state. */

export const SIMULATION_LABEL = "SIMULATION — NOT LIVE TRADING";
export const SIMULATION_ENVIRONMENT = "SIMULATION_ONLY" as const;
export const NAUTILUS_ENGINE = "nautilus_trader" as const;
export const NAUTILUS_VERSION = "2.0.0rc11" as const;
export const SIMULATION_SCHEMA_VERSION = "2b.1" as const;
/** Hard ceiling for a single simulation; the owner-approved budget may be lower, never higher. */
export const MAX_SIMULATION_BUDGET_INR = 100_000;

export type SimulationState =
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "REJECTED"
  | "CANCELLED"
  | "INVALID_RESULT";

export const TERMINAL_STATES: SimulationState[] = [
  "COMPLETED",
  "FAILED",
  "REJECTED",
  "CANCELLED",
  "INVALID_RESULT",
];

export interface SimulationDataset {
  dataset_id: string;
  path: string; // relative to experiments/nautilus_poc, must stay inside fixtures/
  source: string;
  provenance: string;
  exchange: string;
  instrument: string;
  instrument_type: string;
  frequency: string;
  start: string;
  end: string;
  classification: string;
  rows?: number;
}

export interface SimulationJob {
  job_id: string;
  strategy_id: string;
  strategy_version: string;
  engine: string;
  engine_version: string;
  dataset: SimulationDataset;
  strategy: { type: string; params: Record<string, unknown> };
  initial_capital: number;
  currency: string;
  owner_approved_budget: number;
  position_sizing: { mode: string; quantity: number };
  costs: { fee_model: string; fee_per_fill: number };
  slippage: { model: string; bps?: number };
  execution: { model: string };
  risk: { snapshot: Record<string, unknown> };
  config_hash: string;
  environment: string;
}

export interface SimulationValidationResult {
  state: "COMPLETED" | "INVALID_RESULT" | "REJECTED";
  valid: boolean;
  errors: string[];
  warnings: string[];
  checks: { name: string; passed: boolean; detail?: string }[];
}

export interface SimulationSubmissionResult {
  state: SimulationState;
  jobId: string;
  idempotentReplay?: boolean;
  result?: Record<string, any> | null;
  validation?: SimulationValidationResult | null;
  errors: string[];
  durationMs?: number;
}
