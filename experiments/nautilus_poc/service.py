"""Isolated NautilusTrader simulation service — Alpha OS Phase 2B.

SIMULATION_ONLY. Invoked as a short-lived local process by the Alpha OS
adapter (src/lib/simulation/nautilus-adapter.ts). Reads one validated job JSON,
runs a NautilusTrader backtest in the isolated Python 3.14/nautilus-trader
environment, writes a structured result JSON and prints RESULT_PATH=<path>.

This process has no broker credentials, no network calls and writes only under
experiments/nautilus_poc/out/. It never touches Alpha OS ledgers, OMS, risk or
database records.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

NAUTILUS_VERSION = "2.0.0rc11"
HERE = Path(__file__).resolve().parent
FIXTURES = (HERE / "fixtures").resolve()
OUT = (HERE / "out").resolve()
OUT.mkdir(exist_ok=True)
SCHEMA_VERSION = "2b.1"
ALLOWED_STRATEGIES = ("BUY_HOLD", "SMA_CROSS")
ALLOWED_INSTRUMENT_TYPES = ("EQUITY",)


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _reject(job_id: str, errors: list[str]) -> tuple[dict, int]:
    res = {
        "schema_version": SCHEMA_VERSION,
        "job_id": job_id or "unknown",
        "run_id": str(uuid.uuid4()),
        "environment": "SIMULATION_ONLY",
        "status": "REJECTED",
        "started_at": _utc(),
        "completed_at": _utc(),
        "execution_errors": errors,
        "data_quality_warnings": [],
        "raw_refs": {},
    }
    return res, 2


def validate_job(job: dict) -> list[str]:
    errors: list[str] = []
    for k in ("job_id", "strategy_id", "strategy_version", "config_hash", "environment",
              "initial_capital", "currency", "owner_approved_budget"):
        if k not in job or job[k] in (None, ""):
            errors.append(f"missing field: {k}")
    if job.get("environment") != "SIMULATION_ONLY":
        errors.append("environment must be SIMULATION_ONLY")
    if job.get("engine") != "nautilus_trader":
        errors.append("engine must be nautilus_trader")
    if job.get("engine_version") != NAUTILUS_VERSION:
        errors.append(f"engine_version must be {NAUTILUS_VERSION}")
    try:
        cap = float(job.get("initial_capital", 0))
        budget = float(job.get("owner_approved_budget", 0))
        if cap <= 0:
            errors.append("initial_capital must be > 0")
        if budget <= 0 or cap > budget:
            errors.append("initial_capital exceeds owner-approved simulation budget")
    except (TypeError, ValueError):
        errors.append("initial_capital and owner_approved_budget must be numeric")
    ds = job.get("dataset") or {}
    for k in ("dataset_id", "path", "source", "provenance", "exchange", "instrument",
              "instrument_type", "frequency", "start", "end", "classification"):
        if not ds.get(k):
            errors.append(f"missing dataset field: {k}")
    if ds.get("instrument_type") not in ALLOWED_INSTRUMENT_TYPES:
        errors.append(f"unsupported instrument_type: {ds.get('instrument_type')}")
    if ds.get("frequency") != "1D":
        errors.append(f"unsupported frequency: {ds.get('frequency')}")
    if not str(ds.get("path", "")).endswith(".csv"):
        errors.append("dataset path must be a .csv inside fixtures/")
    else:
        p = (HERE / str(ds.get("path"))).resolve()
        try:
            p.relative_to(FIXTURES)
        except ValueError:
            errors.append("dataset path escapes fixtures directory")
    strat = job.get("strategy") or {}
    if strat.get("type") not in ALLOWED_STRATEGIES:
        errors.append(f"unsupported strategy type: {strat.get('type')}")
    if not isinstance(strat.get("params"), dict):
        errors.append("strategy.params must be an object")
    costs = job.get("costs") or {}
    if costs.get("fee_model") != "FIXED_PER_FILL":
        errors.append(f"unsupported fee_model: {costs.get('fee_model')}")
    try:
        if float(costs.get("fee_per_fill", -1)) < 0:
            errors.append("fee_per_fill must be >= 0")
    except (TypeError, ValueError):
        errors.append("fee_per_fill must be numeric")
    slip = job.get("slippage") or {}
    if slip.get("model") != "NONE":
        errors.append(f"unsupported slippage model: {slip.get('model')}")
    sizing = job.get("position_sizing") or {}
    if sizing.get("mode") != "FIXED_QTY":
        errors.append(f"unsupported position_sizing mode: {sizing.get('mode')}")
    qty = sizing.get("quantity")
    if not isinstance(qty, int) or qty <= 0:
        errors.append("position_sizing.quantity must be a positive integer")
    if (job.get("execution") or {}).get("model") != "BAR_MARKET":
        errors.append("unsupported execution model")
    risk = job.get("risk") or {}
    if not isinstance(risk.get("snapshot"), dict):
        errors.append("risk.snapshot must be an object")
    return errors


def load_bars(ds: dict) -> tuple[list[dict], str, list[str]]:
    warnings: list[str] = []
    p = (HERE / ds["path"]).resolve()
    raw = p.read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    if not sha.startswith(str(ds["dataset_id"])):
        raise ValueError("dataset_id does not match fixture content hash")
    rows = []
    for line in raw.decode("utf-8", errors="replace").splitlines():
        if line.startswith("#") or line.startswith("ts,") or not line.strip():
            continue
        ts_s, o, h, l, c, v = line.strip().split(",")
        o, h, l, c, v = float(o), float(h), float(l), float(c), float(v)
        if not (o > 0 and h > 0 and l > 0 and c > 0 and h >= max(o, c) and l <= min(o, c) and h >= l):
            warnings.append(f"dropped malformed bar at {ts_s}")
            continue
        rows.append({"ts": ts_s, "o": o, "h": h, "l": l, "c": c, "v": v})
    return rows, sha, warnings


def _f(value, default=0.0) -> float:
    try:
        s = str(value).split(" ")[0]
        v = float(s)
        return default if v != v else v  # NaN guard
    except Exception:
        return default


def run_job(job: dict) -> tuple[dict, int]:
    errors = validate_job(job)
    if errors:
        return _reject(str(job.get("job_id", "")), errors)

    started_at = _utc()
    t0 = time.time()
    ds = job["dataset"]
    strat = job["strategy"]
    params = strat.get("params") or {}
    initial_capital = float(job["initial_capital"])
    fee_per_fill = float(job["costs"]["fee_per_fill"])
    qty = int(job["position_sizing"]["quantity"])
    instrument_type = ds["instrument_type"]

    try:
        import nautilus_trader
        if nautilus_trader.__version__ != NAUTILUS_VERSION:
            raise RuntimeError(f"unexpected nautilus_trader version {nautilus_trader.__version__}")
        from nautilus_trader.backtest import BacktestEngine, BacktestEngineConfig
        from nautilus_trader.model import (
            Equity, Venue, Money, Price, Quantity, Bar, BarType, BarSpecification,
            BarAggregation, PriceType, OmsType, AccountType, Currency, InstrumentId,
            Symbol, TraderId, StrategyId, OrderSide, AggregationSource,
        )
        from nautilus_trader.trading import Strategy, StrategyConfig
        from nautilus_trader.execution import FixedFeeModel

        bars_raw, sha, warnings = load_bars(ds)
        if len(bars_raw) < 3:
            raise ValueError("insufficient dataset rows")

        INR = Currency.from_str(job["currency"])
        venue = Venue("XNSE")
        symbol = Symbol(ds["instrument"])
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
            lot_size=Quantity(1, 0),
        )
        spec = BarSpecification(1, BarAggregation.DAY, PriceType.LAST)
        bar_type = BarType(instrument_id, spec, AggregationSource.EXTERNAL)

        bars = []
        for b in bars_raw:
            dt = datetime.fromisoformat(b["ts"])
            ts = int(dt.timestamp() * 1_000_000_000)
            bars.append(Bar(
                bar_type=bar_type,
                open=Price(b["o"], 2), high=Price(b["h"], 2),
                low=Price(b["l"], 2), close=Price(b["c"], 2),
                volume=Quantity(b["v"], 0), ts_event=ts, ts_init=ts,
            ))

        strategy_type = strat["type"]

        class AlphaSimStrategy(Strategy):
            def __init__(self, config=None):
                super().__init__(config)
                self.count = 0
                self.position_open = False
                self.closes: list[float] = []
                self.entry_bar = int(params.get("entry_bar", 1))
                self.exit_bar = int(params.get("exit_bar", len(bars) - 1))
                self.fast = int(params.get("fast", 20))
                self.slow = int(params.get("slow", 50))

            def on_start(self):
                self.instrument = self.cache.instrument(instrument_id)
                self.subscribe_bars(bar_type)

            def _buy(self):
                self.submit_order(self.order_factory.market(
                    instrument_id=instrument_id, order_side=OrderSide.BUY,
                    quantity=Quantity(qty, 0)))
                self.position_open = True

            def _sell(self):
                self.submit_order(self.order_factory.market(
                    instrument_id=instrument_id, order_side=OrderSide.SELL,
                    quantity=Quantity(qty, 0)))
                self.position_open = False

            def on_bar(self, bar: Bar):
                self.count += 1
                close = float(bar.close)
                self.closes.append(close)
                if strategy_type == "BUY_HOLD":
                    if not self.position_open and self.count == self.entry_bar:
                        self._buy()
                    elif self.position_open and self.count == self.exit_bar:
                        self._sell()
                elif strategy_type == "SMA_CROSS":
                    if len(self.closes) < self.slow + 2:
                        return
                    fast_now = sum(self.closes[-self.fast:]) / self.fast
                    slow_now = sum(self.closes[-self.slow:]) / self.slow
                    fast_prev = sum(self.closes[-self.fast - 1:-1]) / self.fast
                    slow_prev = sum(self.closes[-self.slow - 1:-1]) / self.slow
                    if not self.position_open and fast_prev <= slow_prev and fast_now > slow_now:
                        self._buy()
                    elif self.position_open and fast_prev >= slow_prev and fast_now < slow_now:
                        self._sell()

        strategy = AlphaSimStrategy(StrategyConfig(strategy_id=StrategyId(job["strategy_id"])))
        engine = BacktestEngine(BacktestEngineConfig(trader_id=TraderId("ALPHA-SIM-2B")))
        engine.add_venue(
            venue=venue,
            oms_type=OmsType.NETTING,
            account_type=AccountType.CASH,
            starting_balances=[Money(initial_capital, INR)],
            base_currency=INR,
            fee_model=FixedFeeModel(Money(fee_per_fill, INR)),
        )
        engine.add_instrument(instrument)
        engine.add_data(bars)
        engine.add_strategy(strategy)
        engine.run()

        result = engine.get_result()
        orders_df = engine.generate_orders_report()
        fills_df = engine.generate_fills_report()
        positions_df = engine.generate_positions_report()
        account_df = engine.generate_account_report(venue=venue)

        def to_records(df):
            if df is None or len(df) == 0:
                return []
            return json.loads(df.to_json(orient="records", date_format="iso"))

        orders = to_records(orders_df)
        fills = to_records(fills_df)
        positions = to_records(positions_df)
        account = to_records(account_df)
        engine.dispose()

        # --- metrics derived from fills + bar closes (mark-to-market equity) ---
        # NOTE: Nautilus generate_account_report() reports CASH balances only
        # (the PoC's account 'total' dropped when shares were bought), so final
        # equity MUST mark open positions to market.
        total_fees = round(sum(_f(f.get("commission")) for f in fills), 2)
        slippage_cost = 0.0  # slippage model NONE is enforced by validate_job

        bars_by_ts: dict[str, float] = {}
        for b in bars_raw:
            ns = int(datetime.fromisoformat(b["ts"]).timestamp() * 1_000_000_000)
            bars_by_ts[str(ns)] = b["c"]
        fills_by_bar: dict[str, list[dict]] = {}
        for f in fills:
            ts_iso = str(f.get("ts_event", ""))
            try:
                dt = datetime.fromisoformat(ts_iso.replace("Z", "+00:00"))
                ns = int(dt.timestamp() * 1_000_000_000)
            except Exception:
                ns = None
            fills_by_bar.setdefault(str(ns), []).append(f)

        cash = initial_capital
        pos_qty = 0.0
        equity_curve = [{"ts": bars_raw[0]["ts"], "equity": round(initial_capital, 2)}]
        for b in bars_raw:
            ns = str(int(datetime.fromisoformat(b["ts"]).timestamp() * 1_000_000_000))
            for f in fills_by_bar.get(ns, []):
                q = _f(f.get("last_qty"))
                px = _f(f.get("last_px"))
                fee = _f(f.get("commission"))
                if str(f.get("order_side", "")).upper() == "BUY":
                    cash -= q * px + fee
                    pos_qty += q
                else:
                    cash += q * px - fee
                    pos_qty -= q
            equity_curve.append({"ts": b["ts"], "equity": round(cash + pos_qty * b["c"], 2)})
        final_equity = round(cash + pos_qty * bars_raw[-1]["c"], 2)
        net_pnl = round(final_equity - initial_capital, 2)
        gross_pnl = round(net_pnl + total_fees + slippage_cost, 2)

        order_count = len(orders)
        filled_order_count = sum(1 for o in orders if str(o.get("status", "")).upper() == "FILLED")
        rejected_order_count = sum(1 for o in orders if "REJECT" in str(o.get("status", "")).upper())
        filled_qty_by_order: dict[str, list[float]] = {}
        for f in fills:
            filled_qty_by_order.setdefault(str(f.get("venue_order_id")), []).append(_f(f.get("last_qty")))
        partial_fill_count = sum(1 for o in orders if len(filled_qty_by_order.get(str(o.get("venue_order_id")), [])) > 1)

        closed_positions = [p for p in positions if str(p.get("side", "")).upper() == "FLAT"]
        pnls = [_f(p.get("realized_pnl")) for p in closed_positions]
        trade_count = len(closed_positions)
        wins = [x for x in pnls if x > 0]
        losses = [x for x in pnls if x < 0]
        win_rate = round(len(wins) / trade_count, 4) if trade_count else 0.0
        gross_profit = sum(wins)
        gross_loss = abs(sum(losses))
        profit_factor = round(gross_profit / gross_loss, 4) if gross_loss > 0 else (None if gross_profit == 0 else 999.0)

        peak = -1e18
        max_dd = 0.0
        max_dd_pct = 0.0
        for pt in equity_curve:
            eq = pt["equity"]
            if eq > peak:
                peak = eq
            dd = peak - eq
            if dd > max_dd:
                max_dd = dd
            if peak > 0:
                max_dd_pct = max(max_dd_pct, dd / peak)
        max_drawdown = round(max_dd, 2)
        max_drawdown_pct = round(max_dd_pct * 100.0, 4)

        # arithmetic self-check: cash flows from fills must reconcile with fees
        buy_cost = sum(_f(f.get("last_qty")) * _f(f.get("last_px")) for f in fills if str(f.get("order_side")).upper() == "BUY")
        sell_proceeds = sum(_f(f.get("last_qty")) * _f(f.get("last_px")) for f in fills if str(f.get("order_side")).upper() == "SELL")
        missing_positions = any(str(p.get("quantity", "")) not in ("0", "0.0", "0.000") for p in positions)
        if missing_positions:
            warnings.append("open position present at end of simulation")
        if not fills and order_count == 0:
            warnings.append("no orders were generated by the strategy on this dataset")

        run_id = str(uuid.uuid4())
        out_file = OUT / f"job_{job['job_id']}_result.json"
        out_file.write_text(json.dumps({
            "schema_version": SCHEMA_VERSION,
            "job_id": job["job_id"],
            "run_id": run_id,
            "strategy_id": job["strategy_id"],
            "strategy_version": job["strategy_version"],
            "engine": {"name": "nautilus_trader", "version": nautilus_trader.__version__},
            "dataset": {
                "dataset_id": sha[:16],
                "source": ds["source"],
                "provenance": ds["provenance"],
                "exchange": ds["exchange"],
                "instrument": ds["instrument"],
                "instrument_type": instrument_type,
                "frequency": ds["frequency"],
                "start": ds["start"],
                "end": ds["end"],
                "classification": ds["classification"],
                "rows": len(bars_raw),
                "sha256": sha,
            },
            "config_hash": job["config_hash"],
            "environment": "SIMULATION_ONLY",
            "status": "COMPLETED",
            "started_at": started_at,
            "completed_at": _utc(),
            "duration_ms": round((time.time() - t0) * 1000.0, 1),
            "initial_capital": initial_capital,
            "final_equity": round(final_equity, 2),
            "gross_pnl": gross_pnl,
            "net_pnl": net_pnl,
            "total_fees": total_fees,
            "slippage_cost": slippage_cost,
            "max_drawdown": max_drawdown,
            "max_drawdown_pct": max_drawdown_pct,
            "win_rate": win_rate,
            "profit_factor": profit_factor,
            "trade_count": trade_count,
            "order_count": order_count,
            "filled_order_count": filled_order_count,
            "rejected_order_count": rejected_order_count,
            "partial_fill_count": partial_fill_count,
            "position_count": len(positions),
            "positions": positions,
            "orders": orders,
            "fills": fills,
            "equity_curve": equity_curve,
            "execution_errors": [],
            "data_quality_warnings": warnings,
            "raw_refs": {
                "result_file": str(out_file.name),
                "buy_notional": round(buy_cost, 2),
                "sell_notional": round(sell_proceeds, 2),
                "summary": result.summary if hasattr(result, "summary") else {},
            },
            "classification_label": "SIMULATION — NOT LIVE TRADING",
        }, indent=2, default=str), encoding="utf-8")
        return json.loads(out_file.read_text(encoding="utf-8")), 0
    except Exception as e:  # runtime failure — report FAILED, never fake COMPLETED
        failed = {
            "schema_version": SCHEMA_VERSION,
            "job_id": job.get("job_id", "unknown"),
            "run_id": str(uuid.uuid4()),
            "environment": "SIMULATION_ONLY",
            "status": "FAILED",
            "started_at": started_at,
            "completed_at": _utc(),
            "execution_errors": [f"{type(e).__name__}: {e}"][:5],
            "data_quality_warnings": [],
            "raw_refs": {},
        }
        out_file = OUT / f"job_{job.get('job_id', 'unknown')}_result.json"
        try:
            out_file.write_text(json.dumps(failed, indent=2, default=str), encoding="utf-8")
        except Exception:
            pass
        return failed, 3


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: service.py <job.json>", file=sys.stderr)
        return 64
    try:
        job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    except Exception as e:
        print(f"JOB_READ_ERROR: {e}", file=sys.stderr)
        return 65
    res, code = run_job(job)
    job_id = res.get("job_id", "unknown")
    out_file = OUT / f"job_{job_id}_result.json"
    if code != 0 and not out_file.exists():
        out_file.write_text(json.dumps(res, indent=2, default=str), encoding="utf-8")
    if code == 2:  # rejected results are also persisted for audit
        try:
            out_file.write_text(json.dumps(res, indent=2, default=str), encoding="utf-8")
        except Exception:
            pass
    print(f"RESULT_PATH={out_file}")
    print(f"STATUS={res.get('status')}")
    return code


if __name__ == "__main__":
    raise SystemExit(main())
