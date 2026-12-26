"""QuantDinger Strategy API V2 → Alpha OS native adapter.

Provides a controlled runtime that executes QuantDinger strategy source code
(initialize + handle_data) against Alpha OS market data, capturing
order_target_percent calls as signals.

This is NOT a blind import. The adapter:
  - provides the API V2 runtime functions (get_history, get_position,
    order_target_percent, context) in a controlled namespace
  - captures order intents as structured signals
  - validates strategy compatibility
  - translates signals to Alpha OS format
  - records provenance and version

QuantDinger Strategy API V2 reference (from vendor/quantdinger):
  - initialize(context): setup universe, benchmark, frequency, warmup, metadata
  - handle_data(context, data): main strategy logic, called per bar
  - context.params: dict of strategy parameters
  - get_history(n, freq, field, symbol): historical data access
  - get_position(symbol): current position
  - order_target_percent(symbol, pct, reason): order intent
"""
from __future__ import annotations

import math
import types
from typing import Any, Callable

try:
    import pandas as pd
    _HAS_PANDAS = True
except ImportError:
    _HAS_PANDAS = False

from alpha import EngineError


# ── API V2 Compatibility Matrix ──────────────────────────────────────────────

API_V2_SUPPORTED = {
    "initialize": "SUPPORTED",
    "handle_data": "SUPPORTED",
    "context.params": "SUPPORTED",
    "context.set_universe": "SUPPORTED",
    "context.set_benchmark": "SUPPORTED",
    "context.subscribe": "SUPPORTED",
    "context.set_warmup": "SUPPORTED",
    "context.set_metadata": "SUPPORTED",
    "context.allow_leverage": "SUPPORTED",
    "get_history": "SUPPORTED (bars as list of dicts)",
    "get_position": "SUPPORTED",
    "order_target_percent": "SUPPORTED (captured as signal)",
    "order_target": "NOT_SUPPORTED (use order_target_percent)",
    "order": "NOT_SUPPORTED",
    "place_order": "NOT_SUPPORTED",
}

API_V2_UNSUPPORTED = [
    "order_target (absolute quantity) — use order_target_percent",
    "order / place_order (raw order) — not supported in Alpha OS adapter",
    "real-time streaming data — Alpha OS uses bar-based evaluation",
    "multi-asset portfolio rebalancing — single-symbol focus",
    "leverage > 1 — Alpha OS paper trading uses 1x",
]


class QDContext:
    """Controlled context object provided to QuantDinger strategies."""

    def __init__(self, params: dict | None = None):
        self.params = params or {}
        self.universe: list[str] = []
        self.benchmark: str | None = None
        self.frequency: str = "1d"
        self.warmup: int = 0
        self.metadata: dict = {}
        self.max_leverage: float = 1.0
        self._orders: list[dict] = []

    def set_universe(self, symbols):
        self.universe = list(symbols) if symbols else []

    def set_benchmark(self, symbol):
        self.benchmark = symbol

    def subscribe(self, frequency="1d", fields=None):
        self.frequency = frequency

    def set_warmup(self, n):
        self.warmup = int(n) if n else 0

    def set_metadata(self, **kwargs):
        self.metadata.update(kwargs)

    def allow_leverage(self, max_leverage=1.0):
        self.max_leverage = float(max_leverage)

    def get_orders(self):
        return list(self._orders)

    def clear_orders(self):
        self._orders.clear()


class QDPosition:
    """Position accessor for get_position()."""

    def __init__(self, amount: float = 0.0, avg_cost: float = 0.0):
        self.amount = amount
        self.avg_cost = avg_cost


class QDStrategyRuntime:
    """Executes a QuantDinger strategy in a controlled Alpha OS environment."""

    def __init__(self, source_code: str, params: dict | None = None):
        self.source = source_code
        self.params = params or {}
        self.context = QDContext(self.params)
        self._namespace: dict = {}
        self._initialize_fn: Callable | None = None
        self._handle_data_fn: Callable | None = None
        self._position_amount: float = 0.0
        self._position_avg_cost: float = 0.0
        self._bars: list[dict] = []
        self._errors: list[str] = []
        self._initialized = False
        self._load()

    def _load(self):
        """Compile the strategy source into callable functions."""
        ns = {
            "g": types.SimpleNamespace(),
            "context": self.context,
        }
        if _HAS_PANDAS:
            ns["pd"] = pd
        try:
            import numpy as np
            ns["np"] = np
        except ImportError:
            pass
        ns["math"] = math
        # Provide get_history, get_position, order_target_percent as closures
        ns["get_history"] = self._get_history
        ns["get_position"] = self._get_position
        ns["order_target_percent"] = self._order_target_percent
        try:
            exec(compile(self.source, "<qd_strategy>", "exec"), ns)
        except Exception as e:
            self._errors.append(f"COMPILE_ERROR: {e}")
            return
        self._namespace = ns
        self._initialize_fn = ns.get("initialize")
        self._handle_data_fn = ns.get("handle_data")
        if self._initialize_fn is None:
            self._errors.append("MISSING_INITIALIZE: strategy has no initialize() function")
        if self._handle_data_fn is None:
            self._errors.append("MISSING_HANDLE_DATA: strategy has no handle_data() function")

    def _get_history(self, n, freq="1d", field="close", symbol=None):
        """Return last n bars as a pandas DataFrame (QuantDinger API V2 contract)."""
        bars = self._bars[-n:] if n > 0 else self._bars
        if _HAS_PANDAS:
            data = {
                "open": [float(b.get("o", 0)) for b in bars],
                "high": [float(b.get("h", 0)) for b in bars],
                "low": [float(b.get("l", 0)) for b in bars],
                "close": [float(b.get("c", 0)) for b in bars],
                "volume": [float(b.get("v", 0)) for b in bars],
            }
            # Use DatetimeIndex so strategies can call .normalize(), .date(), etc.
            try:
                idx = pd.to_datetime([b.get("ts", "") for b in bars], errors="coerce")
                if idx.isna().all():
                    idx = pd.RangeIndex(len(bars))
            except Exception:
                idx = pd.RangeIndex(len(bars))
            df = pd.DataFrame(data, index=idx)
            return df
        else:
            # Fallback: dict of lists
            return {
                "open": [float(b.get("o", 0)) for b in bars],
                "high": [float(b.get("h", 0)) for b in bars],
                "low": [float(b.get("l", 0)) for b in bars],
                "close": [float(b.get("c", 0)) for b in bars],
                "volume": [float(b.get("v", 0)) for b in bars],
            }

    def _get_position(self, symbol):
        return QDPosition(self._position_amount, self._position_avg_cost)

    def _order_target_percent(self, symbol, pct, reason="", **kwargs):
        """Capture order intent as a signal. Accepts extra QD kwargs (stop_loss_pct, etc.)."""
        self.context._orders.append({
            "symbol": symbol,
            "target_pct": float(pct),
            "reason": reason,
            "bar_index": len(self._bars) - 1,
            "extra": kwargs,
        })

    def initialize(self):
        """Run the strategy's initialize() function."""
        if self._initialize_fn is None:
            return False
        try:
            # initialize takes context only
            self._initialize_fn(self.context)
            self._initialized = True
            return True
        except Exception as e:
            self._errors.append(f"INIT_ERROR: {e}")
            return False

    def evaluate(self, bars: list[dict]) -> list[dict]:
        """Evaluate strategy on bars, return list of signal dicts."""
        self._bars = list(bars)
        self._position_amount = 0.0
        self._position_avg_cost = 0.0
        self.context.clear_orders()

        if not self._initialized:
            if not self.initialize():
                return []

        signals = []
        for i, bar in enumerate(bars):
            self._bars = bars[:i + 1]
            self.context.clear_orders()
            try:
                self._handle_data_fn(self.context, None)
            except Exception as e:
                self._errors.append(f"RUNTIME_ERROR at bar {i}: {e}")
                continue
            # Convert captured orders to signals
            for order in self.context.get_orders():
                target_pct = order["target_pct"]
                if target_pct > 0:
                    direction = 1  # long
                elif target_pct < 0:
                    direction = -1  # short
                else:
                    direction = 0  # flat/exit
                signals.append({
                    "bar_index": i,
                    "ts": bar.get("ts", ""),
                    "direction": direction,
                    "target_pct": target_pct,
                    "reason": order.get("reason", ""),
                    "source": "quantdinger_adapter",
                })
            # Update position tracking
            for order in self.context.get_orders():
                if order["target_pct"] > 0:
                    self._position_amount = 1.0  # simplified: 1 unit long
                    self._position_avg_cost = float(bar.get("c", 0))
                elif order["target_pct"] == 0:
                    self._position_amount = 0.0
        return signals

    @property
    def errors(self):
        return list(self._errors)

    @property
    def initialized(self):
        return self._initialized

    @property
    def warmup(self):
        return self.context.warmup

    @property
    def frequency(self):
        return self.context.frequency

    @property
    def universe(self):
        return self.context.universe

    @property
    def metadata(self):
        return self.context.metadata


class _HistorySeries:
    """List-like wrapper supporting QuantDinger's pandas-like access patterns."""

    def __init__(self, values: list, bars: list[dict]):
        self._values = values
        self._bars = bars

    def __len__(self):
        return len(self._values)

    def __getitem__(self, idx):
        if isinstance(idx, slice):
            return self._values[idx]
        return self._values[idx]

    def tail(self, n):
        return _HistorySeries(self._values[-n:], self._bars[-n:])

    @property
    def iloc(self):
        return _IlocProxy(self._values)

    def mean(self):
        if not self._values:
            return 0.0
        return sum(self._values) / len(self._values)

    def std(self, ddof=1):
        if len(self._values) < 2:
            return 0.0
        m = self.mean()
        var = sum((v - m) ** 2 for v in self._values) / max(1, len(self._values) - ddof)
        return math.sqrt(var)


class _IlocProxy:
    def __init__(self, values):
        self._values = values

    def __getitem__(self, idx):
        if isinstance(idx, slice):
            return self._values[idx]
        return self._values[idx]


def validate_strategy_source(source: str) -> dict:
    """Validate a QuantDinger strategy source for Alpha OS compatibility."""
    errors = []
    warnings = []
    if "def initialize" not in source:
        errors.append("MISSING_INITIALIZE")
    if "def handle_data" not in source:
        errors.append("MISSING_HANDLE_DATA")
    # Check for unsupported APIs
    for api in ["order_target(", "place_order", "order("]:
        if api in source:
            warnings.append(f"UNSUPPORTED_API: {api}")
    # Check for leverage
    if "allow_leverage" in source and "max_leverage" in source:
        import re
        m = re.search(r"max_leverage=(\d+)", source)
        if m and int(m.group(1)) > 1:
            warnings.append("LEVERAGE_ABOVE_1X")
    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
    }


def adapt_strategy(source: str, params: dict | None = None) -> QDStrategyRuntime:
    """Create an adapted strategy runtime from QuantDinger source."""
    validation = validate_strategy_source(source)
    if not validation["valid"]:
        raise EngineError("INVALID_STRATEGY", f"validation failed: {validation['errors']}")
    return QDStrategyRuntime(source, params)


def api_v2_compatibility_matrix() -> dict:
    """Return the API V2 compatibility matrix."""
    return {
        "supported": {k: v for k, v in API_V2_SUPPORTED.items() if v.startswith("SUPPORTED")},
        "not_supported": {k: v for k, v in API_V2_SUPPORTED.items() if v.startswith("NOT_SUPPORTED")},
        "unsupported_features": API_V2_UNSUPPORTED,
    }
