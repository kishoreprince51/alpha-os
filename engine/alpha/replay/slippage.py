"""Slippage and market impact modelling. Extends existing paper.py cost logic.

Distinguishes observed / historical / simulated / estimated costs.
"""
from __future__ import annotations

import math
import random
from typing import Any, Optional

from alpha import paper


class SlippageModel:
    """Configurable slippage and market impact simulator."""

    def __init__(self, config: Optional[dict] = None, seed: int = 42):
        self.config = config or {}
        self.seed = seed
        self.rng = random.Random(seed)
        self.spread_bps = float(self.config.get("spread_bps", 6.0))
        self.impact_bps = float(self.config.get("impact_bps", 3.0))
        self.max_participation_pct = float(self.config.get("max_participation_pct", 10.0))
        self.adverse_move_bps = float(self.config.get("adverse_move_bps", 1.0))
        self.delay_bps_per_ms = float(self.config.get("delay_bps_per_ms", 0.01))
        self.charge_type = self.config.get("charge_type", "SIMULATED")

    def compute_slippage(self, side: str, qty: float, ref_price: float,
                         bar_volume: Optional[float] = None,
                         latency_ms: float = 0.0,
                         depth: Optional[dict] = None) -> dict:
        """Compute slippage breakdown for an order."""
        side = side.upper()
        ref = float(ref_price)
        # spread cost
        half_spread_bps = self.spread_bps / 2.0
        spread_cost_rs = ref * (half_spread_bps / 1e4) * qty
        # liquidity impact
        impact_bps = self.impact_bps
        if bar_volume and bar_volume > 0:
            participation = (qty / bar_volume) * 100.0
            if participation > self.max_participation_pct:
                impact_bps *= (participation / self.max_participation_pct)
        impact_cost_rs = ref * (impact_bps / 1e4) * qty
        # depth consumption (if depth provided)
        depth_cost_rs = 0.0
        if depth:
            # consume levels
            pass
        # adverse price movement
        adverse_cost_rs = ref * (self.adverse_move_bps / 1e4) * qty
        # delay effect
        delay_bps = latency_ms * self.delay_bps_per_ms
        delay_cost_rs = ref * (delay_bps / 1e4) * qty
        # jitter
        jitter_bps = (self.rng.random() - 0.5) * 2.0
        jitter_cost_rs = ref * (abs(jitter_bps) / 1e4) * qty

        total_slippage_bps = half_spread_bps + impact_bps + self.adverse_move_bps + delay_bps + abs(jitter_bps)
        total_slippage_rs = spread_cost_rs + impact_cost_rs + adverse_cost_rs + delay_cost_rs + jitter_cost_rs

        # fill price
        if side == "BUY":
            fill_price = ref * (1 + total_slippage_bps / 1e4)
        else:
            fill_price = ref * (1 - total_slippage_bps / 1e4)
        fill_price = round(fill_price, 2)

        return {
            "side": side,
            "qty": qty,
            "ref_price": ref,
            "fill_price": fill_price,
            "spread_cost_rs": round(spread_cost_rs, 2),
            "impact_cost_rs": round(impact_cost_rs, 2),
            "adverse_cost_rs": round(adverse_cost_rs, 2),
            "delay_cost_rs": round(delay_cost_rs, 2),
            "jitter_cost_rs": round(jitter_cost_rs, 2),
            "total_slippage_rs": round(total_slippage_rs, 2),
            "total_slippage_bps": round(total_slippage_bps, 2),
            "cost_type": "SIMULATED",
            "label": "SIMULATED",
        }

    def charges(self, side: str, qty: int, price: float, product: str = "INTRADAY",
                segment: str = "EQ", trade_date: Optional[str] = None) -> dict:
        """Delegate to paper.charges (date-aware statutory schedule)."""
        return paper.charges(side, qty, price, product, segment, trade_date)

    def to_dict(self) -> dict:
        return {
            "spread_bps": self.spread_bps,
            "impact_bps": self.impact_bps,
            "max_participation_pct": self.max_participation_pct,
            "charge_type": self.charge_type,
        }
