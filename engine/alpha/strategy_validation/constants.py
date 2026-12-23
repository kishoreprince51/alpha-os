"""Shared constants for the 13-stage Strategy Validation Pipeline (Phase 3).

SIMULATION / RESEARCH ONLY. Nothing here authorises live trading.
"""
from __future__ import annotations

ENGINE_VERSION = "1.1.0-strategy-validation"

STAGE_STATUSES = (
    "NOT_STARTED", "RUNNING", "PASSED", "FAILED", "BLOCKED", "REQUIRES_REVIEW",
)

DECISIONS = (
    "REJECTED",
    "REQUIRES_REMEDIATION",
    "INSUFFICIENT_EVIDENCE",
    "PAPER_TRADING_ELIGIBLE",
    "PAPER_TRADING_FAILED",
    "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW",
)

STAGES = [
    {"id": 1, "key": "STRATEGY_DEFINITION", "name": "Strategy Definition", "mandatory": True},
    {"id": 2, "key": "SOURCE_AND_DATA_VERIFICATION", "name": "Source and Data Verification", "mandatory": True},
    {"id": 3, "key": "STRATEGY_LOGIC_VERIFICATION", "name": "Strategy Logic Verification", "mandatory": True},
    {"id": 4, "key": "BIAS_AND_LEAKAGE_DETECTION", "name": "Bias and Leakage Detection", "mandatory": True},
    {"id": 5, "key": "HISTORICAL_BACKTESTING", "name": "Historical Backtesting", "mandatory": True},
    {"id": 6, "key": "COST_AND_EXECUTION_MODELLING", "name": "Cost and Execution Modelling", "mandatory": True},
    {"id": 7, "key": "ROBUSTNESS_AND_PARAMETER_SENSITIVITY", "name": "Robustness and Parameter Sensitivity", "mandatory": True},
    {"id": 8, "key": "WALK_FORWARD_AND_OOS_VALIDATION", "name": "Walk-Forward and Out-of-Sample Validation", "mandatory": True},
    {"id": 9, "key": "MARKET_REGIME_TESTING", "name": "Market-Regime Testing", "mandatory": True},
    {"id": 10, "key": "INDEPENDENT_SIMULATION_COMPARISON", "name": "Independent Simulation Comparison", "mandatory": True},
    {"id": 11, "key": "ML_AND_PREDICTION_VALIDATION", "name": "ML and Prediction Validation", "mandatory": True},
    {"id": 12, "key": "PAPER_TRADING_QUALIFICATION", "name": "Paper-Trading Qualification", "mandatory": True},
    {"id": 13, "key": "FINAL_INDEPENDENT_REVIEW", "name": "Final Independent Review and Qualification", "mandatory": True},
]

# Roles whose independent evidence is required by Stage 13. Existing Alpha OS
# committee/agent responsibilities map onto these names; no new agent is created.
REQUIRED_REVIEW_ROLES = (
    "STRATEGY_VALIDATION_PIPELINE",
    "DATA_VERIFICATION",
    "QUANTITATIVE_RESEARCH",
    "ML_VALIDATION",
    "EXECUTION_SIMULATION",
    "RISK_MANAGER",
    "INDEPENDENT_REVIEW",
)

STRATEGY_ENGINES = ("SMA_CROSS", "RSI_REVERSION", "BREAKOUT_20", "SUPERTREND")
SUPPORTED_TIMEFRAMES = ("1D",)

DATA_CLASSIFICATIONS = (
    "VERIFIED_EOD", "VERIFIED_EXCHANGE", "TEST_ONLY", "MOCK", "UNVERIFIED",
)
# Only these permit a strategy to progress to paper-trading qualification.
QUALIFICATION_DATA_CLASSES = ("VERIFIED_EOD", "VERIFIED_EXCHANGE")

REVALIDATION_TRIGGERS = (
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
)

# Default statistical gates. Values may be overridden in a pre-registered
# validation configuration, but never below the hard floors.
DEFAULT_GATES = {
    "min_trades": 20,
    "min_profit_factor": 1.2,
    "max_drawdown_pct": 30.0,
    "min_regime_samples": 10,
    "max_ece": 0.15,
    "min_ml_edge": 0.02,
    "paper_min_observation_days": 60,
    "paper_min_trades": 20,
}
FLOORS = {
    "min_trades": 10,
    "min_profit_factor": 1.0,
    "max_drawdown_pct": 5.0,
    "min_regime_samples": 5,
    "paper_min_observation_days": 30,
    "paper_min_trades": 10,
}

STATUS_COLOR_HINT = {
    "NOT_STARTED": "muted",
    "RUNNING": "amber",
    "PASSED": "emerald",
    "FAILED": "rose",
    "BLOCKED": "amber",
    "REQUIRES_REVIEW": "amber",
}
