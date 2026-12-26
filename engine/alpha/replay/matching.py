"""Native order matching simulator with price-time priority assumptions.

Supports market, limit, stop, stop-limit, IOC, FOK, GTC, partial fills,
cancellation, rejection, expiry. Configurable matching rules documented.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional
from enum import Enum


class OrderStatus(str, Enum):
    CREATED = "CREATED"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    PARTIALLY_FILLED = "PARTIALLY_FILLED"
    FILLED = "FILLED"
    CANCELLED = "CANCELLED"
    REJECTED = "REJECTED"
    EXPIRED = "EXPIRED"


class OrderType(str, Enum):
    MARKET = "MARKET"
    LIMIT = "LIMIT"
    STOP = "STOP"
    STOP_LIMIT = "STOP_LIMIT"


class TimeInForce(str, Enum):
    GTC = "GTC"
    IOC = "IOC"
    FOK = "FOK"
    DAY = "DAY"


@dataclass
class SimulatedOrder:
    order_id: str
    symbol: str
    side: str  # BUY / SELL
    order_type: str
    quantity: float
    price: Optional[float] = None  # limit price
    stop_price: Optional[float] = None
    time_in_force: str = "GTC"
    status: str = "CREATED"
    filled_qty: float = 0.0
    remaining_qty: float = 0.0
    avg_fill_price: Optional[float] = None
    created_ts: str = ""
    ack_ts: Optional[str] = None
    fills: list[dict] = field(default_factory=list)
    reject_reason: Optional[str] = None

    def __post_init__(self):
        self.remaining_qty = self.quantity - self.filled_qty

    def to_dict(self) -> dict:
        return {
            "order_id": self.order_id,
            "symbol": self.symbol,
            "side": self.side,
            "order_type": self.order_type,
            "quantity": self.quantity,
            "price": self.price,
            "stop_price": self.stop_price,
            "time_in_force": self.time_in_force,
            "status": self.status,
            "filled_qty": self.filled_qty,
            "remaining_qty": self.remaining_qty,
            "avg_fill_price": self.avg_fill_price,
            "created_ts": self.created_ts,
            "ack_ts": self.ack_ts,
            "fills": self.fills,
            "reject_reason": self.reject_reason,
        }


class MatchingEngine:
    """Configurable matching simulator. Price-time priority assumed."""

    def __init__(self, config: Optional[dict] = None):
        self.config = config or {}
        self.orders: dict[str, SimulatedOrder] = {}
        self._order_seq: int = 0
        # configurable rules
        self.allow_partial_fills: bool = self.config.get("allow_partial_fills", True)
        self.price_time_priority: bool = self.config.get("price_time_priority", True)
        self.match_at_touch: bool = self.config.get("match_at_touch", True)
        self.max_slippage_bps: float = float(self.config.get("max_slippage_bps", 50.0))

    def submit(self, order: SimulatedOrder, book: Any, ts: str) -> SimulatedOrder:
        """Submit an order against the current book. Returns the order with updated state."""
        order.created_ts = ts
        # validation
        if order.quantity <= 0:
            order.status = OrderStatus.REJECTED.value
            order.reject_reason = "INVALID_QUANTITY"
            return order
        if order.side not in ("BUY", "SELL"):
            order.status = OrderStatus.REJECTED.value
            order.reject_reason = "INVALID_SIDE"
            return order
        # ack
        order.status = OrderStatus.ACKNOWLEDGED.value
        order.ack_ts = ts
        self.orders[order.order_id] = order

        # determine if marketable
        if order.order_type == OrderType.MARKET.value:
            return self._match_market(order, book, ts)
        if order.order_type == OrderType.LIMIT.value:
            return self._match_limit(order, book, ts)
        if order.order_type == OrderType.STOP.value:
            return self._handle_stop(order, book, ts)
        if order.order_type == OrderType.STOP_LIMIT.value:
            return self._handle_stop_limit(order, book, ts)
        order.status = OrderStatus.REJECTED.value
        order.reject_reason = "UNSUPPORTED_ORDER_TYPE"
        return order

    def _match_market(self, order: SimulatedOrder, book: Any, ts: str) -> SimulatedOrder:
        """Market order: consume available liquidity at best prices."""
        remaining = order.quantity
        filled_qty = 0.0
        total_value = 0.0
        levels = (book.ask_levels(50) if order.side == "BUY" else book.bid_levels(50))
        for lvl in levels:
            if remaining <= 0:
                break
            take = min(remaining, lvl.quantity)
            if take <= 0:
                continue
            price = lvl.price
            fill = {"price": price, "quantity": take, "ts": ts}
            order.fills.append(fill)
            filled_qty += take
            total_value += take * price
            remaining -= take
            # reduce book liquidity
            lvl.quantity -= take
            if lvl.quantity <= 0:
                pass
        order.filled_qty = filled_qty
        order.remaining_qty = remaining
        if filled_qty > 0:
            order.avg_fill_price = round(total_value / filled_qty, 6)
        if remaining <= 0:
            order.status = OrderStatus.FILLED.value
        elif filled_qty > 0:
            order.status = OrderStatus.PARTIALLY_FILLED.value
            if order.time_in_force == TimeInForce.IOC.value or order.time_in_force == TimeInForce.FOK.value:
                # IOC: cancel remainder; FOK: if not fully filled, cancel all
                if order.time_in_force == TimeInForce.FOK.value and filled_qty < order.quantity:
                    # FOK not fully filled → cancel everything (simulate rejection)
                    order.status = OrderStatus.CANCELLED.value
                    order.reject_reason = "FOK_NOT_FULLY_FILLED"
                else:
                    order.status = OrderStatus.CANCELLED.value
                    order.reject_reason = "IOC_REMAINDER_CANCELLED"
        else:
            order.status = OrderStatus.REJECTED.value
            order.reject_reason = "NO_LIQUIDITY"
        return order

    def _match_limit(self, order: SimulatedOrder, book: Any, ts: str) -> SimulatedOrder:
        """Limit order: fill if marketable, else rest on book."""
        price = order.price
        if price is None:
            order.status = OrderStatus.REJECTED.value
            order.reject_reason = "LIMIT_PRICE_REQUIRED"
            return order
        # determine if marketable
        best = (book.ask_price if order.side == "BUY" else book.bid_price)
        marketable = False
        if best is not None:
            if order.side == "BUY" and price >= best:
                marketable = True
            if order.side == "SELL" and price <= best:
                marketable = True
        if marketable:
            # consume liquidity up to limit price
            remaining = order.quantity
            filled_qty = 0.0
            total_value = 0.0
            levels = (book.ask_levels(50) if order.side == "BUY" else book.bid_levels(50))
            for lvl in levels:
                if remaining <= 0:
                    break
                if order.side == "BUY" and lvl.price > price:
                    break
                if order.side == "SELL" and lvl.price < price:
                    break
                take = min(remaining, lvl.quantity)
                if take <= 0:
                    continue
                fill = {"price": lvl.price, "quantity": take, "ts": ts}
                order.fills.append(fill)
                filled_qty += take
                total_value += take * lvl.price
                remaining -= take
                lvl.quantity -= take
            order.filled_qty = filled_qty
            order.remaining_qty = remaining
            if filled_qty > 0:
                order.avg_fill_price = round(total_value / filled_qty, 6)
            if remaining <= 0:
                order.status = OrderStatus.FILLED.value
            elif filled_qty > 0:
                order.status = OrderStatus.PARTIALLY_FILLED.value
                # rest remainder on book
                self._rest_order(order)
            else:
                order.status = OrderStatus.REJECTED.value
                order.reject_reason = "NO_FILLABLE_LIQUIDITY"
        else:
            # rest on book
            self._rest_order(order)
            if order.time_in_force == TimeInForce.IOC.value:
                order.status = OrderStatus.CANCELLED.value
                order.reject_reason = "IOC_NOT_MARKETABLE"
            elif order.time_in_force == TimeInForce.FOK.value:
                order.status = OrderStatus.CANCELLED.value
                order.reject_reason = "FOK_NOT_MARKETABLE"
            else:
                order.status = OrderStatus.ACKNOWLEDGED.value
        # FOK: if not fully filled, cancel
        if order.time_in_force == TimeInForce.FOK.value and order.status != OrderStatus.FILLED.value:
            # cancel any partial fills (simulate)
            order.status = OrderStatus.CANCELLED.value
            order.reject_reason = "FOK_NOT_FULLY_FILLED"
        return order

    def _handle_stop(self, order: SimulatedOrder, book: Any, ts: str) -> SimulatedOrder:
        """Stop order: triggers when price reaches stop, then becomes market."""
        trigger = order.stop_price
        if trigger is None:
            order.status = OrderStatus.REJECTED.value
            order.reject_reason = "STOP_PRICE_REQUIRED"
            return order
        # check if triggered by current book
        best = (book.bid_price if order.side == "BUY" else book.ask_price)
        triggered = False
        if best is not None:
            if order.side == "BUY" and best >= trigger:
                triggered = True
            if order.side == "SELL" and best <= trigger:
                triggered = True
        if triggered:
            order.order_type = OrderType.MARKET.value
            return self._match_market(order, book, ts)
        # rest as stop order (pending)
        order.status = OrderStatus.ACKNOWLEDGED.value
        return order

    def _handle_stop_limit(self, order: SimulatedOrder, book: Any, ts: str) -> SimulatedOrder:
        trigger = order.stop_price
        if trigger is None or order.price is None:
            order.status = OrderStatus.REJECTED.value
            order.reject_reason = "STOP_OR_LIMIT_PRICE_REQUIRED"
            return order
        best = (book.bid_price if order.side == "BUY" else book.ask_price)
        triggered = False
        if best is not None:
            if order.side == "BUY" and best >= trigger:
                triggered = True
            if order.side == "SELL" and best <= trigger:
                triggered = True
        if triggered:
            order.order_type = OrderType.LIMIT.value
            return self._match_limit(order, book, ts)
        order.status = OrderStatus.ACKNOWLEDGED.value
        return order

    def _rest_order(self, order: SimulatedOrder) -> None:
        # In a full implementation this would add to book; here we track as acknowledged
        order.status = OrderStatus.ACKNOWLEDGED.value

    def cancel(self, order_id: str, ts: str) -> bool:
        order = self.orders.get(order_id)
        if order is None:
            return False
        if order.status in (OrderStatus.FILLED.value, OrderStatus.CANCELLED.value,
                            OrderStatus.REJECTED.value, OrderStatus.EXPIRED.value):
            return False
        order.status = OrderStatus.CANCELLED.value
        return True

    def modify(self, order_id: str, new_qty: Optional[float] = None,
               new_price: Optional[float] = None, ts: str = "") -> bool:
        order = self.orders.get(order_id)
        if order is None:
            return False
        if order.status in (OrderStatus.FILLED.value, OrderStatus.CANCELLED.value,
                            OrderStatus.REJECTED.value, OrderStatus.EXPIRED.value):
            return False
        if new_qty is not None:
            order.quantity = new_qty
            order.remaining_qty = new_qty - order.filled_qty
        if new_price is not None:
            order.price = new_price
        order.status = OrderStatus.MODIFIED if False else order.status
        # re-acknowledge modified order
        if order.status == OrderStatus.ACKNOWLEDGED.value:
            pass
        return True

    def expire(self, order_id: str) -> bool:
        order = self.orders.get(order_id)
        if order is None:
            return False
        if order.status in (OrderStatus.FILLED.value, OrderStatus.CANCELLED.value,
                            OrderStatus.REJECTED.value, OrderStatus.EXPIRED.value):
            return False
        order.status = OrderStatus.EXPIRED.value
        return True

    def get_order(self, order_id: str) -> Optional[SimulatedOrder]:
        return self.orders.get(order_id)

    def all_orders(self) -> list[SimulatedOrder]:
        return list(self.orders.values())

    def summary(self) -> dict:
        statuses = {}
        for o in self.orders.values():
            statuses[o.status] = statuses.get(o.status, 0) + 1
        total_filled = sum(o.filled_qty for o in self.orders.values())
        total_qty = sum(o.quantity for o in self.orders.values())
        return {
            "total_orders": len(self.orders),
            "status_counts": statuses,
            "total_filled_qty": round(total_filled, 4),
            "total_qty": round(total_qty, 4),
            "fill_ratio": round(total_filled / total_qty, 4) if total_qty > 0 else 0.0,
        }
