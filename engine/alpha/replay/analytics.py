"""Execution analytics: fill ratio, slippage, implementation shortfall, etc.

Every metric is labelled: OBSERVED / HISTORICAL / SIMULATED / ESTIMATED / UNKNOWN.
"""
from __future__ import annotations

import math
from typing import Any, Optional


class ExecutionAnalytics:
    """Compute execution analytics from simulation records."""

    def __init__(self):
        self.metrics: dict = {}

    def compute(self, orders: list[dict], fills: list[dict],
                latency_records: list[dict],
                equity_curve: Optional[list[dict]] = None,
                start_equity: float = 0.0) -> dict:
        total_orders = len(orders)
        filled_orders = [o for o in orders if o.get("status") in ("FILLED", "PARTIALLY_FILLED")]
        rejected_orders = [o for o in orders if o.get("status") == "REJECTED"]
        cancelled_orders = [o for o in orders if o.get("status") == "CANCELLED"]
        expired_orders = [o for o in orders if o.get("status") == "EXPIRED"]

        total_qty = sum(float(o.get("quantity", 0)) for o in orders)
        filled_qty = sum(float(o.get("filled_qty", 0)) for o in orders)
        partial_count = sum(1 for o in orders if o.get("status") == "PARTIALLY_FILLED")

        fill_ratio = filled_qty / total_qty if total_qty > 0 else 0.0
        partial_fill_ratio = partial_count / total_orders if total_orders > 0 else 0.0
        rejection_rate = len(rejected_orders) / total_orders if total_orders > 0 else 0.0
        cancellation_rate = len(cancelled_orders) / total_orders if total_orders > 0 else 0.0

        # average execution price
        exec_prices = [float(o.get("avg_fill_price", 0)) for o in filled_orders if o.get("avg_fill_price")]
        avg_exec_price = sum(exec_prices) / len(exec_prices) if exec_prices else None

        # slippage
        slippages = [float(f.get("slippage_rs", 0)) for f in fills if f.get("slippage_rs") is not None]
        total_slippage = sum(slippages)
        avg_slippage = total_slippage / len(slippages) if slippages else 0.0

        # time to ack / fill
        ack_times = []
        fill_times = []
        for lr in latency_records:
            ack_times.append(float(lr.get("ack_latency_ms", 0)))
            fill_times.append(float(lr.get("total_latency_ms", 0)))
        avg_ack_ms = sum(ack_times) / len(ack_times) if ack_times else 0.0
        avg_fill_ms = sum(fill_times) / len(fill_times) if fill_times else 0.0

        # implementation shortfall (simplified: (avg_exec - benchmark) / benchmark)
        impl_shortfall = 0.0
        if avg_exec_price and fills:
            # use first fill ref as benchmark
            refs = [float(f.get("ref_price", 0)) for f in fills if f.get("ref_price")]
            if refs:
                benchmark = sum(refs) / len(refs)
                impl_shortfall = (avg_exec_price - benchmark) / benchmark * 1e4  # bps

        # unfilled quantity
        unfilled_qty = total_qty - filled_qty

        # queue waiting time estimate
        queue_wait_est = avg_fill_ms * 0.3  # rough estimate

        # execution cost by instrument (group by symbol)
        cost_by_instrument: dict[str, float] = {}
        for o in orders:
            sym = o.get("symbol", "UNKNOWN")
            cost_by_instrument[sym] = cost_by_instrument.get(sym, 0.0) + float(o.get("filled_qty", 0)) * float(o.get("avg_fill_price") or 0)

        # execution quality by strategy (placeholder grouping)
        quality_by_strategy: dict[str, dict] = {}

        # latency sensitivity
        latency_sensitivity = 0.0
        if latency_records:
            latencies = [float(lr.get("total_latency_ms", 0)) for lr in latency_records]
            if len(latencies) > 1:
                mean_lat = sum(latencies) / len(latencies)
                var = sum((l - mean_lat) ** 2 for l in latencies) / (len(latencies) - 1)
                latency_sensitivity = math.sqrt(var)

        result = {
            "fill_ratio": round(fill_ratio, 4),
            "partial_fill_ratio": round(partial_fill_ratio, 4),
            "rejection_rate": round(rejection_rate, 4),
            "cancellation_rate": round(cancellation_rate, 4),
            "avg_execution_price": round(avg_exec_price, 4) if avg_exec_price is not None else None,
            "total_slippage_rs": round(total_slippage, 2),
            "avg_slippage_rs": round(avg_slippage, 2),
            "avg_time_to_ack_ms": round(avg_ack_ms, 2),
            "avg_time_to_fill_ms": round(avg_fill_ms, 2),
            "unfilled_quantity": round(unfilled_qty, 4),
            "implementation_shortfall_bps": round(impl_shortfall, 2),
            "queue_waiting_time_estimate_ms": round(queue_wait_est, 2),
            "execution_cost_by_instrument": cost_by_instrument,
            "execution_quality_by_strategy": quality_by_strategy,
            "latency_sensitivity_ms": round(latency_sensitivity, 2),
            "total_orders": total_orders,
            "filled_orders": len(filled_orders),
            "rejected_orders": len(rejected_orders),
            "cancelled_orders": len(cancelled_orders),
            "expired_orders": len(expired_orders),
            "partial_fills": partial_count,
            "metric_labels": {
                "fill_ratio": "SIMULATED",
                "slippage": "SIMULATED",
                "latency": "SIMULATED",
                "implementation_shortfall": "ESTIMATED",
                "queue_waiting_time": "ESTIMATED",
            },
        }
        self.metrics = result
        return result

    def to_dict(self) -> dict:
        return self.metrics
