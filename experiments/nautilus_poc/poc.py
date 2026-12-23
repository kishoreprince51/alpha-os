"""Isolated NautilusTrader 2.0.0rc11 proof of concept — Alpha OS Phase 2A.

SIMULATION_ONLY. Uses a synthetic TEST_ONLY fixture (not market data).
No broker, no live trading, no writes to Alpha OS records.
"""
from __future__ import annotations

import json, os, sys, time, uuid, hashlib
from datetime import datetime, timezone, timedelta
from decimal import Decimal
from pathlib import Path

NAUTILUS_VERSION = "2.0.0rc11"
HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "fixtures" / "test_only_RELIANCE_daily.csv"
OUT = HERE / "out"
OUT.mkdir(exist_ok=True)


def make_fixture():
    """Deterministic TEST_ONLY daily OHLCV fixture — NOT market data."""
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    bars = []
    price = 1000.0
    day = datetime(2026, 1, 5, 9, 15, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    for i in range(60):
        # deterministic wave + drift, never claimed as real prices
        drift = 0.004 if (i // 15) % 2 == 0 else -0.003
        wave = 0.01 * ((i % 7) - 3) / 3.0
        o = round(price, 2)
        c = round(price * (1 + drift + wave), 2)
        h = round(max(o, c) * 1.006, 2)
        l = round(min(o, c) * 0.994, 2)
        v = 100000 + (i % 5) * 25000
        bars.append((day.strftime("%Y-%m-%dT%H:%M:%S+05:30"), o, h, l, c, v))
        price = c
        day = day + timedelta(days=1)
        while day.weekday() >= 5:
            day = day + timedelta(days=1)
    with open(FIXTURE, "w", encoding="utf-8") as f:
        f.write("# TEST_ONLY SYNTHETIC FIXTURE — NOT MARKET DATA — NOT FOR STRATEGY VALIDATION\n")
        f.write("ts,open,high,low,close,volume\n")
        for b in bars:
            f.write(",".join(str(x) for x in b) + "\n")
    return len(bars)


def run_simulation():
    import nautilus_trader
    from nautilus_trader.backtest import BacktestEngine, BacktestEngineConfig
    from nautilus_trader.model import (
        Equity, Venue, Money, Price, Quantity, Bar, BarType, BarSpecification,
        BarAggregation, PriceType, OmsType, AccountType, Currency, InstrumentId,
        Symbol, TraderId, StrategyId, OrderSide, TimeInForce, AggregationSource,
    )
    from nautilus_trader.trading import Strategy, StrategyConfig
    from nautilus_trader.execution import FixedFeeModel

    assert nautilus_trader.__version__ == NAUTILUS_VERSION, nautilus_trader.__version__

    n_bars = make_fixture()
    INR = Currency.from_str("INR")
    venue = Venue("XNSE")
    symbol = Symbol("RELIANCE")
    instrument_id = InstrumentId(symbol, venue)
    now_ns = time.time_ns()
    instrument = Equity(
        instrument_id=instrument_id,
        raw_symbol=symbol,
        currency=INR,
        price_precision=2,
        price_increment=Price(0.01, 2),
        ts_event=now_ns,
        ts_init=now_ns,
        isin="INE002A01018",
        lot_size=Quantity(1, 0),
    )

    spec = BarSpecification(1, BarAggregation.DAY, PriceType.LAST)
    bar_type = BarType(instrument_id, spec, AggregationSource.EXTERNAL)

    bars = []
    with open(FIXTURE, encoding="utf-8") as f:
        for line in f:
            if line.startswith("#") or line.startswith("ts,"):
                continue
            ts_s, o, h, l, c, v = line.strip().split(",")
            dt = datetime.fromisoformat(ts_s)
            ts = int(dt.timestamp() * 1_000_000_000)
            bars.append(Bar(
                bar_type=bar_type,
                open=Price(float(o), 2), high=Price(float(h), 2),
                low=Price(float(l), 2), close=Price(float(c), 2),
                volume=Quantity(float(v), 0), ts_event=ts, ts_init=ts,
            ))

    class BuyHold(Strategy):
        def __init__(self, config=None):
            super().__init__(config)
            self.count = 0
            self.entered = False
            self.exited = False

        def on_start(self):
            self.instrument = self.cache.instrument(instrument_id)
            self.subscribe_bars(bar_type)

        def on_bar(self, bar: Bar):
            self.count += 1
            print("ON_BAR", self.count, float(bar.close), flush=True)
            if not self.entered and self.count == 2:
                qty = Quantity(10, 0)
                order = self.order_factory.market(
                    instrument_id=instrument_id,
                    order_side=OrderSide.BUY,
                    quantity=qty,
                )
                self.submit_order(order)
                self.entered = True
            elif self.entered and not self.exited and self.count == 31:
                order = self.order_factory.market(
                    instrument_id=instrument_id,
                    order_side=OrderSide.SELL,
                    quantity=Quantity(10, 0),
                )
                self.submit_order(order)
                self.exited = True

    strategy = BuyHold(StrategyConfig(strategy_id=StrategyId("POC-BUYHOLD-001")))
    engine = BacktestEngine(BacktestEngineConfig(
        trader_id=TraderId("ALPHA-POC-001"),
    ))
    fee_model = FixedFeeModel(Money(20.0, INR))  # flat Rs 20 per side (simulated assumption)
    engine.add_venue(
        venue=venue,
        oms_type=OmsType.NETTING,
        account_type=AccountType.CASH,
        starting_balances=[Money(100000.0, INR)],
        base_currency=INR,
        fee_model=fee_model,
    )
    engine.add_instrument(instrument)
    engine.add_data(bars)
    engine.add_strategy(strategy)

    t0 = time.time()
    engine.run()
    elapsed = time.time() - t0

    result = engine.get_result()
    orders = engine.generate_orders_report()
    fills = engine.generate_fills_report()
    positions = engine.generate_positions_report()
    account = engine.generate_account_report(venue=venue)

    def to_records(df):
        if df is None:
            return []
        try:
            return json.loads(df.to_json(orient="records", date_format="iso"))
        except Exception:
            return [str(df)]

    run_id = str(uuid.uuid4())
    payload = {
        "run_id": run_id,
        "environment": "SIMULATION_ONLY",
        "strategy_id": "POC-BUYHOLD-001",
        "strategy_version": "0.1.0-poc",
        "engine": {"name": "nautilus_trader", "version": nautilus_trader.__version__},
        "dataset": {
            "dataset_id": hashlib.sha256(FIXTURE.read_bytes()).hexdigest()[:16],
            "classification": "TEST_ONLY",
            "source": "SYNTHETIC_DETERMINISTIC_FIXTURE",
            "exchange": "XNSE (simulated venue)",
            "instrument": "RELIANCE",
            "instrument_type": "EQUITY",
            "frequency": "1D",
            "rows": n_bars,
        },
        "simulation": {
            "start": bars[0].ts_event, "end": bars[-1].ts_event,
            "config_hash": hashlib.sha256(json.dumps({
                "initial_capital": 100000, "fee": "20 INR fixed per fill",
                "slippage": "none (DefaultFillModel)", "version": nautilus_trader.__version__,
            }, sort_keys=True).encode()).hexdigest()[:16],
            "initial_simulated_capital": 100000.0,
            "currency": "INR",
            "elapsed_secs": round(elapsed, 4),
        },
        "summary": result.summary if hasattr(result, "summary") else {},
        "stats_pnls": result.stats_pnls if hasattr(result, "stats_pnls") else {},
        "total_orders": result.total_orders if hasattr(result, "total_orders") else None,
        "total_positions": result.total_positions if hasattr(result, "total_positions") else None,
        "orders": to_records(orders),
        "fills": to_records(fills),
        "positions": to_records(positions),
        "account": to_records(account),
    }
    out_file = OUT / f"poc_result_{run_id[:8]}.json"
    out_file.write_text(json.dumps(payload, indent=2, default=str), encoding="utf-8")
    engine.dispose()
    return out_file, payload


if __name__ == "__main__":
    f, p = run_simulation()
    print("POC_OK", f)
    print("orders", len(p["orders"]), "fills", len(p["fills"]), "positions", len(p["positions"]))
    print("summary", json.dumps(p["summary"])[:400])
