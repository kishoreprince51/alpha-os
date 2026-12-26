"""Order book reconstruction at Level-1, Level-2 and Level-3 fidelity.

Level-3 is only available when genuine order-level data is present.
Aggregate depth is never expanded into fictitious individual orders.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Optional
from collections import OrderedDict


@dataclass
class OrderBookLevel:
    price: float
    quantity: float
    order_count: int = 0  # L3: number of individual orders at this level
    orders: list[dict] = field(default_factory=list)  # L3: individual order ids

    def to_dict(self) -> dict:
        return {
            "price": self.price,
            "quantity": self.quantity,
            "order_count": self.order_count,
            "orders": self.orders,
        }


class OrderBook:
    """Mutable order book with snapshot + incremental update support."""

    def __init__(self, symbol: str, fidelity: str = "UNKNOWN"):
        self.symbol = symbol
        self.fidelity = fidelity
        self.bids: dict[float, OrderBookLevel] = OrderedDict()
        self.asks: dict[float, OrderBookLevel] = OrderedDict()
        self.sequence: int = 0
        self.last_update_ts: Optional[str] = None
        self.snapshot_count: int = 0
        self.update_count: int = 0
        self._history: list[dict] = []

    # ── L1 ──────────────────────────────────────────────────────────────────
    @property
    def best_bid(self) -> Optional[OrderBookLevel]:
        if not self.bids:
            return None
        return self.bids[max(self.bids.keys())]

    @property
    def best_ask(self) -> Optional[OrderBookLevel]:
        if not self.asks:
            return None
        return self.asks[min(self.asks.keys())]

    @property
    def bid_price(self) -> Optional[float]:
        b = self.best_bid
        return b.price if b else None

    @property
    def ask_price(self) -> Optional[float]:
        a = self.best_ask
        return a.price if a else None

    @property
    def bid_qty(self) -> float:
        b = self.best_bid
        return b.quantity if b else 0.0

    @property
    def ask_qty(self) -> float:
        a = self.best_ask
        return a.quantity if a else 0.0

    @property
    def spread(self) -> Optional[float]:
        bp, ap = self.bid_price, self.ask_price
        if bp is None or ap is None:
            return None
        return round(ap - bp, 6)

    @property
    def mid_price(self) -> Optional[float]:
        bp, ap = self.bid_price, self.ask_price
        if bp is None or ap is None:
            return None
        return round((bp + ap) / 2.0, 6)

    # ── L2 ──────────────────────────────────────────────────────────────────
    def bid_levels(self, n: int = 10) -> list[OrderBookLevel]:
        return sorted(self.bids.values(), key=lambda x: -x.price)[:n]

    def ask_levels(self, n: int = 10) -> list[OrderBookLevel]:
        return sorted(self.asks.values(), key=lambda x: x.price)[:n]

    def depth_aggregation(self, n: int = 5) -> dict:
        bids = self.bid_levels(n)
        asks = self.ask_levels(n)
        bid_qty = sum(l.quantity for l in bids)
        ask_qty = sum(l.quantity for l in asks)
        total = bid_qty + ask_qty
        imbalance = (bid_qty - ask_qty) / total if total > 0 else 0.0
        return {
            "bid_depth_qty": round(bid_qty, 4),
            "ask_depth_qty": round(ask_qty, 4),
            "total_depth_qty": round(total, 4),
            "imbalance": round(imbalance, 4),
            "levels": n,
        }

    # ── L3 helpers (only when fidelity == LEVEL_3) ──────────────────────────
    def add_order(self, side: str, order_id: str, price: float, quantity: float) -> None:
        if self.fidelity != "LEVEL_3":
            return
        book = self.bids if side.upper() == "BUY" else self.asks
        if price not in book:
            book[price] = OrderBookLevel(price=price, quantity=0.0, order_count=0, orders=[])
        lvl = book[price]
        lvl.quantity += quantity
        lvl.order_count += 1
        lvl.orders.append({"order_id": order_id, "quantity": quantity, "remaining": quantity})

    def modify_order(self, side: str, order_id: str, new_quantity: float) -> bool:
        if self.fidelity != "LEVEL_3":
            return False
        book = self.bids if side.upper() == "BUY" else self.asks
        for price, lvl in book.items():
            for o in lvl.orders:
                if o["order_id"] == order_id:
                    delta = new_quantity - o["remaining"]
                    o["remaining"] = new_quantity
                    lvl.quantity += delta
                    return True
        return False

    def cancel_order(self, side: str, order_id: str) -> bool:
        if self.fidelity != "LEVEL_3":
            return False
        book = self.bids if side.upper() == "BUY" else self.asks
        for price, lvl in list(book.items()):
            for o in list(lvl.orders):
                if o["order_id"] == order_id:
                    lvl.quantity -= o["remaining"]
                    lvl.order_count -= 1
                    lvl.orders.remove(o)
                    if lvl.quantity <= 0:
                        del book[price]
                    return True
        return False

    # ── snapshot / incremental ───────────────────────────────────────────────
    def apply_snapshot(self, snapshot: dict, seq: int, ts: str) -> None:
        """Replace entire book from a snapshot."""
        self.bids.clear()
        self.asks.clear()
        for lvl in (snapshot.get("bids") or []):
            price = float(lvl["price"])
            qty = float(lvl.get("quantity", lvl.get("qty", 0)))
            self.bids[price] = OrderBookLevel(
                price=price, quantity=qty,
                order_count=int(lvl.get("order_count", 0)),
                orders=list(lvl.get("orders", [])),
            )
        for lvl in (snapshot.get("asks") or []):
            price = float(lvl["price"])
            qty = float(lvl.get("quantity", lvl.get("qty", 0)))
            self.asks[price] = OrderBookLevel(
                price=price, quantity=qty,
                order_count=int(lvl.get("order_count", 0)),
                orders=list(lvl.get("orders", [])),
            )
        self.sequence = seq
        self.last_update_ts = ts
        self.snapshot_count += 1

    def apply_delta(self, delta: dict, seq: int, ts: str) -> bool:
        """Apply an incremental update. Returns False if sequence invalid."""
        if seq <= self.sequence and self.sequence > 0:
            # stale or duplicate
            return False
        # gap detection: if seq > sequence+1, missing updates
        if self.sequence > 0 and seq > self.sequence + 1:
            self._history.append({"type": "GAP", "from": self.sequence, "to": seq, "ts": ts})
        bids_delta = delta.get("bids") or delta.get("bid_updates") or []
        asks_delta = delta.get("asks") or delta.get("ask_updates") or []
        for lvl in bids_delta:
            price = float(lvl["price"])
            qty = float(lvl.get("quantity", lvl.get("qty", 0)))
            if qty <= 0:
                if price in self.bids:
                    del self.bids[price]
            else:
                if price in self.bids:
                    self.bids[price].quantity = qty
                else:
                    self.bids[price] = OrderBookLevel(price=price, quantity=qty)
        for lvl in asks_delta:
            price = float(lvl["price"])
            qty = float(lvl.get("quantity", lvl.get("qty", 0)))
            if qty <= 0:
                if price in self.asks:
                    del self.asks[price]
            else:
                if price in self.asks:
                    self.asks[price].quantity = qty
                else:
                    self.asks[price] = OrderBookLevel(price=price, quantity=qty)
        self.sequence = seq
        self.last_update_ts = ts
        self.update_count += 1
        return True

    def to_snapshot(self) -> dict:
        return {
            "symbol": self.symbol,
            "fidelity": self.fidelity,
            "sequence": self.sequence,
            "timestamp": self.last_update_ts,
            "bids": [l.to_dict() for l in self.bid_levels(50)],
            "asks": [l.to_dict() for l in self.ask_levels(50)],
            "best_bid": self.bid_price,
            "best_ask": self.ask_price,
            "spread": self.spread,
            "mid_price": self.mid_price,
            "depth": self.depth_aggregation(5),
        }

    def reset(self) -> None:
        self.bids.clear()
        self.asks.clear()
        self.sequence = 0
        self.last_update_ts = None
        self.snapshot_count = 0
        self.update_count = 0
        self._history.clear()

    @staticmethod
    def detect_fidelity(data: dict) -> str:
        """Detect data fidelity from a sample record."""
        if not data:
            return "UNKNOWN"
        # L3: individual order ids present
        if "order_id" in data or "orders" in data:
            return "LEVEL_3"
        # L2: multiple levels
        if "bids" in data and isinstance(data["bids"], list) and len(data["bids"]) > 1:
            return "LEVEL_2"
        if "bid_levels" in data or "ask_levels" in data:
            return "LEVEL_2"
        # L1: best bid/ask only
        if "bid_price" in data or "best_bid" in data or "ask_price" in data:
            return "LEVEL_1"
        if "bid" in data and "ask" in data:
            return "LEVEL_1"
        # trade-only
        if "price" in data and "quantity" in data and "side" in data:
            return "TRADE_ONLY"
        if "trade" in data:
            return "TRADE_ONLY"
        return "UNKNOWN"
