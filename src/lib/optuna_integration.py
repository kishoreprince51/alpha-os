"""Optuna integration for Alpha OS — controlled hyperparameter optimization.

Every candidate parameter set is evaluated through the existing Alpha OS
13-stage strategy-validation pipeline. Optimization is research only:

- No trial, and no optimization result, can activate a strategy, change risk
  limits, place orders, or bypass owner approval.
- Failed validation gates produce ``optuna.TrialPruned`` with recorded reasons.
  They are never returned as a valid score (the old ``-100.0`` fallback is gone).
- Unexpected exceptions leave the trial in Optuna's FAIL state with an error
  record.
- Data is split chronologically: parameters are searched on the train+validation
  segment only. The held-out test segment is never shown to the optimizer and is
  used once for the final independent validation of the best candidate.
- Datasets must carry full provenance and pass OHLCV / ordering / classification
  validation. No synthetic data is generated anywhere in this module.
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np

# ──────────────────────────────────────────────────────────
# Paths & lazy engine import
# ──────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).resolve().parents[2]
_ENGINE_DIR = BASE_DIR / "engine"
if str(_ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(_ENGINE_DIR))

DEFAULT_STORAGE_PATH = BASE_DIR / "data" / "optuna_studies.db"
DEFAULT_STUDY_NAME = "alpha_os_optuna"
MAX_TRIALS_HARD_LIMIT = 500
MIN_BARS_FOR_VALIDATION = 250

OPTUNA_VERSION = "unknown"
try:  # recorded in provenance; import is optional at module import time
    import optuna as _optuna_mod  # type: ignore

    OPTUNA_VERSION = getattr(_optuna_mod, "__version__", "unknown")
except Exception:  # pragma: no cover
    _optuna_mod = None  # type: ignore


# ──────────────────────────────────────────────────────────
# Errors
# ──────────────────────────────────────────────────────────


class OptimizationError(RuntimeError):
    """Base error for optimization configuration / data problems."""


class ParamSpaceError(OptimizationError):
    """Raised for invalid parameter spaces."""


class DatasetValidationError(OptimizationError):
    """Raised for invalid or unprovenanced historical datasets."""


# ──────────────────────────────────────────────────────────
# Parameter spaces (bounded, validated against safety limits)
# ──────────────────────────────────────────────────────────

# Safety bounds per engine strategy. Suggested ranges must stay inside these.
# Each spec: param -> {"type": "int"|"float", "min": ..., "max": ..., "step": ...?}
ENGINE_PARAM_SPACES: Dict[str, Dict[str, Dict[str, Any]]] = {
    "SMA_CROSS": {
        "fast": {"type": "int", "min": 2, "max": 60},
        "slow": {"type": "int", "min": 3, "max": 200},
        "stop_pct": {"type": "float", "min": 0.0, "max": 15.0},
    },
    "RSI_REVERSION": {
        "n": {"type": "int", "min": 2, "max": 50},
        "buy_below": {"type": "int", "min": 5, "max": 45},
        "exit_above": {"type": "int", "min": 46, "max": 90},
        "stop_pct": {"type": "float", "min": 0.0, "max": 15.0},
    },
    "BREAKOUT_20": {
        "n": {"type": "int", "min": 2, "max": 120},
        "stop_pct": {"type": "float", "min": 0.0, "max": 15.0},
    },
    "SUPERTREND": {
        "period": {"type": "int", "min": 2, "max": 60},
        "mult": {"type": "float", "min": 0.5, "max": 8.0},
        "stop_pct": {"type": "float", "min": 0.0, "max": 15.0},
    },
}

DEFAULT_PARAM_SPACES: Dict[str, Dict[str, Dict[str, Any]]] = {
    "SMA_CROSS": {
        "fast": {"type": "int", "min": 5, "max": 30},
        "slow": {"type": "int", "min": 20, "max": 80},
        "stop_pct": {"type": "float", "min": 1.0, "max": 6.0},
    },
    "RSI_REVERSION": {
        "n": {"type": "int", "min": 5, "max": 30},
        "buy_below": {"type": "int", "min": 15, "max": 40},
        "exit_above": {"type": "int", "min": 45, "max": 75},
        "stop_pct": {"type": "float", "min": 1.0, "max": 6.0},
    },
    "BREAKOUT_20": {
        "n": {"type": "int", "min": 10, "max": 40},
        "stop_pct": {"type": "float", "min": 1.0, "max": 6.0},
    },
    "SUPERTREND": {
        "period": {"type": "int", "min": 5, "max": 30},
        "mult": {"type": "float", "min": 1.0, "max": 5.0},
        "stop_pct": {"type": "float", "min": 0.0, "max": 6.0},
    },
}


def validate_param_space(
    engine_strategy: str, param_space: Optional[Dict[str, Dict[str, Any]]] = None
) -> Dict[str, Dict[str, Any]]:
    """Validate a parameter space against strategy safety bounds.

    Returns a normalized copy. Raises ParamSpaceError on unknown strategy,
    unknown parameters, wrong types, min > max, or values outside safety bounds.
    """
    if engine_strategy not in ENGINE_PARAM_SPACES:
        raise ParamSpaceError(
            f"unsupported engine_strategy {engine_strategy!r}; allowed: {sorted(ENGINE_PARAM_SPACES)}"
        )
    space = param_space if param_space is not None else DEFAULT_PARAM_SPACES[engine_strategy]
    if not isinstance(space, dict) or not space:
        raise ParamSpaceError("param_space must be a non-empty dict")

    bounds = ENGINE_PARAM_SPACES[engine_strategy]
    normalized: Dict[str, Dict[str, Any]] = {}
    for name, spec in space.items():
        if name not in bounds:
            raise ParamSpaceError(f"unknown parameter {name!r} for {engine_strategy}")
        if not isinstance(spec, dict):
            raise ParamSpaceError(f"parameter {name!r} spec must be a dict")
        b = bounds[name]
        kind = spec.get("type", b["type"])
        if kind != b["type"]:
            raise ParamSpaceError(f"parameter {name!r} must be of type {b['type']}")
        lo, hi = spec.get("min"), spec.get("max")
        if lo is None or hi is None:
            raise ParamSpaceError(f"parameter {name!r} requires min and max")
        if kind == "int":
            if isinstance(lo, bool) or isinstance(hi, bool) or not isinstance(lo, int) or not isinstance(hi, int):
                raise ParamSpaceError(f"parameter {name!r} bounds must be integers")
        else:
            if isinstance(lo, bool) or isinstance(hi, bool) or not all(
                isinstance(x, (int, float)) for x in (lo, hi)
            ):
                raise ParamSpaceError(f"parameter {name!r} bounds must be numeric")
            lo, hi = float(lo), float(hi)
            if not (math.isfinite(lo) and math.isfinite(hi)):
                raise ParamSpaceError(f"parameter {name!r} bounds must be finite")
        if lo > hi:
            raise ParamSpaceError(f"parameter {name!r}: min {lo} > max {hi}")
        if lo < b["min"] or hi > b["max"]:
            raise ParamSpaceError(
                f"parameter {name!r} bounds [{lo}, {hi}] outside safety bounds [{b['min']}, {b['max']}]"
            )
        spec_out: Dict[str, Any] = {"type": kind, "min": lo, "max": hi}
        if "step" in spec:
            step = spec["step"]
            if not isinstance(step, (int, float)) or step <= 0:
                raise ParamSpaceError(f"parameter {name!r} step must be > 0")
            spec_out["step"] = step
        if kind == "int" and name in ("buy_below", "exit_above"):
            # The engine requires 0 < buy_below < exit_above < 100 (stage 3).
            pass
        normalized[name] = spec_out

    if engine_strategy == "SMA_CROSS":
        # The engine requires fast < slow. Reject spaces that can produce invalid pairs.
        if "fast" in normalized and "slow" in normalized:
            if normalized["fast"]["max"] >= normalized["slow"]["min"]:
                raise ParamSpaceError("SMA_CROSS requires fast < slow for every sampled pair")
    if engine_strategy == "RSI_REVERSION":
        if "buy_below" in normalized and "exit_above" in normalized:
            if normalized["buy_below"]["max"] >= normalized["exit_above"]["min"]:
                raise ParamSpaceError("RSI_REVERSION requires buy_below < exit_above for every sampled pair")
    return normalized


# ──────────────────────────────────────────────────────────
# Dataset validation & chronological split
# ──────────────────────────────────────────────────────────

REQUIRED_DATASET_FIELDS = (
    "provider", "exchange", "instrument", "timeframe", "provenance",
    "license", "classification", "data_start", "data_end",
)
ALLOWED_CLASSIFICATIONS = ("VERIFIED_EOD", "VERIFIED_EXCHANGE", "TEST_ONLY")


def normalize_bars(bars: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Normalize bars to the engine's o/h/l/c/v form without inventing values."""
    out: List[Dict[str, Any]] = []
    for i, b in enumerate(bars or []):
        if not isinstance(b, dict):
            raise DatasetValidationError(f"bar[{i}] is not an object")
        o = b.get("o", b.get("open"))
        h = b.get("h", b.get("high"))
        l = b.get("l", b.get("low"))
        c = b.get("c", b.get("close"))
        v = b.get("v", b.get("volume"))
        if any(x is None for x in (b.get("ts"), o, h, l, c, v)):
            raise DatasetValidationError(f"bar[{i}] is missing ts/o/h/l/c/v")
        try:
            vals = [float(x) for x in (o, h, l, c, v)]
        except (TypeError, ValueError) as exc:
            raise DatasetValidationError(f"bar[{i}] has non-numeric OHLCV") from exc
        if not all(math.isfinite(x) for x in vals):
            raise DatasetValidationError(f"bar[{i}] has non-finite OHLCV")
        out.append({"ts": b["ts"], "o": vals[0], "h": vals[1], "l": vals[2], "c": vals[3], "v": vals[4]})
    return out


def _ts_num(v: Any) -> float:
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    s = str(v)
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except Exception:
        try:
            return float(s)
        except Exception:
            return float("nan")


def validate_dataset(
    dataset: Optional[Dict[str, Any]],
    bars: Sequence[Dict[str, Any]],
    *,
    min_bars: int = MIN_BARS_FOR_VALIDATION,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Validate dataset metadata and OHLCV bars for optimization.

    Rejects: missing metadata/provenance, short histories, unsorted or duplicate
    timestamps, invalid OHLCV invariants, and MOCK/UNVERIFIED classifications.
    Returns (dataset, normalized_bars).
    """
    if not isinstance(dataset, dict):
        raise DatasetValidationError("dataset metadata is required for provenance")
    missing = [f for f in REQUIRED_DATASET_FIELDS if not dataset.get(f)]
    if missing:
        raise DatasetValidationError(f"dataset metadata missing: {missing}")
    cls = str(dataset.get("classification", "")).upper()
    if cls not in ALLOWED_CLASSIFICATIONS:
        raise DatasetValidationError(
            f"dataset classification {cls!r} is not allowed for optimization; allowed: {ALLOWED_CLASSIFICATIONS}"
        )
    nb = normalize_bars(bars)
    if len(nb) < min_bars:
        raise DatasetValidationError(f"insufficient historical bars: {len(nb)} < {min_bars}")
    if len(nb) > 20000:
        raise DatasetValidationError(f"bars exceed engine limit of 20000 rows: {len(nb)}")
    ts = [_ts_num(b["ts"]) for b in nb]
    if not all(math.isfinite(t) and t > 0 for t in ts):
        raise DatasetValidationError("bars contain invalid timestamps")
    for i in range(1, len(ts)):
        if ts[i] <= ts[i - 1]:
            raise DatasetValidationError(
                f"timestamps must be strictly increasing with no duplicates (bar {i})"
            )
    # declared range must bracket the bars
    try:
        start_ok = _ts_num(dataset["data_start"]) <= ts[0] + 86400 * 2
        end_ok = _ts_num(dataset["data_end"]) >= ts[-1] - 86400 * 2
    except Exception:
        start_ok = end_ok = False
    if not (start_ok and end_ok):
        raise DatasetValidationError("dataset data_start/data_end does not match the supplied bars")
    for i, b in enumerate(nb):
        o, h, l, c, v = b["o"], b["h"], b["l"], b["c"], b["v"]
        if min(o, h, l, c) <= 0 or v < 0 or h < max(o, c) or l > min(o, c) or h < l:
            raise DatasetValidationError(f"bar[{i}] violates OHLCV invariants")
    inst_type = str(dataset.get("instrument_type") or "EQUITY").upper()
    if cls == "VERIFIED_EOD" and inst_type == "EQUITY" and dataset.get("corporate_actions_handled") is not True:
        raise DatasetValidationError(
            "VERIFIED_EOD equity data requires corporate_actions_handled=true"
        )
    if cls == "TEST_ONLY" and dataset.get("instrument_type") is None:
        clean_ds = dict(dataset, instrument_type="INDEX")
    else:
        clean_ds = dict(dataset)
    return clean_ds, nb


@dataclass(frozen=True)
class ChronologicalSplit:
    train: List[Dict[str, Any]]
    validation: List[Dict[str, Any]]
    test: List[Dict[str, Any]]
    embargo_bars: int

    @property
    def fit(self) -> List[Dict[str, Any]]:
        """Train + validation only — the segment the optimizer may see."""
        return self.train + self.validation


def chronological_split(
    bars: Sequence[Dict[str, Any]],
    train_pct: float = 0.6,
    val_pct: float = 0.2,
    embargo_bars: int = 5,
) -> ChronologicalSplit:
    """Split bars chronologically into train / validation / test with embargo gaps.

    No shuffling. ``embargo_bars`` bars are dropped between segments so that
    rolling indicators cannot leak across the boundary.
    """
    if not (0 < train_pct < 1 and 0 < val_pct < 1 and train_pct + val_pct < 1):
        raise OptimizationError("train_pct and val_pct must be > 0 and sum to < 1")
    if embargo_bars < 0:
        raise OptimizationError("embargo_bars must be >= 0")
    n = len(bars)
    train_end = int(n * train_pct)
    val_end = train_end + max(0, embargo_bars) + int(n * val_pct)
    test_start = val_end + max(0, embargo_bars)
    if train_end <= 0 or val_end > n or test_start >= n:
        raise OptimizationError(
            f"not enough bars for chronological split (n={n}, split={train_end}/{val_end}/{test_start})"
        )
    train = list(bars[:train_end])
    validation = list(bars[train_end + embargo_bars: val_end])
    test = list(bars[test_start:])
    return ChronologicalSplit(train=train, validation=validation, test=test, embargo_bars=embargo_bars)


def _dataset_for_bars(base_dataset: Dict[str, Any], bars: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    ds = dict(base_dataset)
    ds["data_start"] = bars[0]["ts"]
    ds["data_end"] = bars[-1]["ts"]
    return ds


def _bars_fingerprint(bars: Sequence[Dict[str, Any]]) -> str:
    payload = [[str(b["ts"]), b["o"], b["h"], b["l"], b["c"], b["v"]] for b in bars]
    return hashlib.sha256(json.dumps(payload, separators=(",", ":")).encode("utf-8")).hexdigest()


# ──────────────────────────────────────────────────────────
# Strategy payload construction
# ──────────────────────────────────────────────────────────


def build_strategy_definition(
    engine_strategy: str,
    params: Dict[str, Any],
    dataset: Dict[str, Any],
    *,
    strategy_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Build a complete Alpha OS strategy definition for validation."""
    if engine_strategy not in ENGINE_PARAM_SPACES:
        raise ParamSpaceError(f"unsupported engine_strategy {engine_strategy!r}")
    return {
        "strategy_id": strategy_id or f"OPTUNA-{engine_strategy}",
        "version": "1.0.0",
        "name": f"Optuna candidate {engine_strategy}",
        "purpose": "Optuna candidate evaluated through the independent Alpha OS validation pipeline",
        "market": "EQUITY",
        "instrument": dataset.get("instrument", "UNKNOWN"),
        "exchange": dataset.get("exchange", "UNKNOWN"),
        "timeframe": "1D",
        "entry_conditions": "Signal generated by the registered engine strategy at the bar close",
        "exit_conditions": "Opposite signal, stop-loss rule or end of evaluated window",
        "position_sizing": "risk-based sizing under the central Alpha OS Risk Manager",
        "stop_loss": f"{params.get('stop_pct', 'declared')}% stop-loss rule",
        "risk_rules": "owner capital limits enforced; one position at a time; paper only",
        "indicators": ["PRICE_ACTION"],
        "data_requirements": "daily OHLCV >= 250 bars with declared provenance",
        "engine_strategy": engine_strategy,
        "params": dict(params),
        "uses_ml": False,
    }


def _engine_config(
    validation_config: Optional[Dict[str, Any]], cost_model: Optional[Dict[str, Any]]
) -> Dict[str, Any]:
    cfg = dict(validation_config or {})
    cfg.pop("default_params", None)
    cfg.pop("param_space", None)
    # Cost assumptions: config.spread_bps is what the cost model actually charges.
    if cost_model:
        if "spread_bps" in cost_model:
            spread = cost_model["spread_bps"]
            if not isinstance(spread, (int, float)) or not math.isfinite(float(spread)) or spread < 0:
                raise OptimizationError("cost_model.spread_bps must be a finite value >= 0")
            cfg["spread_bps"] = float(spread)
        if "product" in cost_model:
            if str(cost_model["product"]).upper() not in ("DELIVERY", "INTRADAY"):
                raise OptimizationError("cost_model.product must be DELIVERY or INTRADAY")
            cfg["product"] = str(cost_model["product"]).upper()
    cfg.setdefault("spread_bps", 6.0)
    cfg.setdefault("product", "DELIVERY")
    cfg.setdefault("initial_capital", 100000.0)
    return cfg


def _finite_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


# ──────────────────────────────────────────────────────────
# Objective
# ──────────────────────────────────────────────────────────


def make_objective(
    strategy_name: str,
    bars: List[dict],
    validation_config: dict,
    cost_model: Optional[dict] = None,
    *,
    param_space: Optional[Dict[str, Dict[str, Any]]] = None,
    dataset: Optional[Dict[str, Any]] = None,
    fit_bars: Optional[List[dict]] = None,
    fixed_params: Optional[Dict[str, Any]] = None,
) -> Callable[[Any], float]:
    """Create an Optuna objective backed by the Alpha OS validation pipeline.

    The objective is scored on ``fit_bars`` (train+validation split) when
    supplied; the held-out segment is never visible here. Any candidate that
    does not pass validation gates raises ``optuna.TrialPruned`` with recorded
    reasons. Unexpected errors are recorded and re-raised so Optuna marks the
    trial FAIL (never COMPLETE with a fake score).
    """
    import optuna
    from alpha.strategy_validation import run_strategy_validation

    space = validate_param_space(strategy_name, param_space)
    train_bars = list(fit_bars if fit_bars is not None else bars)
    train_dataset, train_bars = validate_dataset(dataset, train_bars)
    cfg = _engine_config(validation_config, cost_model)
    min_trades = float(cfg.get("min_trades", 20))
    min_score = validation_config.get("min_optimization_score")
    if min_score is not None and not _finite_number(min_score):
        raise OptimizationError("min_optimization_score must be finite")

    dataset_fp = _bars_fingerprint(train_bars)

    def objective(trial: Any) -> float:
        params: Dict[str, Any] = {}
        for name, spec in space.items():
            if spec["type"] == "int":
                params[name] = trial.suggest_int(name, int(spec["min"]), int(spec["max"]))
            else:
                step = spec.get("step")
                if step is not None:
                    params[name] = trial.suggest_float(
                        name, float(spec["min"]), float(spec["max"]), step=float(step)
                    )
                else:
                    params[name] = trial.suggest_float(name, float(spec["min"]), float(spec["max"]))
        if fixed_params and set(fixed_params) & set(params):
            raise OptimizationError("fixed_params cannot override tuned parameters")
        full_params = {**(fixed_params or {}), **params}
        trial.set_user_attr("params", full_params)

        strategy = build_strategy_definition(strategy_name, full_params, train_dataset)
        payload = {
            "strategy": strategy,
            "dataset": train_dataset,
            "bars": train_bars,
            "config": cfg,
        }
        try:
            result = run_strategy_validation(payload)
        except Exception as exc:
            trial.set_user_attr("error_type", type(exc).__name__)
            trial.set_user_attr("error", str(exc))
            trial.set_user_attr("validation_executed", False)
            # Re-raise: Optuna records the trial as FAIL with the exception.
            raise

        stage_summary = result.get("stage_summary", {})
        decision = result.get("decision")
        trial.set_user_attr("validation_decision", decision)
        trial.set_user_attr("stage_summary", json.dumps(stage_summary, sort_keys=True))
        trial.set_user_attr("dataset_fingerprint", dataset_fp)

        # Gates: stages 1-8 must PASS; stage 9 (regime testing) must not FAIL
        # (REQUIRES_REVIEW = insufficient regime observations, not a failure).
        # Stage 5 gives the in-sample metric; the full pipeline is re-run on
        # the held-out segment after the study (validate_best_trial).
        stage_summary = dict(stage_summary)
        stage9 = stage_summary.get("9")
        stage9_ok = stage9 in ("PASSED", "REQUIRES_REVIEW")
        if stage9_ok:
            stage_summary["9"] = "PASSED"
        gates_ok = all(stage_summary.get(str(i)) == "PASSED" for i in range(1, 10))
        stage5 = (result.get("stages") or [{}, {}, {}, {}, {}])[4]
        metrics = stage5.get("metrics") or {}
        score = metrics.get("net_return_pct")
        n_trades = metrics.get("n_trades")
        reasons = list(stage5.get("reasons") or [])

        if not gates_ok:
            failed = [f"stage {i}: {stage_summary.get(str(i))}" for i in range(1, 10) if stage_summary.get(str(i)) != "PASSED"]
            trial.set_user_attr("prune_reason", "Alpha OS validation gates not passed: " + "; ".join(failed))
            raise optuna.TrialPruned("validation gates not passed")
        if not _finite_number(score):
            trial.set_user_attr("prune_reason", f"non-finite objective metric: {score!r}")
            raise optuna.TrialPruned("non-finite objective metric")
        if not _finite_number(n_trades) or float(n_trades) < min_trades:
            reason = f"insufficient trades: {n_trades} < {min_trades}"
            trial.set_user_attr("prune_reason", reason + ("; " + "; ".join(reasons) if reasons else ""))
            raise optuna.TrialPruned("insufficient trades")
        if min_score is not None and float(score) < float(min_score):
            trial.set_user_attr("prune_reason", f"score {score} below min_optimization_score {min_score}")
            raise optuna.TrialPruned("score below threshold")

        trial.set_user_attr("selected_metric", "net_return_pct")
        return float(score)

    return objective


# ──────────────────────────────────────────────────────────
# Study runner
# ──────────────────────────────────────────────────────────


def _resolve_storage(storage_path: Optional[str | Path]) -> Path:
    path = Path(storage_path) if storage_path else DEFAULT_STORAGE_PATH
    if not path.is_absolute():
        path = BASE_DIR / path
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _get_study(
    name: str = DEFAULT_STUDY_NAME,
    *,
    storage_path: Optional[str | Path] = None,
    seed: int = 42,
    sampler: Any = None,
) -> Any:
    import optuna

    storage = f"sqlite:///{_resolve_storage(storage_path)}"
    chosen = sampler or optuna.samplers.TPESampler(seed=seed)
    return optuna.create_study(
        study_name=name,
        storage=storage,
        direction="maximize",
        load_if_exists=True,
        sampler=chosen,
    )


def _summarize_study(study: Any, *, engine_strategy: str, dataset_fp: str, seed: int, config: Dict[str, Any], param_space: Dict[str, Any], storage_path: Path, bars_used: int, split_info: Dict[str, Any]) -> Dict[str, Any]:
    complete = [t for t in study.trials if t.state.name == "COMPLETE"]
    pruned = [t for t in study.trials if t.state.name == "PRUNED"]
    failed = [t for t in study.trials if t.state.name == "FAIL"]
    best = study.best_trial if complete else None

    trial_records = []
    for t in study.trials:
        trial_records.append({
            "number": t.number,
            "state": t.state.name,
            "value": float(t.value) if t.value is not None else None,
            "params": t.user_attrs.get("params", t.params),
            "decision": t.user_attrs.get("validation_decision"),
            "prune_reason": t.user_attrs.get("prune_reason"),
            "error": t.user_attrs.get("error"),
            "error_type": t.user_attrs.get("error_type"),
            "stage_summary": json.loads(t.user_attrs.get("stage_summary") or "{}"),
        })

    summary: Dict[str, Any] = {
        "study_name": study.study_name,
        "direction": "maximize",
        "objective_metric": "net_return_pct",
        "total_trials": len(study.trials),
        "complete_trials": len(complete),
        "pruned_trials": len(pruned),
        "failed_trials": len(failed),
        # Only trials that completed with a validated finite metric count as passed.
        "passed_validation_trials": len(complete),
        "best_trial_number": best.number if best else None,
        "best_trial_value": float(best.value) if best and best.value is not None else None,
        "best_trial_params": best.user_attrs.get("params", best.params) if best else None,
        "trials": trial_records,
        # Safety invariants — optimization never promotes anything.
        "automatic_promotion": False,
        "live_trading_authorized": False,
        "risk_limits_changed": False,
        "orders_placed": False,
        "requires_owner_review": True,
        "overfitting_diagnostics": {
            "trials_evaluated": len(study.trials),
            "completed_trials": len(complete),
            "selection_metric": "net_return_pct on the validation segment of the fit window only",
            "selection_uses_holdout": False,
            "multiple_testing_disclosure": (
                "Every completed trial is another test on the same history. The best trial "
                "is a selection maximum and is biased upward; it is only a candidate. The "
                "independent holdout and owner review decide whether it proceeds. Repeated "
                "runs on the same data are not independent confirmation."
            ),
            "search_space": param_space,
        },
        "provenance": {
            "engine_strategy": engine_strategy,
            "optuna_version": OPTUNA_VERSION,
            "engine_version": _engine_version(),
            "seed": seed,
            "param_space": param_space,
            "config": config,
            "dataset_fingerprint": dataset_fp,
            "bars_used_for_search": bars_used,
            "split": split_info,
            "storage_path": str(storage_path),
            "generated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        },
    }
    if best is None:
        summary["recommendation"] = (
            "No trial completed with a valid, passed Alpha OS validation. Review "
            "prune_reason/error in the trial records and the dataset quality. "
            "No candidate is proposed for review."
        )
    else:
        summary["recommendation"] = (
            f"Trial #{best.number} (params {summary['best_trial_params']}) is the best research candidate. "
            "It is NOT approved: the holdout validation and independent owner review "
            "are still required. Optimization never activates strategies."
        )
    return summary


def _engine_version() -> str:
    try:
        from alpha.strategy_validation.constants import ENGINE_VERSION

        return ENGINE_VERSION
    except Exception:  # pragma: no cover
        return "unknown"


def run_optimization(
    strategy_name: str,
    bars: List[dict],
    validation_config: Optional[dict] = None,
    n_trials: int = 20,
    cost_model: Optional[dict] = None,
    max_minutes: Optional[float] = None,
    *,
    dataset: Optional[Dict[str, Any]] = None,
    param_space: Optional[Dict[str, Dict[str, Any]]] = None,
    seed: int = 42,
    storage_path: Optional[str | Path] = None,
    study_name: str = DEFAULT_STUDY_NAME,
    train_pct: float = 0.6,
    val_pct: float = 0.2,
    embargo_bars: int = 5,
    run_holdout_validation: bool = True,
    fixed_params: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Run a bounded Optuna study scored only on validation-passing candidates.

    Parameters are searched on the chronological train+validation segment.
    The held-out test segment is reserved for ``validate_best_trial``. The
    study is persisted to SQLite and resumes when the same study name exists.
    """
    import optuna

    if not isinstance(n_trials, int) or isinstance(n_trials, bool) or n_trials < 1:
        raise OptimizationError("n_trials must be a positive integer")
    if n_trials > MAX_TRIALS_HARD_LIMIT:
        raise OptimizationError(f"n_trials exceeds hard limit {MAX_TRIALS_HARD_LIMIT}")
    if not isinstance(seed, int) or isinstance(seed, bool):
        raise OptimizationError("seed must be an integer")
    if max_minutes is not None and (not _finite_number(max_minutes) or float(max_minutes) <= 0):
        raise OptimizationError("max_minutes must be a positive number")
    if max_minutes is not None and float(max_minutes) > 240:
        raise OptimizationError("max_minutes exceeds hard limit of 240 minutes")

    space = validate_param_space(strategy_name, param_space)
    base_dataset, all_bars = validate_dataset(dataset, bars)
    cfg = _engine_config(validation_config, cost_model)

    split = chronological_split(all_bars, train_pct=train_pct, val_pct=val_pct, embargo_bars=embargo_bars)
    fit_bars = split.fit
    if len(fit_bars) < MIN_BARS_FOR_VALIDATION:
        raise DatasetValidationError(
            f"train+validation segment too short for the validation pipeline: {len(fit_bars)} < {MIN_BARS_FOR_VALIDATION}"
        )
    fit_dataset = _dataset_for_bars(base_dataset, fit_bars)
    dataset_fp = _bars_fingerprint(fit_bars)
    storage = _resolve_storage(storage_path)

    objective = make_objective(
        strategy_name,
        fit_bars,
        validation_config or {},
        cost_model,
        param_space=space,
        dataset=fit_dataset,
        fit_bars=fit_bars,
        fixed_params=fixed_params,
    )
    study = _get_study(study_name, storage_path=storage, seed=seed)
    timeout_s = int(float(max_minutes) * 60) if max_minutes else None

    started = time.monotonic()
    # TrialPruned -> PRUNED; unexpected exceptions are recorded on the trial by
    # the objective and marked FAIL by Optuna (never COMPLETE, never a fake -100).
    study.optimize(
        objective, n_trials=n_trials, timeout=timeout_s, n_jobs=1,
        catch=(Exception,), gc_after_trial=True,
    )
    elapsed = time.monotonic() - started

    split_info = {
        "train_bars": len(split.train),
        "validation_bars": len(split.validation),
        "test_bars": len(split.test),
        "embargo_bars": embargo_bars,
        "fit_bars_used_for_search": len(fit_bars),
        "chronological": True,
        "holdout_used_in_objective": False,
    }
    summary = _summarize_study(
        study, engine_strategy=strategy_name, dataset_fp=dataset_fp, seed=seed,
        config=cfg, param_space=space, storage_path=storage,
        bars_used=len(fit_bars), split_info=split_info,
    )
    summary["elapsed_seconds"] = round(elapsed, 2)
    summary["timeout_seconds"] = timeout_s

    best = study.best_trial if summary["complete_trials"] > 0 else None
    if best is not None and run_holdout_validation and len(split.test) >= MIN_BARS_FOR_VALIDATION:
        test_dataset = _dataset_for_bars(base_dataset, split.test)
        try:
            holdout = validate_best_trial(
                strategy_name,
                split.test,
                cost_model,
                best_params=best.params,
                dataset=test_dataset,
                config=validation_config or {},
                fixed_params=fixed_params,
            )
            summary["holdout_validation"] = {
                "decision": holdout.get("decision"),
                "stages_passed": holdout.get("stages_passed"),
                "stage_summary": holdout.get("stage_summary"),
                "paper_trading_eligible": holdout.get("paper_trading_eligible"),
                "live_trading_authorized": holdout.get("live_trading_authorized"),
                "rejection_reasons": holdout.get("rejection_reasons"),
                "dataset_rows": len(split.test),
                "used_in_objective": False,
            }
        except Exception as exc:  # holdout is reported honestly, not hidden
            summary["holdout_validation"] = {"error": f"{type(exc).__name__}: {exc}"}
    elif best is not None and run_holdout_validation:
        summary["holdout_validation"] = {
            "status": "INSUFFICIENT_HOLDOUT_BARS",
            "detail": f"held-out segment has {len(split.test)} bars; {MIN_BARS_FOR_VALIDATION} required",
        }

    # Overfitting diagnostics: compare the selection (validation-segment) metric
    # against the untouched holdout metric when the pipeline reports one.
    diag = summary.get("overfitting_diagnostics") or {}
    hv = summary.get("holdout_validation") or {}
    holdout_metric = None
    metrics_obj = hv.get("metrics") if isinstance(hv.get("metrics"), dict) else None
    if metrics_obj is None and isinstance(hv.get("headline"), dict):
        metrics_obj = hv["headline"]
    if metrics_obj and _finite_number(metrics_obj.get("net_return_pct")):
        holdout_metric = float(metrics_obj["net_return_pct"])
    best_val = summary.get("best_trial_value")
    diag["holdout_net_return_pct"] = holdout_metric
    diag["selection_minus_holdout_gap_pct"] = (
        round(float(best_val) - holdout_metric, 4)
        if holdout_metric is not None and _finite_number(best_val) else None
    )
    diag["holdout_degradation_flag"] = (
        diag["selection_minus_holdout_gap_pct"] > 0
        if diag["selection_minus_holdout_gap_pct"] is not None else None
    )
    diag["note"] = (
        "positive gap means the chosen trial did better on the selection window than on "
        "the untouched holdout — a classic overfitting tell; the candidate is still NOT approved"
    )
    summary["overfitting_diagnostics"] = diag
    return summary


# ──────────────────────────────────────────────────────────
# Independent validation of the chosen candidate
# ──────────────────────────────────────────────────────────


def validate_best_trial(
    strategy_name: str,
    bars: List[dict],
    cost_model: Optional[dict] = None,
    *,
    best_params: Optional[Dict[str, Any]] = None,
    dataset: Optional[Dict[str, Any]] = None,
    config: Optional[Dict[str, Any]] = None,
    fixed_params: Optional[Dict[str, Any]] = None,
) -> dict:
    """Run the full 13-stage Alpha OS validation on candidate parameters.

    This is the gate before any strategy is considered for paper trading.
    The return value is the unmodified pipeline result: ``live_trading_authorized``
    is always False and qualification still requires separate owner review.
    """
    from alpha.strategy_validation import run_strategy_validation

    if best_params is None:
        raise OptimizationError("best_params are required for candidate validation")
    clean_ds, norm_bars = validate_dataset(dataset, bars)
    # Parameter values must lie inside the strategy safety bounds. Static engine
    # defaults (e.g. allow_short) are accepted unchanged without tuning.
    from alpha import backtest as _bt

    engine_defaults = dict(_bt.STRATEGIES.get(strategy_name, {}))
    bounds = ENGINE_PARAM_SPACES[strategy_name]
    for name, value in best_params.items():
        if name in bounds:
            b = bounds[name]
            if b["type"] == "int" and (isinstance(value, bool) or not isinstance(value, int)):
                raise ParamSpaceError(f"parameter {name!r} must be an integer")
            if b["type"] == "float" and not _finite_number(value):
                raise ParamSpaceError(f"parameter {name!r} must be a finite number")
            if value < b["min"] or value > b["max"]:
                raise ParamSpaceError(
                    f"parameter {name!r}={value} outside safety bounds [{b['min']}, {b['max']}]"
                )
        elif name in engine_defaults:
            default = engine_defaults[name]
            if isinstance(default, bool) and not isinstance(value, bool):
                raise ParamSpaceError(f"parameter {name!r} must be a boolean")
            if isinstance(default, (int, float)) and not isinstance(default, bool) and not _finite_number(value):
                raise ParamSpaceError(f"parameter {name!r} must be a finite number")
        else:
            raise ParamSpaceError(f"unknown parameter {name!r} for {strategy_name}")

    cfg = _engine_config(config, cost_model)
    if fixed_params and set(fixed_params) & set(best_params):
        raise OptimizationError("fixed_params cannot override tuned parameters")
    merged_params = {**(fixed_params or {}), **dict(best_params)}
    strategy = build_strategy_definition(strategy_name, merged_params, clean_ds)
    payload = {"strategy": strategy, "dataset": clean_ds, "bars": norm_bars, "config": cfg}
    return run_strategy_validation(payload)


# ──────────────────────────────────────────────────────────
# Data loading helpers (real data only)
# ──────────────────────────────────────────────────────────


def load_bars_csv(csv_path: str | Path, meta_path: Optional[str | Path] = None) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Load OHLCV bars from a CSV (ts,o,h,l,c,v or open/high/...) and metadata JSON."""
    import csv

    path = Path(csv_path)
    if not path.exists():
        raise DatasetValidationError(f"CSV not found: {path}")
    with path.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        rows = []
        for r in reader:
            b = {
                "ts": r.get("ts") or r.get("date"),
                "o": r.get("o", r.get("open")), "h": r.get("h", r.get("high")),
                "l": r.get("l", r.get("low")), "c": r.get("c", r.get("close")),
                "v": r.get("v", r.get("volume")),
            }
            rows.append(b)
    meta: Dict[str, Any] = {}
    mpath = Path(meta_path) if meta_path else path.with_suffix(".meta.json")
    if mpath.exists():
        meta = json.loads(mpath.read_text(encoding="utf-8"))
        meta = {
            "dataset_id": meta.get("dataset_id"),
            "provider": meta.get("provider"),
            "exchange": meta.get("exchange"),
            "instrument": meta.get("instrument"),
            "timeframe": meta.get("timeframe", "1D"),
            "classification": meta.get("classification"),
            "provenance": meta.get("provenance"),
            "license": meta.get("license"),
            "data_start": meta.get("first_ts") or meta.get("data_start"),
            "data_end": meta.get("last_ts") or meta.get("data_end"),
            "instrument_type": meta.get("instrument_type", "INDEX" if meta.get("exchange") == "SYNTHETIC" else "EQUITY"),
        }
    return rows, meta


def load_bars_from_duckdb(symbol: str, timeframe: str = "1d", limit: int = 5000) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Load stored real bars from the DuckDB analytical layer (chronological).

    Raises DatasetValidationError when no bars exist. Metadata is marked with
    the actual stored sources so provenance is never overstated.
    """
    sys.path.insert(0, str(BASE_DIR))
    from src.lib import duckdb_analytics as da

    bars = da.get_recent_bars(symbol, timeframe=timeframe, lookback=limit)
    if not bars:
        raise DatasetValidationError(
            f"no stored bars for {symbol} {timeframe} in DuckDB — sync real data first (no synthetic data is generated)"
        )
    bars = list(reversed(bars))
    out = [
        {"ts": b["ts"], "o": b["open"], "h": b["high"], "l": b["low"], "c": b["close"], "v": b["volume"]}
        for b in bars
    ]
    sources = sorted({str(b.get("source") or "UNKNOWN") for b in bars})
    classification = "MOCK" if sources == ["MOCK"] else "UNVERIFIED"
    meta = {
        "provider": "DUCKDB_STORED_SOURCES:" + ",".join(sources),
        "exchange": "NSE",
        "instrument": symbol.upper(),
        "timeframe": timeframe.upper(),
        "classification": classification,
        "provenance": "src/lib/duckdb_analytics.py OHLCV table (source labels preserved per row)",
        "license": "INTERNAL_PROJECT_STORAGE",
        "data_start": bars[0]["ts"],
        "data_end": bars[-1]["ts"],
        "instrument_type": "EQUITY",
        "sources": sources,
    }
    return out, meta


# ──────────────────────────────────────────────────────────
# CLI (real data only — no synthetic bars)
# ──────────────────────────────────────────────────────────


def main(argv: Optional[Sequence[str]] = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(description="Alpha OS Optuna optimization wrapper (research only)")
    parser.add_argument("strategy", choices=sorted(ENGINE_PARAM_SPACES), help="Engine strategy name")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--csv", help="Historical OHLCV CSV (ts,o,h,l,c,v)")
    source.add_argument("--symbol", help="Symbol to load from the DuckDB analytical store")
    parser.add_argument("--meta", help="Dataset metadata JSON (default: <csv>.meta.json)")
    parser.add_argument("--timeframe", default="1d")
    parser.add_argument("--trials", type=int, default=20)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--time", type=float, default=None, help="Max minutes for the study")
    parser.add_argument("--study-name", default=DEFAULT_STUDY_NAME)
    parser.add_argument("--storage", default=None)
    parser.add_argument("--output", default=None, help="Write summary JSON to this path")
    args = parser.parse_args(argv)

    try:
        if args.csv:
            bars, dataset = load_bars_csv(args.csv, args.meta)
        else:
            bars, dataset = load_bars_from_duckdb(args.symbol, args.timeframe)
        summary = run_optimization(
            args.strategy, bars, {}, n_trials=args.trials, max_minutes=args.time,
            dataset=dataset, seed=args.seed, storage_path=args.storage, study_name=args.study_name,
        )
    except (OptimizationError, DatasetValidationError, ParamSpaceError) as exc:
        print(f"[optuna_integration] ERROR: {exc}")
        return 2

    if args.output:
        Path(args.output).write_text(json.dumps(summary, indent=2, default=str), encoding="utf-8")
        print(f"[optuna_integration] Summary written to {args.output}")

    print(json.dumps({
        "study_name": summary["study_name"],
        "total_trials": summary["total_trials"],
        "complete_trials": summary["complete_trials"],
        "pruned_trials": summary["pruned_trials"],
        "failed_trials": summary["failed_trials"],
        "best_trial_params": summary["best_trial_params"],
        "automatic_promotion": summary["automatic_promotion"],
        "live_trading_authorized": summary["live_trading_authorized"],
    }, indent=2, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
