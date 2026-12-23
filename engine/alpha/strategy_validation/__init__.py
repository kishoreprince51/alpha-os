"""Alpha OS Phase 3 — unified Strategy Validation Pipeline (13 stages).

RESEARCH / PAPER QUALIFICATION ONLY. Live trading is never authorised here.
"""
from .constants import DECISIONS, ENGINE_VERSION, STAGES, STAGE_STATUSES
from .indicators_audit import run_indicator_audit
from .pipeline import run_strategy_validation

__all__ = [
    "STAGES", "STAGE_STATUSES", "DECISIONS", "ENGINE_VERSION",
    "run_strategy_validation", "run_indicator_audit",
]
