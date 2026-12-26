"""Native QuantDinger strategy execution pipeline.

Orchestrates: discovery → metadata → validation → compilation/adaptation →
backtesting → signal generation → risk checks → paper execution → results.

Preserves Alpha OS native architecture. Does NOT blindly execute upstream
QuantDinger code. Unsupported strategies are clearly marked.
"""
from __future__ import annotations

import hashlib
from typing import Any

from . import EngineError


def validate_strategy(strategy_meta: dict) -> dict:
    """Validate a strategy's metadata for execution readiness."""
    errors = []
    warnings = []
    title = strategy_meta.get("name") or strategy_meta.get("title")
    if not title:
        errors.append("MISSING_TITLE")
    family = strategy_meta.get("family")
    if not family:
        warnings.append("MISSING_FAMILY")
    market = strategy_meta.get("original_market", strategy_meta.get("target_market"))
    needs_adaptation = strategy_meta.get("needs_india_adaptation", True)
    if needs_adaptation:
        warnings.append("NEEDS_INDIA_ADAPTATION")
    if market == "CRYPTO_PERP":
        warnings.append("CRYPTO_ONLY_STRATEGY")
    params = strategy_meta.get("strategy_parameters", {})
    if not params:
        warnings.append("NO_PARAMETERS")
    status = "VALID" if not errors else "INVALID"
    return {
        "status": status,
        "errors": errors,
        "warnings": warnings,
        "executable": status == "VALID" and not needs_adaptation,
        "needs_adaptation": needs_adaptation,
    }


def compile_strategy(strategy_meta: dict, target_market: str = "NSE") -> dict:
    """Compile/adapt a QuantDinger strategy to Alpha OS native format.

    QuantDinger uses Strategy API V2 (handle_data, order_target_percent).
    Alpha OS uses native strategy functions. Compilation produces a
    descriptor, not executable code.
    """
    validation = validate_strategy(strategy_meta)
    if not validation["valid"] if "valid" in validation else validation["status"] != "VALID":
        return {"status": "COMPILATION_BLOCKED", "reason": "validation failed", "errors": validation["errors"]}
    # Determine support level
    family = strategy_meta.get("family", "TREND_FOLLOWING")
    supported_families = {"TREND_FOLLOWING", "MOMENTUM", "BREAKOUT", "MEAN_REVERSION", "VOLATILITY"}
    if family in supported_families:
        support_level = "PARTIALLY_SUPPORTED"
    else:
        support_level = "UNSUPPORTED"
    return {
        "status": "COMPILED_DESCRIPTOR",
        "support_level": support_level,
        "original_family": family,
        "target_market": target_market,
        "compilation_note": "Strategy descriptor created. Full compilation to native Alpha OS requires manual indicator mapping.",
        "executable": False,
        "label": "DESCRIPTOR_ONLY",
    }


def run_backtest(strategy_meta: dict, bars: list[dict], params: dict | None = None) -> dict:
    """Run a backtest on a strategy using Alpha OS native backtester.

    Only works for strategies that have been compiled to native format.
    QuantDinger strategies require manual adaptation first.
    """
    validation = validate_strategy(strategy_meta)
    if validation["status"] != "VALID":
        return {"status": "BLOCKED", "reason": "strategy validation failed", "errors": validation["errors"]}
    # Check if compiled
    compile_status = strategy_meta.get("compiler_status", "NOT_COMPILED")
    if compile_status != "COMPILED":
        return {
            "status": "NOT_COMPILED",
            "reason": "Strategy must be compiled to native format before backtesting.",
            "detail": "QuantDinger strategies use Strategy API V2 (handle_data). Manual adaptation to Alpha OS native strategy functions is required.",
            "label": "BLOCKED",
        }
    return {
        "status": "PENDING_COMPILATION",
        "reason": "Native backtest requires compiled strategy. Use Alpha OS native strategies (SMA_CROSS, RSI_REVERSION, etc.) for backtesting.",
        "label": "BLOCKED",
    }


def generate_signals(strategy_meta: dict, bars: list[dict]) -> dict:
    """Generate signals from a strategy.

    QuantDinger strategies cannot generate signals until compiled.
    """
    return {
        "status": "NOT_IMPLEMENTED",
        "reason": "Signal generation requires compiled native strategy.",
        "label": "BLOCKED",
    }


def risk_check(order: dict, capital_state: dict) -> dict:
    """Run central risk checks on a proposed order."""
    checks = []
    ok = True
    # Basic checks
    if order.get("qty", 0) <= 0:
        checks.append({"name": "POSITIVE_QTY", "ok": False, "detail": "quantity must be positive"})
        ok = False
    else:
        checks.append({"name": "POSITIVE_QTY", "ok": True, "detail": "quantity is positive"})
    if order.get("price", 0) <= 0:
        checks.append({"name": "VALID_PRICE", "ok": False, "detail": "price must be positive"})
        ok = False
    else:
        checks.append({"name": "VALID_PRICE", "ok": True, "detail": "price is valid"})
    available = capital_state.get("available", 0)
    required = order.get("qty", 0) * order.get("price", 0)
    if required > available:
        checks.append({"name": "SUFFICIENT_CAPITAL", "ok": False, "detail": f"requires {required} but only {available} available"})
        ok = False
    else:
        checks.append({"name": "SUFFICIENT_CAPITAL", "ok": True, "detail": "sufficient capital"})
    return {"ok": ok, "checks": checks}


def pipeline_status(strategy_meta: dict) -> dict:
    """Report the full pipeline status for a strategy."""
    validation = validate_strategy(strategy_meta)
    compile_result = compile_strategy(strategy_meta)
    return {
        "strategy_name": strategy_meta.get("name") or strategy_meta.get("title", "unknown"),
        "validation": validation,
        "compilation": compile_result,
        "backtest": "BLOCKED (requires compilation)",
        "signals": "BLOCKED (requires compilation)",
        "risk_check": "READY (central risk engine available)",
        "paper_execution": "READY (paper trading engine available)",
        "overall_status": "DISCOVERED_ONLY" if not validation.get("executable") else "READY_FOR_ADAPTATION",
        "label": "HONEST_STATUS",
    }


def inventory_summary(inv: dict) -> dict:
    """Summarize strategy inventory with accurate status counts."""
    strategies = inv.get("strategies", [])
    total = len(strategies)
    needs_adaptation = sum(1 for s in strategies if s.get("needs_india_adaptation", True))
    crypto_only = sum(1 for s in strategies if s.get("original_market") == "CRYPTO_PERP")
    supported = sum(1 for s in strategies if s.get("family") in {"TREND_FOLLOWING", "MOMENTUM", "BREAKOUT", "MEAN_REVERSION", "VOLATILITY"})
    return {
        "total_discovered": total,
        "needs_india_adaptation": needs_adaptation,
        "crypto_only": crypto_only,
        "potentially_supported": supported,
        "fully_implemented": 0,
        "partially_supported": 0,
        "unsupported": total,
        "tested": 0,
        "status_note": "All strategies are DISCOVERED only. None are compiled, backtested, or executed. Compilation requires manual adaptation from QuantDinger Strategy API V2 to Alpha OS native format.",
        "label": "HONEST_COUNTS",
    }
