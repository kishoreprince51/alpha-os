"""Senior Trader Decision Engine — structured trade decision system.

Central decision flow:
  MARKET ANALYSIS → SETUP DETECTION → TRADE PLAN → RISK CALCULATION →
  EXECUTION VALIDATION → ORDER → POSITION MANAGEMENT → EXIT → TRADE REVIEW

Every function is pure (dict in / dict out), deterministic (time injected,
seeded randomness only), and produces structured evidence. This package never
touches the network or a broker — the TS lifecycle engine owns state, this
package owns the *decision mathematics*.

Vocabulary (stable codes used across CLI/API/UI):
  verdict      : TRADE_AUTHORIZED | NO_TRADE | REVIEW_REQUIRED
  direction    : LONG | SHORT
  side         : BUY | SELL (order side)
  states       : PASS | FAIL | WARNING | NOT_APPLICABLE (checklist)
  entry methods: BREAKOUT | BREAKOUT_RETEST | PULLBACK | SR_REJECTION |
                 TREND_CONTINUATION | MEAN_REVERSION | VWAP_RECLAIM |
                 VWAP_REJECTION | MOMENTUM_CONTINUATION | RANGE_TRADING |
                 VOLATILITY_EXPANSION
  stop methods : FIXED_PCT | FIXED_PRICE | ATR | SWING | SR | STRUCTURE |
                 CHANDELIER | VOL_ADJUSTED | TRAILING | TIME | DISASTER
"""
from alpha.trade_decision.market_context import build_context
from alpha.trade_decision.market_regime import assess_regime
from alpha.trade_decision.setup_analyzer import analyze_setups
from alpha.trade_decision.entry_planner import plan_entry
from alpha.trade_decision.stop_loss_engine import (
    compute_initial_stop, validate_stop, evaluate_stop_change, stop_management_plan,
)
from alpha.trade_decision.target_engine import compute_targets, plan_partials
from alpha.trade_decision.position_sizer import size_position
from alpha.trade_decision.rr_expectancy import trade_rr, strategy_expectancy
from alpha.trade_decision.liquidity_analyzer import analyze_liquidity
from alpha.trade_decision.portfolio_exposure import exposure_report, check_new_trade
from alpha.trade_decision.execution_planner import build_execution_plan
from alpha.trade_decision.trade_manager import next_management_action
from alpha.trade_decision.exit_engine import evaluate_exit
from alpha.trade_decision.decision_validator import run_checklist
from alpha.trade_decision.trade_review import review_trade
from alpha.trade_decision.senior_trader import (evaluate_trade_request, manage_position_request,
                                                post_trade_review_request)
from alpha.trade_decision import fno_strategy

__all__ = [
    "build_context", "assess_regime", "analyze_setups", "plan_entry",
    "compute_initial_stop", "validate_stop", "evaluate_stop_change", "stop_management_plan",
    "compute_targets", "plan_partials", "size_position", "trade_rr", "strategy_expectancy",
    "analyze_liquidity", "exposure_report", "check_new_trade", "build_execution_plan",
    "next_management_action", "evaluate_exit", "run_checklist", "review_trade",
    "evaluate_trade_request", "manage_position_request", "fno_strategy",
]

ENTRY_METHODS = [
    "BREAKOUT", "BREAKOUT_RETEST", "PULLBACK", "SR_REJECTION", "TREND_CONTINUATION",
    "MEAN_REVERSION", "VWAP_RECLAIM", "VWAP_REJECTION", "MOMENTUM_CONTINUATION",
    "RANGE_TRADING", "VOLATILITY_EXPANSION",
]
STOP_METHODS = [
    "FIXED_PCT", "FIXED_PRICE", "ATR", "SWING", "SR", "STRUCTURE", "CHANDELIER",
    "VOL_ADJUSTED", "TRAILING", "TIME", "DISASTER",
]
NO_TRADE_REASONS = [
    "DATA_STALE", "DATA_MISSING", "MARKET_CLOSED", "LIQUIDITY_INSUFFICIENT",
    "SPREAD_EXCEEDS_LIMIT", "STOP_NOT_CALCULABLE", "RR_UNACCEPTABLE",
    "SETUP_INVALID", "REGIME_INCOMPATIBLE", "EVENT_RISK", "DAILY_BUDGET_EXHAUSTED",
    "PORTFOLIO_EXPOSURE", "EXECUTION_DISCONNECTED", "INVALID_QTY_OR_MARGIN",
    "ENTITLEMENT_MISSING", "CHECKLIST_CRITICAL_FAIL", "NO_VALID_SETUP",
]
