"""Throughput benchmark — 10,000 synthetic TEST_ONLY daily bars."""
import time, json, resource, sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

NAUTILUS_VERSION = "2.0.0rc11"
OUT = Path(__file__).resolve().parent / "out"


def main(n=10000):
    import nautilus_trader
    from nautilus_trader.backtest import BacktestEngine, BacktestEngineConfig
    from nautilus_trader.model import (Equity, Venue, Money, Price, Quantity, Bar, BarType,
        BarSpecification, BarAggregation, PriceType, OmsType, AccountType, Currency,
        InstrumentId, Symbol, TraderId, StrategyId, OrderSide, AggregationSource)
    from nautilus_trader.trading import Strategy, StrategyConfig
    from nautilus_trader.execution import FixedFeeModel

    INR = Currency.from_str("INR"); venue = Venue("XNSE"); sym = Symbol("RELIANCE")
    iid = InstrumentId(sym, venue); now = time.time_ns()
    inst = Equity(iid, sym, INR, 2, Price(0.01, 2), now, now, lot_size=Quantity(1, 0))
    spec = BarSpecification(1, BarAggregation.DAY, PriceType.LAST)
    bt = BarType(iid, spec, AggregationSource.EXTERNAL)
    base = int(datetime(2020, 1, 1, tzinfo=timezone.utc).timestamp() * 1e9)
    bars = []
    px = 1000.0
    for i in range(n):
        px = px * (1.0002 + 0.004 * (((i % 7) - 3) / 3.0))
        o, c = px * 0.999, px
        ts = base + i * 86400 * 10**9
        bars.append(Bar(bt, Price(round(o, 2), 2), Price(round(max(o, c) * 1.003, 2), 2),
                        Price(round(min(o, c) * 0.997, 2), 2), Price(round(c, 2), 2),
                        Quantity(100000, 0), ts, ts))

    class S(Strategy):
        def __init__(self, cfg=None):
            super().__init__(cfg); self.n = 0; self.in_pos = False
        def on_start(self):
            self.subscribe_bars(bt)
        def on_bar(self, bar):
            self.n += 1
            if not self.in_pos and self.n % 50 == 2:
                self.submit_order(self.order_factory.market(iid, OrderSide.BUY, Quantity(10, 0)))
                self.in_pos = True
            elif self.in_pos and self.n % 50 == 20:
                self.submit_order(self.order_factory.market(iid, OrderSide.SELL, Quantity(10, 0)))
                self.in_pos = False

    eng = BacktestEngine(BacktestEngineConfig(trader_id=TraderId("ALPHA-BENCH-001")))
    eng.add_venue(venue, OmsType.NETTING, AccountType.CASH, [Money(100000.0, INR)], base_currency=INR,
                  fee_model=FixedFeeModel(Money(20.0, INR)))
    eng.add_instrument(inst); eng.add_data(bars)
    eng.add_strategy(S(StrategyConfig(strategy_id=StrategyId("BENCH-001"))))
    t0 = time.time(); eng.run(); run_s = time.time() - t0
    res = eng.get_result()
    peak = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 1)
    out = {"bars": n, "engine_version": nautilus_trader.__version__, "run_secs": round(run_s, 4),
           "bars_per_sec": round(n / max(run_s, 1e-6), 1), "peak_rss_mb": peak,
           "total_orders": res.total_orders, "iterations": res.iterations,
           "note": "TEST_ONLY synthetic bars, SIMULATION_ONLY"}
    OUT.mkdir(exist_ok=True)
    (OUT / "throughput.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(json.dumps(out))
    eng.dispose()


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 10000)
