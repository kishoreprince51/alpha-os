"""Tests for the native event-driven replay and execution simulation engine."""
import pytest

from alpha.replay.events import (
    MarketEvent, OrderEvent, EventProcessor, ReplaySession, DataFidelity, ReplayState,
)
from alpha.replay.orderbook import OrderBook
from alpha.replay.matching import MatchingEngine, SimulatedOrder
from alpha.replay.queue import QueueModel
from alpha.replay.latency import LatencyModel
from alpha.replay.slippage import SlippageModel
from alpha.replay.analytics import ExecutionAnalytics
from alpha.replay.ingestion import ingest_events, validate_dataset, detect_fidelity_from_records


# ── Event processing ──────────────────────────────────────────────────────────

def test_event_processor_accepts_valid_event():
    ep = EventProcessor()
    ev = MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:15:00+05:30",
                     sequence=1, symbol="RELIANCE", payload={"price": 100.0})
    r = ep.add_market_event(ev)
    assert r["accepted"] is True
    assert ep.total_events == 1


def test_event_processor_detects_duplicate_hash():
    ep = EventProcessor()
    ev1 = MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:15:00+05:30",
                      sequence=1, symbol="RELIANCE", payload={"price": 100.0})
    ev2 = MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:15:00+05:30",
                      sequence=1, symbol="RELIANCE", payload={"price": 100.0})
    r1 = ep.add_market_event(ev1)
    r2 = ep.add_market_event(ev2)
    assert r1["accepted"] is True
    assert r2["accepted"] is False
    assert r2["reason"] == "DUPLICATE_EVENT"


def test_event_processor_detects_duplicate_sequence():
    ep = EventProcessor()
    ev1 = MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:15:00+05:30",
                      sequence=1, symbol="RELIANCE", payload={"price": 100.0})
    ev2 = MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:16:00+05:30",
                      sequence=1, symbol="RELIANCE", payload={"price": 100.5})
    ep.add_market_event(ev1)
    r2 = ep.add_market_event(ev2)
    assert r2["accepted"] is False
    assert "DUPLICATE" in r2["reason"]


def test_event_processor_rejects_invalid_timestamp():
    ep = EventProcessor()
    ev = MarketEvent(event_type="TRADE", timestamp="not-a-date",
                     sequence=1, symbol="RELIANCE", payload={})
    r = ep.add_market_event(ev)
    assert r["accepted"] is False
    assert r["reason"] == "INVALID_TIMESTAMP"


def test_event_processor_detects_missing_sequences():
    ep = EventProcessor()
    for seq in [1, 2, 5]:
        ep.add_market_event(MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:15:00+05:30",
                                       sequence=seq, symbol="RELIANCE", payload={}))
    missing = ep.detect_missing_sequences()
    assert len(missing) == 2  # seq 3, 4


def test_event_processor_chronological_sort():
    ep = EventProcessor()
    ep.add_market_event(MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:16:00+05:30",
                                   sequence=2, symbol="R", payload={}))
    ep.add_market_event(MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:15:00+05:30",
                                   sequence=1, symbol="R", payload={}))
    ep.sort_events()
    evs = ep.get_events()
    assert evs[0].sequence == 1
    assert evs[1].sequence == 2


def test_event_processor_process_all():
    ep = EventProcessor()
    for seq in [1, 2]:
        ep.add_market_event(MarketEvent(event_type="TRADE", timestamp="2026-01-01T09:15:00+05:30",
                                       sequence=seq, symbol="R", payload={}))
    ep.sort_events()
    count = ep.process_all()
    assert count == 2
    assert ep.is_complete


def test_replay_session_load_and_process():
    rs = ReplaySession("s1", seed=42)
    rs.load_events([
        {"event_type": "TRADE", "timestamp": "2026-01-01T09:15:00+05:30", "sequence": 1, "symbol": "R", "payload": {}},
        {"event_type": "TRADE", "timestamp": "2026-01-01T09:16:00+05:30", "sequence": 2, "symbol": "R", "payload": {}},
    ])
    rs.start()
    count = rs.processor.process_all()
    rs.events_processed = count
    from alpha.replay.events import ReplayState
    rs.state = ReplayState.COMPLETED
    assert rs.to_dict()["events_processed"] == 2
    assert rs.to_dict()["state"] == "COMPLETED"


def test_replay_session_pause_resume():
    rs = ReplaySession("s2")
    rs.start()
    rs.pause()
    assert rs.is_paused
    rs.resume()
    assert not rs.is_paused


def test_replay_session_cancel():
    rs = ReplaySession("s3")
    rs.start()
    rs.cancel()
    assert rs.is_cancelled


# ── Order book ────────────────────────────────────────────────────────────────

def test_orderbook_level1():
    ob = OrderBook("R", "LEVEL_1")
    ob.apply_snapshot({"bids": [{"price": 100, "quantity": 50}], "asks": [{"price": 100.5, "quantity": 60}]},
                     1, "2026-01-01T09:15:00+05:30")
    assert ob.best_bid.price == 100
    assert ob.best_ask.price == 100.5
    assert ob.spread == 0.5
    assert ob.mid_price == 100.25
    assert ob.bid_qty == 50
    assert ob.ask_qty == 60


def test_orderbook_level2_depth():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [{"price": 100, "quantity": 50}, {"price": 99.5, "quantity": 100}],
                      "asks": [{"price": 100.5, "quantity": 60}, {"price": 101, "quantity": 80}]},
                     1, "2026-01-01T09:15:00+05:30")
    d = ob.depth_aggregation(2)
    assert d["bid_depth_qty"] == 150.0
    assert d["ask_depth_qty"] == 140.0
    assert "imbalance" in d


def test_orderbook_delta_apply():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [{"price": 100, "quantity": 50}], "asks": [{"price": 100.5, "quantity": 60}]},
                     1, "ts1")
    ok = ob.apply_delta({"bids": [{"price": 100, "quantity": 30}], "asks": []}, 2, "ts2")
    assert ok is True
    assert ob.bids[100.0].quantity == 30.0


def test_orderbook_delta_rejects_stale():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [{"price": 100, "quantity": 50}], "asks": []}, 5, "ts1")
    ok = ob.apply_delta({"bids": [{"price": 100, "quantity": 30}]}, 3, "ts2")
    assert ok is False


def test_orderbook_level3_order_tracking():
    ob = OrderBook("R", "LEVEL_3")
    ob.apply_snapshot({"bids": [], "asks": []}, 0, "ts")
    ob.add_order("BUY", "ord-1", 100.0, 50.0)
    assert ob.bids[100.0].quantity == 50.0
    assert ob.bids[100.0].order_count == 1
    ob.cancel_order("BUY", "ord-1")
    assert 100.0 not in ob.bids


def test_orderbook_level3_disabled_for_lower_fidelity():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [], "asks": []}, 0, "ts")
    ob.add_order("BUY", "ord-1", 100.0, 50.0)
    assert 100.0 not in ob.bids  # no-op for non-L3


def test_detect_fidelity():
    from alpha.replay.orderbook import OrderBook
    assert OrderBook.detect_fidelity({"order_id": "x"}) == "LEVEL_3"
    assert OrderBook.detect_fidelity({"bids": [{"price": 1, "quantity": 2}, {"price": 3, "quantity": 4}]}) == "LEVEL_2"
    assert OrderBook.detect_fidelity({"bid_price": 100}) == "LEVEL_1"
    assert OrderBook.detect_fidelity({"price": 100, "quantity": 10, "side": "BUY"}) == "TRADE_ONLY"


# ── Matching engine ───────────────────────────────────────────────────────────

def test_matching_market_order_fill():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [{"price": 100, "quantity": 50}], "asks": [{"price": 100.5, "quantity": 60}]},
                     1, "ts")
    engine = MatchingEngine()
    order = SimulatedOrder(order_id="o1", symbol="R", side="BUY", order_type="MARKET", quantity=30)
    result = engine.submit(order, ob, "ts")
    assert result.status == "FILLED"
    assert result.filled_qty == 30
    assert result.avg_fill_price == 100.5


def test_matching_market_order_partial_fill():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [], "asks": [{"price": 100.5, "quantity": 10}]}, 1, "ts")
    engine = MatchingEngine()
    order = SimulatedOrder(order_id="o1", symbol="R", side="BUY", order_type="MARKET", quantity=30)
    result = engine.submit(order, ob, "ts")
    assert result.status == "PARTIALLY_FILLED"
    assert result.filled_qty == 10


def test_matching_market_order_no_liquidity():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [], "asks": []}, 1, "ts")
    engine = MatchingEngine()
    order = SimulatedOrder(order_id="o1", symbol="R", side="BUY", order_type="MARKET", quantity=30)
    result = engine.submit(order, ob, "ts")
    assert result.status == "REJECTED"
    assert result.reject_reason == "NO_LIQUIDITY"


def test_matching_limit_order_rest():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [{"price": 100, "quantity": 50}], "asks": [{"price": 100.5, "quantity": 60}]},
                     1, "ts")
    engine = MatchingEngine()
    order = SimulatedOrder(order_id="o1", symbol="R", side="BUY", order_type="LIMIT", quantity=10, price=99.0)
    result = engine.submit(order, ob, "ts")
    assert result.status == "ACKNOWLEDGED"  # resting


def test_matching_cancel():
    engine = MatchingEngine()
    order = SimulatedOrder(order_id="o1", symbol="R", side="BUY", order_type="LIMIT", quantity=10, price=99.0)
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [], "asks": []}, 1, "ts")
    engine.submit(order, ob, "ts")
    assert engine.cancel("o1", "ts") is True
    assert engine.get_order("o1").status == "CANCELLED"


def test_matching_fok_not_filled():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [], "asks": [{"price": 100.5, "quantity": 5}]}, 1, "ts")
    engine = MatchingEngine()
    order = SimulatedOrder(order_id="o1", symbol="R", side="BUY", order_type="MARKET", quantity=30,
                           time_in_force="FOK")
    result = engine.submit(order, ob, "ts")
    assert result.status == "CANCELLED"


# ── Queue model ───────────────────────────────────────────────────────────────

def test_queue_disabled_for_candle():
    qm = QueueModel("TRADE_ONLY")
    est = qm.estimate("o1", 100.0, "BUY", 10, None)
    assert est.model == "DISABLED"
    assert est.confidence == "NONE"


def test_queue_market_by_price():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [{"price": 100, "quantity": 50}], "asks": []}, 1, "ts")
    qm = QueueModel("LEVEL_2")
    est = qm.estimate("o1", 100.0, "BUY", 10, ob)
    assert est.model == "MARKET_BY_PRICE"
    assert est.confidence == "MEDIUM"


def test_queue_order_level():
    ob = OrderBook("R", "LEVEL_3")
    ob.apply_snapshot({"bids": [], "asks": []}, 0, "ts")
    ob.add_order("BUY", "o1", 100.0, 10.0)
    ob.add_order("BUY", "o2", 100.0, 20.0)
    qm = QueueModel("LEVEL_3")
    est = qm.estimate("o2", 100.0, "BUY", 20, ob)
    assert est.model == "ORDER_LEVEL"
    assert est.quantity_ahead == 10.0  # o1 ahead


def test_queue_depletion():
    ob = OrderBook("R", "LEVEL_2")
    ob.apply_snapshot({"bids": [{"price": 100, "quantity": 50}], "asks": []}, 1, "ts")
    qm = QueueModel("LEVEL_2")
    qm.estimate("o1", 100.0, "BUY", 10, ob)
    r = qm.update_depletion("o1", 20.0)
    assert r["remaining_ahead"] >= 0


# ── Latency ───────────────────────────────────────────────────────────────────

def test_latency_fixed():
    lm = LatencyModel({"feed_model": "FIXED", "feed_fixed_ms": 5.0}, seed=42)
    rec = lm.simulate("2026-01-01T09:15:00+05:30")
    assert rec.feed_latency_ms == 5.0
    assert rec.label == "SIMULATED"
    assert rec.total_latency_ms > 0


def test_latency_deterministic_seed():
    lm1 = LatencyModel({"feed_model": "UNIFORM", "feed_min_ms": 1, "feed_max_ms": 10}, seed=42)
    lm2 = LatencyModel({"feed_model": "UNIFORM", "feed_min_ms": 1, "feed_max_ms": 10}, seed=42)
    r1 = lm1.simulate("2026-01-01T09:15:00+05:30")
    r2 = lm2.simulate("2026-01-01T09:15:00+05:30")
    assert r1.feed_latency_ms == r2.feed_latency_ms


def test_latency_stress_test():
    lm = LatencyModel({}, seed=42)
    r = lm.stress_test(50, "high_latency")
    assert r["n"] == 50
    assert r["label"] == "SIMULATED"


# ── Slippage ──────────────────────────────────────────────────────────────────

def test_slippage_buy_above_ref():
    sm = SlippageModel({"spread_bps": 6.0}, seed=42)
    r = sm.compute_slippage("BUY", 100, 100.0)
    assert r["fill_price"] > 100.0
    assert r["label"] == "SIMULATED"
    assert r["total_slippage_rs"] > 0


def test_slippage_sell_below_ref():
    sm = SlippageModel({"spread_bps": 6.0}, seed=42)
    r = sm.compute_slippage("SELL", 100, 100.0)
    assert r["fill_price"] < 100.0


def test_slippage_charges_delegate():
    sm = SlippageModel({}, seed=42)
    ch = sm.charges("BUY", 10, 100.0, "INTRADAY", "EQ", "2026-11-20")
    assert "total" in ch
    assert ch["total"] > 0


# ── Analytics ─────────────────────────────────────────────────────────────────

def test_analytics_basic():
    ea = ExecutionAnalytics()
    r = ea.compute(
        orders=[{"order_id": "o1", "symbol": "R", "status": "FILLED", "quantity": 30, "filled_qty": 30, "avg_fill_price": 100.5},
                {"order_id": "o2", "symbol": "R", "status": "REJECTED", "quantity": 20, "filled_qty": 0}],
        fills=[{"slippage_rs": 5.0, "ref_price": 100.0}],
        latency_records=[{"ack_latency_ms": 2, "total_latency_ms": 13}],
        start_equity=100000,
    )
    assert r["fill_ratio"] == 0.6
    assert r["rejection_rate"] == 0.5
    assert r["total_orders"] == 2


# ── Ingestion ─────────────────────────────────────────────────────────────────

def test_ingest_events_valid():
    r = ingest_events([{"event_type": "TRADE", "timestamp": "2026-01-01T09:15:00+05:30",
                        "sequence": 1, "symbol": "R", "payload": {"price": 100}}], "TEST")
    assert r["provenance"]["valid_count"] == 1
    assert r["provenance"]["error_count"] == 0


def test_ingest_events_invalid():
    r = ingest_events([{"event_type": "TRADE", "timestamp": "bad", "sequence": 1, "symbol": "R"}], "TEST")
    assert r["provenance"]["error_count"] == 1


def test_validate_dataset_level3_requires_order_ids():
    r = validate_dataset({"dataset_id": "d1", "source": "X", "fidelity": "LEVEL_3", "has_order_ids": False})
    assert r["valid"] is False
    r2 = validate_dataset({"dataset_id": "d1", "source": "X", "fidelity": "LEVEL_3", "has_order_ids": True})
    assert r2["valid"] is True


def test_detect_fidelity_from_records():
    recs = [{"event_type": "TRADE", "price": 100, "quantity": 10, "side": "BUY"}]
    assert detect_fidelity_from_records(recs) == "TRADE_ONLY"
    recs2 = [{"bids": [{"price": 1, "quantity": 2}, {"price": 3, "quantity": 4}], "asks": []}]
    assert detect_fidelity_from_records(recs2) == "LEVEL_2"


# ── Determinism ───────────────────────────────────────────────────────────────

def test_deterministic_replay():
    rs1 = ReplaySession("d1", seed=42)
    rs2 = ReplaySession("d2", seed=42)
    events = [{"event_type": "TRADE", "timestamp": "2026-01-01T09:15:00+05:30", "sequence": 1, "symbol": "R", "payload": {}}]
    rs1.load_events(events)
    rs2.load_events(events)
    rs1.start()
    rs2.start()
    c1 = rs1.processor.process_all()
    c2 = rs2.processor.process_all()
    assert c1 == c2
