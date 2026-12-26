"""Queue position modelling for simulated orders.

Supports genuine order-level data (observable), market-by-price estimation,
and disables accurate modelling for candle-only data.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional


@dataclass
class QueueEstimate:
    order_id: str
    initial_position: float  # estimated position in queue (shares ahead)
    quantity_ahead: float
    quantity_behind: float
    model: str  # "ORDER_LEVEL" | "MARKET_BY_PRICE" | "DISABLED"
    confidence: str  # "HIGH" | "MEDIUM" | "LOW" | "NONE"
    limitations: str

    def to_dict(self) -> dict:
        return {
            "order_id": self.order_id,
            "initial_position": self.initial_position,
            "quantity_ahead": self.quantity_ahead,
            "quantity_behind": self.quantity_behind,
            "model": self.model,
            "confidence": self.confidence,
            "limitations": self.limitations,
        }


class QueueModel:
    """Queue position estimation with explicit limitations."""

    def __init__(self, fidelity: str = "UNKNOWN"):
        self.fidelity = fidelity
        self.estimates: dict[str, QueueEstimate] = {}
        self.depletion_history: list[dict] = []

    def estimate_from_order_level(self, order_id: str, price: float,
                                  side: str, quantity: float,
                                  book: Any) -> QueueEstimate:
        """Genuine order-level: reconstruct observable position."""
        # Find orders at the same price level
        levels = (book.bids if side.upper() == "BUY" else book.asks)
        lvl = levels.get(price)
        if lvl is None:
            est = QueueEstimate(
                order_id=order_id, initial_position=0, quantity_ahead=0,
                quantity_behind=0, model="ORDER_LEVEL", confidence="HIGH",
                limitations="Order placed at price not currently in book; assumed front of queue.",
            )
        else:
            orders = lvl.orders if hasattr(lvl, "orders") else []
            # position = sum of quantities of orders ahead
            ahead = 0.0
            found = False
            for o in orders:
                if o.get("order_id") == order_id:
                    found = True
                    break
                ahead += float(o.get("remaining", o.get("quantity", 0)))
            behind = sum(float(o.get("remaining", o.get("quantity", 0))) for o in orders
                        if found and o.get("order_id") != order_id)
            # if not found, assume added at back
            if not found:
                ahead = lvl.quantity
                behind = 0.0
            est = QueueEstimate(
                order_id=order_id, initial_position=ahead,
                quantity_ahead=ahead, quantity_behind=behind,
                model="ORDER_LEVEL", confidence="HIGH",
                limitations="Position derived from observed order-level events. Exact exchange priority not guaranteed.",
            )
        self.estimates[order_id] = est
        return est

    def estimate_from_market_by_price(self, order_id: str, price: float,
                                      side: str, quantity: float,
                                      book: Any) -> QueueEstimate:
        """Market-by-price: heuristic estimation with explicit uncertainty."""
        levels = (book.bids if side.upper() == "BUY" else book.asks)
        lvl = levels.get(price)
        total_qty = lvl.quantity if lvl else 0.0
        # Assume uniform distribution: our order is at a random position
        # Use a conservative estimate: assume we are at the back (worst case)
        # but report the range
        ahead = total_qty * 0.5  # midpoint assumption
        behind = total_qty * 0.5
        est = QueueEstimate(
            order_id=order_id, initial_position=ahead,
            quantity_ahead=ahead, quantity_behind=behind,
            model="MARKET_BY_PRICE",
            confidence="MEDIUM",
            limitations=("Estimated from aggregate depth. Assumes uniform order-size distribution. "
                         "Actual queue position unknown. Range: 0 to full level quantity ahead."),
        )
        self.estimates[order_id] = est
        return est

    def estimate_disabled(self, order_id: str) -> QueueEstimate:
        """Candle-only: accurate queue modelling disabled."""
        est = QueueEstimate(
            order_id=order_id, initial_position=0, quantity_ahead=0,
            quantity_behind=0, model="DISABLED", confidence="NONE",
            limitations="Queue modelling disabled: insufficient data fidelity (candle-only). No queue position available.",
        )
        self.estimates[order_id] = est
        return est

    def estimate(self, order_id: str, price: float, side: str,
                 quantity: float, book: Any) -> QueueEstimate:
        """Auto-select model based on fidelity."""
        if self.fidelity == "LEVEL_3":
            return self.estimate_from_order_level(order_id, price, side, quantity, book)
        if self.fidelity in ("LEVEL_1", "LEVEL_2"):
            return self.estimate_from_market_by_price(order_id, price, side, quantity, book)
        return self.estimate_disabled(order_id)

    def update_depletion(self, order_id: str, traded_qty: float,
                         cancelled_qty: float = 0.0) -> dict:
        """Update queue position based on trade/cancellation effects."""
        est = self.estimates.get(order_id)
        if est is None:
            return {"error": "no estimate for order"}
        # trade execution reduces quantity ahead
        est.quantity_ahead = max(0.0, est.quantity_ahead - traded_qty)
        est.initial_position = est.quantity_ahead
        # cancellation reduces quantity behind
        est.quantity_behind = max(0.0, est.quantity_behind - cancelled_qty)
        record = {
            "order_id": order_id,
            "traded_qty": traded_qty,
            "cancelled_qty": cancelled_qty,
            "remaining_ahead": est.quantity_ahead,
            "remaining_behind": est.quantity_behind,
        }
        self.depletion_history.append(record)
        return record

    def partial_fill_estimate(self, order_id: str, fill_qty: float) -> dict:
        est = self.estimates.get(order_id)
        if est is None:
            return {"error": "no estimate"}
        fill_ratio = fill_qty / max(1.0, est.quantity_ahead + fill_qty) if (est.quantity_ahead + fill_qty) > 0 else 0.0
        return {
            "order_id": order_id,
            "fill_qty": fill_qty,
            "estimated_fill_ratio": round(fill_ratio, 4),
            "remaining_ahead": est.quantity_ahead,
        }

    def to_dict(self) -> dict:
        return {
            "fidelity": self.fidelity,
            "estimates": {k: v.to_dict() for k, v in self.estimates.items()},
            "depletion_events": len(self.depletion_history),
        }
