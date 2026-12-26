"""Project Alpha engine CLI — JSON-in/JSON-out command surface.

Usage: python3 engine/cli.py <command>   (payload JSON on stdin, JSON on stdout)
Exit codes: 0 = ok, 1 = engine error ({"ok": false, "error": code, ...}).

This is the transport used by the Next.js server in this workspace
(ENGINE_MODE=cli). The same modules are exposed as FastAPI in engine/api.py.
"""
from __future__ import annotations

import json
from pathlib import Path
import sys
from datetime import datetime

sys.path.insert(0, __file__.rsplit("/", 2)[0])  # allow `python3 engine/cli.py`
import os  # noqa: E402
_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)  # alpha_strategy_intelligence package (repo root)

from alpha import EngineError, __version__  # noqa: E402
from alpha import backtest as bt  # noqa: E402
from alpha import backtest_portfolio as bpt  # noqa: E402
from alpha import risk as risk_mod  # noqa: E402
from alpha import factors as factors_mod  # noqa: E402
from alpha import (fno, indicators, intraday, market_intel, mockgen, orders as orders_mod,  # noqa: E402
                   paper, quant, qd_backtest_bridge as qdb, qd_strategy_adapter as qda,
                   quantdinger_pipeline as qdp, regime, scanner, scanner_rules, smc,
                   vectorized, vectordb)
from alpha import events as ev  # noqa: E402
from alpha.replay import (events as rpevents, orderbook as rpob, matching as rpmatch,
                          queue as rpqueue, latency as rplat, slippage as rpslip,
                          analytics as rpanalytics, ingestion as rpingest,
                          checkpoint as rpcheckpoint)  # noqa: E402
from alpha import forensic as fore  # noqa: E402
from alpha import kronos as kronos_mod  # noqa: E402
from alpha import risk as riskmod  # noqa: E402
from alpha import yahoo as yh  # noqa: E402
from alpha import quantdinger_adapter as qd  # noqa: E402
from alpha.learning import dataset as ldataset, experiments as lexperiments, models as lmodels, registry as lregistry  # noqa: E402
from alpha.trade_decision import (assess_regime, build_context, evaluate_trade_request,  # noqa: E402
                                  manage_position_request, post_trade_review_request)
from alpha.trade_decision.decision_validator import run_checklist  # noqa: E402
from alpha.trade_decision.exit_engine import evaluate_exit  # noqa: E402
from alpha.trade_decision.fno_strategy import (STRATEGY_TEMPLATES, evaluate_strategy,  # noqa: E402
                                               iv_analytics, margin_estimate, portfolio_greeks)
from alpha.trade_decision.portfolio_exposure import check_new_trade, exposure_report  # noqa: E402
from alpha.trade_decision.stop_loss_engine import evaluate_stop_change  # noqa: E402
from alpha.trade_decision.position_sizer import size_position  # noqa: E402
from alpha.trade_decision.rr_expectancy import strategy_expectancy, trade_rr  # noqa: E402


def _bars(payload, key="bars"):
    return payload.get(key) or []


def cmd_indicators(p):
    return {
        "snapshot": indicators.compute_snapshot(_bars(p), p.get("timeframe", "1d"), p.get("intraday_bars")),
    }


def cmd_confluence(p):
    return {"confluence": indicators.multi_timeframe_confluence(p.get("snapshots") or {})}


def cmd_scan(p):
    return scanner.scan(p.get("universe") or [], p.get("index_bars") or [], p.get("params") or {})


def cmd_scan_rules(p):
    return scanner_rules.run_rules(p.get("universe") or [], p.get("index_bars") or [],
                                   p.get("ruleset") or {}, p.get("params") or {})


def cmd_scan_presets(_p):
    return {"presets": scanner_rules.PRESETS}


def cmd_market_intel(p):
    return market_intel.build_intelligence(
        p.get("indices") or {}, p.get("universe") or {},
        sectors=p.get("sectors") or None, vix_bars=p.get("vix_bars"),
        lookback=int(p.get("lookback", 20)), generated_at=p.get("generated_at"))




def cmd_market_report(p):
    return market_intel.generate_report(p.get("kind", "PRE_MARKET"), p.get("intel") or {},
                                        fno=p.get("fno"), generated_at=p.get("generated_at"))


def cmd_risk_evaluate(p):
    return riskmod.evaluate_trade(p.get("config") or {}, p.get("account") or {}, p.get("proposal") or {})


def cmd_risk_halt(p):
    return riskmod.evaluate_halt(p.get("config") or {}, p.get("account") or {})


def cmd_risk_capital(p):
    return riskmod.capital_survival_report(p.get("config") or {}, p.get("account") or {},
                                           p.get("labeled_prices"))


def cmd_position_size(p):
    return riskmod.position_size(p.get("capital", 0), p.get("risk_pct", 0), p.get("entry", 0),
                                 p.get("stop", 0), p.get("lot", 1), p.get("max_notional"))


def cmd_paper_fill(p):
    out = paper.simulate_fill(p.get("side"), p.get("qty"), p.get("order_type", "MARKET"),
                              p.get("limit_price"), p.get("ref_price", 0),
                              p.get("spread_bps", 6.0), p.get("seed"))
    if out.get("filled"):
        out["charges"] = paper.charges(p.get("side"), out.get("filled_qty", p.get("qty")),
                                       out["fill_price"], p.get("product", "INTRADAY"),
                                       p.get("segment", "EQ"), p.get("trade_date"))
    return out


def cmd_paper_charges(p):
    return paper.charges(p.get("side"), p.get("qty"), p.get("price", 0),
                         p.get("product", "INTRADAY"), p.get("segment", "EQ"),
                         p.get("trade_date"))


def cmd_paper_valuation(p):
    return paper.portfolio_valuation(p.get("positions") or [], p.get("labeled_prices") or {})


def cmd_exit_check(p):
    return paper.exit_trigger_check(p.get("side"), p.get("qty"), p.get("stop"),
                                    p.get("target1"), p.get("last_price"))


def cmd_strategy_validation(p):
    from alpha.strategy_validation import run_strategy_validation
    return run_strategy_validation(p)


def cmd_strategy_validation_indicators(p):
    from alpha.strategy_validation import run_indicator_audit
    return run_indicator_audit(_bars(p), p.get("dataset_label", "TEST_ONLY"))


def cmd_quant_wf(p):
    return quant.walk_forward(_bars(p), int(p.get("horizon", 5)), int(p.get("folds", 5)),
                              int(p.get("min_train", 300)))


def cmd_quant_predict(p):
    return quant.predict_latest(_bars(p), int(p.get("horizon", 5)))


def cmd_regime(p):
    return regime.classify(_bars(p, "index_bars"), p.get("vix_bars"))


def cmd_fno_greeks(p):
    return fno.bs_greeks(p.get("spot"), p.get("strike"), p.get("t_years"), p.get("r", 0.065),
                         p.get("sigma"), p.get("option", "CE"))


def cmd_fno_chain(p):
    return fno.chain_metrics(p.get("chain") or [], p.get("spot", 0))


def cmd_fno_liquidity(p):
    return fno.validate_liquidity(p.get("chain") or [], p.get("max_spread_pct", 2.0),
                                  p.get("min_oi", 500))


def cmd_fno_payoff(p):
    return fno.payoff(p.get("legs") or [], p.get("spots"))


def cmd_fno_max_pain(p):
    return fno.max_pain(p.get("chain") or [])


def cmd_fno_oi_buildup(p):
    return fno.oi_buildup(p.get("chain") or [])


def cmd_fno_strategy_catalog(_p):
    return {"templates": STRATEGY_TEMPLATES}


def cmd_smc_detect(p):
    bars = _bars(p)
    if not bars:
        raise EngineError("BAD_INPUT", "smc.detect requires non-empty 'bars'")
    return smc.detect_smc(bars, p.get("timeframe", "1d"),
                          p.get("instrument", "UNKNOWN"), p.get("source", "UNKNOWN"))


def cmd_mock_chain(p):
    from alpha.mockgen import generate_chain, IST
    from datetime import datetime
    now = datetime.fromisoformat(p["now"]) if p.get("now") else datetime.now(IST)
    return generate_chain(p["symbol"], float(p["spot"]), now)


def cmd_mock_generate(p):
    return mockgen.generate_all(int(p.get("days", 500)))


def cmd_yahoo_quote(p):
    return yh.quote(p["symbol"])


def cmd_yahoo_bars(p):
    return {"bars": yh.daily_bars(p["symbol"], int(p.get("range_days", 365)))}


def cmd_events_proximity(p):
    return ev.event_proximity(p.get("events") or [], p["now_iso"], p.get("sector"),
                              float(p.get("horizon_days", 7.0)))


def cmd_forensic(p):
    return fore.report(p.get("trade") or {}, p.get("recommendation"), p.get("fills"))


def cmd_kronos_forecast(p):
    bars = _bars(p)
    if not bars:
        raise EngineError("BAD_INPUT", "kronos.forecast requires non-empty 'bars'")
    return kronos_mod.forecast(
        str(p.get("symbol", "UNKNOWN")),
        bars,
        horizon=int(p.get("horizon", 5)),
        source=str(p.get("source", "MOCK")),
    )


def cmd_intraday_suite(p):
    """Alpha 3.0 §11: multi-timeframe intraday research suite.

    Input: base bars (oldest→newest, typically 5m), base_minutes, optional
    index_trend + budget context for scoring. Output: per-timeframe snapshots
    (1m/3m honestly UNAVAILABLE when not derivable), confluence and the
    weighted research score.
    """
    bars = _bars(p, "base_bars") or _bars(p)
    if not bars:
        raise EngineError("BAD_INPUT", "intraday.suite requires non-empty 'base_bars'")
    return intraday.suite(
        bars,
        base_minutes=int(p.get("base_minutes", 5)),
        index_trend=p.get("index_trend"),
        budget=p.get("budget"),
    )


def cmd_order_check_pending(p):
    """Evaluate ONE pending paper order against a labeled bar/tick."""
    return orders_mod.check_pending_order(p.get("order") or {}, p.get("ref") or {}, p.get("seed"))


def cmd_order_market_fill(p):
    """MARKET fill with spread/impact + optional participation-capped partials."""
    return orders_mod.market_fill(p.get("side"), p.get("qty", 0), p.get("ref_price", 0),
                                  p.get("spread_bps", 6.0), p.get("seed"),
                                  p.get("bar_volume"))


def cmd_order_trailing_update(p):
    """Advance a trailing stop from closed bars only (no look-ahead)."""
    return orders_mod.compute_trailing_stop(p.get("config") or {}, p.get("state") or {},
                                            _bars(p, "bars"))


def cmd_order_partial_plan(p):
    return orders_mod.partial_fill_plan(int(p.get("qty", 0)), p.get("bar_volume"),
                                        float(p.get("participation_cap_pct", 10.0)))


def cmd_backtest_run(p):
    bars = _bars(p)
    if not bars:
        raise EngineError("BAD_INPUT", "backtest.run requires non-empty 'bars' (daily 1d OHLCV)")
    return bt.run(bars, p.get("strategy", "SMA_CROSS"), p.get("params") or {}, p.get("config") or {})

def cmd_quantdinger_inventory(p):
    """Return verified QuantDinger discovery inventory (metadata only)."""
    root = p.get("root")
    inv = qd.inventory(Path(root)) if root else qd.inventory()
    # Optional pagination for strategies/indicators
    limit = int(p.get("limit", 50))
    offset = int(p.get("offset", 0))
    strategies = inv.get("strategies", [])[offset:offset+limit]
    indicators = inv.get("indicators", [])[offset:offset+limit]
    return {
        "status": inv.get("status"),
        "counts": inv.get("counts", {}),
        "commit_sha": inv.get("commit_sha"),
        "license": inv.get("license"),
        "strategies": strategies,
        "indicators": indicators,
        "all_strategies_crypto": inv.get("all_strategies_crypto"),
        "strategies_needing_india_adaptation": inv.get("strategies_needing_india_adaptation"),
    }


def cmd_factors_experiment(p):
    frames = p.get("frames") or {}
    if not isinstance(frames, dict) or not frames:
        raise EngineError("BAD_INPUT", "factors.experiment requires 'frames' {symbol: [bars]}")
    return factors_mod.run_experiment(frames, horizon=int(p.get("horizon", 5)),
                                      seed=int(p.get("seed", 42)),
                                      ic_threshold_note=p.get("note", ""))


def cmd_factor_diagnostics(p):
    """Cross-sectional IC / quantiles / turnover / decay for one factor."""
    import numpy as np
    import pandas as pd
    panel = pd.DataFrame(p.get("panel") or [])
    factor = str(p.get("factor") or "")
    if panel.empty or not factor:
        raise EngineError("BAD_INPUT", "factor.diagnostics requires 'panel' rows and a 'factor'")
    out = {"cross_sectional": factors_mod.cross_sectional_ic(panel, factor),
           "quantiles": factors_mod.quantile_returns(panel, factor),
           "turnover": factors_mod.factor_turnover(panel, factor),
           "cost_aware": factors_mod.cost_aware_spread(panel, factor,
                                                       cost_bps=float(p.get("cost_bps", 10.0)))}
    if "close" in panel.columns and "symbol" in panel.columns:
        out["decay"] = factors_mod.ic_decay(panel, factor)
    return out


def cmd_risk_portfolio(p):
    returns = p.get("returns") or []
    if not isinstance(returns, list):
        raise EngineError("BAD_INPUT", "risk.portfolio requires 'returns' as a list of numbers")
    return risk_mod.portfolio_risk(returns, p.get("positions") or None, p.get("config") or {})


def cmd_backtest_portfolio(p):
    raw = p.get("bars_by_symbol") or {}
    if not raw:
        raise EngineError("BAD_INPUT", "backtest.portfolio requires 'bars_by_symbol' {symbol: [bars]}")
    bars_by_symbol = {sym: _bars({"bars": bars}) for sym, bars in raw.items()}
    strategies = p.get("strategies") or p.get("strategy") or "SMA_CROSS"
    return bpt.run_portfolio(bars_by_symbol, strategies, p.get("config") or {})


def cmd_decision_evaluate(p):
    """Senior Trader decision flow (context→setup→plan→sizing→validation)."""
    return evaluate_trade_request(p)


def cmd_decision_checklist(p):
    return run_checklist(p.get("inputs") or {}, p.get("policy") or {})


def cmd_decision_sizing(p):
    return size_position(p.get("equity"), p.get("risk_fraction_pct", 0.5), p.get("entry"),
                         p.get("stop"), p.get("side", "BUY"),
                         lot_size=int(p.get("lot_size", 1)), point_value=p.get("point_value", 1.0),
                         contract_multiplier=p.get("contract_multiplier"), product=p.get("product", "EQ"),
                         tick_size=p.get("tick_size", 0.05), freeze_qty=p.get("freeze_qty"),
                         spread_bps=p.get("spread_bps", 6.0), slippage_bps=p.get("slippage_bps", 5.0),
                         available_cash=p.get("available_cash"), available_margin=p.get("available_margin"),
                         margin_requirement_per_unit=p.get("margin_requirement_per_unit"),
                         adv_value=p.get("adv_value"), max_participation_pct=p.get("max_participation_pct", 1.0),
                         max_single_stock_pct=p.get("max_single_stock_pct", 10.0),
                         existing_symbol_exposure_value=p.get("existing_symbol_exposure_value", 0.0),
                         portfolio_gross_exposure_value=p.get("portfolio_gross_exposure_value", 0.0),
                         atr_pct=p.get("atr_pct"), mode=p.get("mode", "FIXED_FRACTIONAL"),
                         strategy_policy=p.get("policy") or {})


def cmd_decision_rr(p):
    return trade_rr(p.get("entry"), p.get("stop"), p.get("targets") or [], int(p.get("qty", 0)),
                    float(p.get("fee_buffer_per_unit", 0.0)))


def cmd_decision_expectancy(p):
    return strategy_expectancy(p.get("history") or [], str(p.get("strategy") or ""),
                               int(p.get("min_sample", 20)))


def cmd_decision_exposure(p):
    report = exposure_report(p.get("positions") or [], p.get("equity"), p.get("config") or {})
    if p.get("proposal"):
        report["new_trade_check"] = check_new_trade(report, p["proposal"])
    return report


def cmd_decision_stop_change(p):
    """Arbitrate a stop modification (never widens; safety rules R1–R8)."""
    return evaluate_stop_change(p.get("side"), p.get("entry"), p.get("current_stop"),
                                p.get("proposed_stop"), p.get("reason", ""), p.get("actor", "USER"),
                                p.get("tick_size", 0.0), p.get("max_loss_per_unit"),
                                p.get("ref_price_age_minutes"), p.get("initial_stop"))


def cmd_decision_manage(p):
    return manage_position_request(p)


def cmd_decision_exit_check(p):
    return evaluate_exit(p.get("position") or {}, p.get("market") or {}, p.get("plan") or {},
                         p.get("risk_state") or {}, str(p.get("actor") or "SYSTEM"))


def cmd_decision_review(p):
    return post_trade_review_request(p)


def cmd_market_context(p):
    ctx = build_context(_bars(p), p.get("index_bars"), p.get("breadth_rows"),
                           p.get("intraday_bars"), p.get("vix"))
    ctx["regime"] = assess_regime(p.get("index_bars"), ctx, p.get("vix_bars"), p.get("regime_policy"))
    return ctx


def cmd_fno_iv_stats(p):
    return iv_analytics(p.get("atm_iv_history"), p.get("current_atm_iv"), p.get("chain"))


def cmd_fno_strategy(p):
    return evaluate_strategy(p.get("strategy"), p.get("legs") or [], p.get("spec") or {},
                             p.get("spot"), p.get("t_years"), p.get("ivs"), p.get("spots"),
                             p.get("atm_iv_history"), p.get("dte_days"))


def cmd_fno_margin(p):
    return margin_estimate(p.get("legs") or [], p.get("spot"), p.get("spec") or {})


def cmd_fno_greeks_portfolio(p):
    return portfolio_greeks(p.get("legs") or [], p.get("spot"), p.get("t_years", 30 / 365.0),
                            p.get("r", 0.065), p.get("ivs"))


def cmd_learning_dataset(p):
    return ldataset.build(p.get("rows") or [], p.get("config") or {})


def cmd_learning_train(p):
    dataset = p.get("dataset") or {}
    rows = dataset.get("rows_data") or []
    return lmodels.train_all(rows, dataset, p.get("config") or {})


def cmd_learning_predict(p):
    return lmodels.predict_outcome(p.get("rows") or [], p.get("context") or {}, p.get("config") or {})


def cmd_learning_experiment(p):
    return lexperiments.run(p.get("kind"), p.get("rows") or [], p.get("variables") or {},
                            p.get("rules") or {}, p.get("dataset_fingerprint"))


def cmd_learning_challenger(p):
    return lregistry.evaluate_challenger(p.get("challenger") or {}, p.get("champion"),
                                         p.get("criteria") or {})


def cmd_learning_drift(p):
    return lregistry.drift(p.get("reference") or {}, p.get("recent") or {}, p.get("config") or {})


def cmd_learning_rollback_target(p):
    return lregistry.rollback_target(p.get("versions") or [])


# ── replay engine commands ─────────────────────────────────────────────────

def cmd_replay_validate_dataset(p):
    from alpha.replay.ingestion import validate_dataset
    return validate_dataset(p.get("dataset") or {})

def cmd_replay_ingest(p):
    from alpha.replay.ingestion import ingest_events
    return ingest_events(p.get("records") or [], p.get("source", "UNKNOWN"),
                        p.get("source_tz", "UTC"))

def cmd_replay_detect_fidelity(p):
    from alpha.replay.ingestion import detect_fidelity_from_records
    return {"fidelity": detect_fidelity_from_records(p.get("records") or [])}

def cmd_replay_orderbook_snapshot(p):
    from alpha.replay.orderbook import OrderBook
    ob = OrderBook(p.get("symbol", ""), p.get("fidelity", "UNKNOWN"))
    ob.apply_snapshot(p.get("snapshot") or {}, int(p.get("sequence", 0)),
                     p.get("timestamp", ""))
    return ob.to_snapshot()

def cmd_replay_orderbook_delta(p):
    from alpha.replay.orderbook import OrderBook
    ob = OrderBook(p.get("symbol", ""), p.get("fidelity", "UNKNOWN"))
    # rebuild from base snapshot if provided
    if p.get("base_snapshot"):
        ob.apply_snapshot(p["base_snapshot"], int(p.get("base_sequence", 0)),
                         p.get("base_timestamp", ""))
    ok = ob.apply_delta(p.get("delta") or {}, int(p.get("sequence", 0)),
                       p.get("timestamp", ""))
    return {"applied": ok, **ob.to_snapshot()}

def cmd_replay_match(p):
    from alpha.replay.matching import MatchingEngine, SimulatedOrder
    from alpha.replay.orderbook import OrderBook
    ob = OrderBook(p.get("symbol", ""), p.get("fidelity", "UNKNOWN"))
    if p.get("snapshot"):
        ob.apply_snapshot(p["snapshot"], int(p.get("sequence", 0)), p.get("timestamp", ""))
    engine = MatchingEngine(p.get("config") or {})
    order = SimulatedOrder(
        order_id=p.get("order_id", "ord-1"),
        symbol=p.get("symbol", ""),
        side=p.get("side", "BUY"),
        order_type=p.get("order_type", "MARKET"),
        quantity=float(p.get("quantity", 0)),
        price=p.get("price"),
        stop_price=p.get("stop_price"),
        time_in_force=p.get("time_in_force", "GTC"),
    )
    result = engine.submit(order, ob, p.get("timestamp", ""))
    return {"order": result.to_dict(), "book": ob.to_snapshot(),
            "summary": engine.summary()}

def cmd_replay_queue_estimate(p):
    from alpha.replay.queue import QueueModel
    from alpha.replay.orderbook import OrderBook
    ob = OrderBook(p.get("symbol", ""), p.get("fidelity", "UNKNOWN"))
    if p.get("snapshot"):
        ob.apply_snapshot(p["snapshot"], int(p.get("sequence", 0)), p.get("timestamp", ""))
    qm = QueueModel(p.get("fidelity", "UNKNOWN"))
    est = qm.estimate(p.get("order_id", "ord-1"), float(p.get("price", 0)),
                      p.get("side", "BUY"), float(p.get("quantity", 0)), ob)
    return est.to_dict()

def cmd_replay_latency(p):
    from alpha.replay.latency import LatencyModel
    lm = LatencyModel(p.get("config") or {}, int(p.get("seed", 42)))
    if p.get("stress"):
        return lm.stress_test(int(p.get("n", 100)), p.get("scenario", "normal"))
    rec = lm.simulate(p.get("timestamp", "2026-01-01T09:15:00+05:30"))
    return rec.to_dict()

def cmd_replay_slippage(p):
    from alpha.replay.slippage import SlippageModel
    sm = SlippageModel(p.get("config") or {}, int(p.get("seed", 42)))
    return sm.compute_slippage(p.get("side", "BUY"), float(p.get("qty", 0)),
                               float(p.get("ref_price", 0)), p.get("bar_volume"),
                               float(p.get("latency_ms", 0)), p.get("depth"))

def cmd_replay_analytics(p):
    from alpha.replay.analytics import ExecutionAnalytics
    ea = ExecutionAnalytics()
    return ea.compute(p.get("orders") or [], p.get("fills") or [],
                      p.get("latency_records") or [], p.get("equity_curve"),
                      float(p.get("start_equity", 0)))

def cmd_replay_event_process(p):
    from alpha.replay.events import ReplaySession
    rs = ReplaySession(p.get("session_id", "s1"), int(p.get("seed", 42)))
    rs.load_events(p.get("events") or [])
    rs.start()
    # process with optional callback counting
    count = rs.processor.process_all()
    rs.events_processed = count
    from alpha.replay.events import ReplayState
    rs.state = ReplayState.COMPLETED if rs.processor.is_complete else ReplayState.RUNNING
    rs.finished_at = __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat()
    return rs.to_dict()

def cmd_replay_checkpoint_save(p):
    from alpha.replay.checkpoint import CheckpointManager
    cm = CheckpointManager(p.get("storage_dir", "data/replay_checkpoints"))
    path = cm.save(p.get("session_id", "s1"), p.get("checkpoint") or {})
    return {"saved": path}

def cmd_replay_checkpoint_load(p):
    from alpha.replay.checkpoint import CheckpointManager
    cm = CheckpointManager(p.get("storage_dir", "data/replay_checkpoints"))
    cp = cm.load(p.get("session_id", "s1"), p.get("index"))
    return {"checkpoint": cp}

def cmd_health(_p):
    try:
        import numpy, pandas, sklearn  # noqa
        extra = f"numpy {numpy.__version__}, pandas {pandas.__version__}, sklearn {sklearn.__version__}"
    except Exception as e:  # pragma: no cover
        extra = f"import warning: {e}"
    return {"ok": True, "engine_version": __version__, "python": sys.version.split()[0],
            "libs": extra}


def cmd_vectorized_portfolio(p):
    bars_list = p.get("bars_list") or []
    return vectorized.portfolio_simulate(bars_list, p.get("weights"),
                                         float(p.get("initial_capital", 100000)),
                                         float(p.get("commission_pct", 0.001)))


def cmd_vectorized_sweep(p):
    bars = _bars(p)
    grid = p.get("param_grid") or {"fast": [5, 10, 20], "slow": [20, 30, 50]}
    return vectorized.parameter_sweep(bars, grid)


def cmd_vectorized_walkforward(p):
    bars = _bars(p)
    grid = p.get("param_grid") or {"fast": [5, 10, 20], "slow": [20, 30, 50]}
    return vectorized.walk_forward_optimize(bars, grid, int(p.get("n_folds", 5)))


def cmd_vectorized_risk(p):
    bars = _bars(p)
    return vectorized.risk_metrics(bars)


def cmd_vectorized_compare(p):
    bars = _bars(p)
    strategies = p.get("strategies") or [{"name": "sma_10_30", "params": {"fast": 10, "slow": 30}}]
    return vectorized.compare_strategies(bars, strategies)


def cmd_vectorized_signals(p):
    bars = _bars(p)
    fast = int(p.get("fast", 10))
    slow = int(p.get("slow", 30))
    sigs = vectorized.vectorized_sma_signals(bars, fast, slow)
    return {"signals": [int(x) for x in sigs], "fast": fast, "slow": slow, "n": len(sigs),
            "label": "SIMULATED"}


def cmd_vectordb_ingest(p):
    return vectordb.ingest_document(p.get("store_path", "data/vectordb"),
                                    p.get("doc_id", "doc"), p.get("text", ""),
                                    p.get("metadata"))


def cmd_vectordb_search(p):
    return vectordb.search_documents(p.get("store_path", "data/vectordb"),
                                    p.get("query", ""), int(p.get("top_k", 5)),
                                    p.get("mode", "hybrid"))


def cmd_vectordb_delete(p):
    return vectordb.delete_document(p.get("store_path", "data/vectordb"), p.get("doc_id", ""))


def cmd_vectordb_list(p):
    return vectordb.list_documents(p.get("store_path", "data/vectordb"))


def cmd_vectordb_stats(p):
    return vectordb.store_stats(p.get("store_path", "data/vectordb"))


def cmd_qdp_validate(p):
    return qdp.validate_strategy(p.get("strategy", {}))


def cmd_qdp_compile(p):
    return qdp.compile_strategy(p.get("strategy", {}), p.get("target_market", "NSE"))


def cmd_qdp_pipeline_status(p):
    return qdp.pipeline_status(p.get("strategy", {}))


def cmd_qdp_inventory_summary(p):
    return qdp.inventory_summary(p.get("inventory", {}))


def cmd_qdp_risk_check(p):
    return qdp.risk_check(p.get("order", {}), p.get("capital_state", {}))


def cmd_qda_validate(p):
    return qda.validate_strategy_source(p.get("source", ""))


def cmd_qda_compat(p):
    return qda.api_v2_compatibility_matrix()


def cmd_qda_adapt_test(p):
    src = p.get("source", "")
    params = p.get("params", {})
    rt = qda.adapt_strategy(src, params)
    rt.initialize()
    bars = p.get("bars", [])
    signals = rt.evaluate(bars) if bars else []
    return {
        "initialized": rt.initialized,
        "warmup": rt.warmup,
        "frequency": rt.frequency,
        "universe": rt.universe,
        "metadata": rt.metadata,
        "signal_count": len(signals),
        "signals": signals[:20],
        "errors": rt.errors[:10],
        "status": "EXECUTABLE" if (rt.initialized and not rt.errors) else "ADAPTED",
    }


def cmd_qda_backtest(p):
    src = p.get("source", "")
    params = p.get("params", {})
    bars = p.get("bars", [])
    rt = qda.adapt_strategy(src, params)
    rt.initialize()
    result = qdb.run_qd_backtest(rt, bars, p.get("config"))
    return result


COMMANDS = {
    "health": cmd_health,
    "indicators": cmd_indicators,
    "confluence": cmd_confluence,
    "scan": cmd_scan,
    "scan.rules": cmd_scan_rules,
    "scan.presets": cmd_scan_presets,
    "market.intel": cmd_market_intel,
    "market.report": cmd_market_report,
    "risk.evaluate": cmd_risk_evaluate,
    "risk.portfolio": cmd_risk_portfolio,
    "factors.experiment": cmd_factors_experiment,
    "factor.diagnostics": cmd_factor_diagnostics,
    "risk.halt_check": cmd_risk_halt,
    "risk.capital_report": cmd_risk_capital,
    "position.size": cmd_position_size,
    "paper.fill": cmd_paper_fill,
    "paper.charges": cmd_paper_charges,
    "paper.valuation": cmd_paper_valuation,
    "paper.exit_check": cmd_exit_check,
    "order.check_pending": cmd_order_check_pending,
    "order.market_fill": cmd_order_market_fill,
    "order.trailing_update": cmd_order_trailing_update,
    "order.partial_plan": cmd_order_partial_plan,
    "backtest.run": cmd_backtest_run,
    "quantdinger.inventory": cmd_quantdinger_inventory,
    "risk.portfolio": cmd_risk_portfolio,
    "factors.experiment": cmd_factors_experiment,
    "factor.diagnostics": cmd_factor_diagnostics,
    "backtest.portfolio": cmd_backtest_portfolio,
    "strategy_validation": cmd_strategy_validation,
    "strategy_validation.indicators": cmd_strategy_validation_indicators,
    "quant.walk_forward": cmd_quant_wf,
    "quant.predict": cmd_quant_predict,
    "regime.classify": cmd_regime,
    "fno.greeks": cmd_fno_greeks,
    "fno.chain_metrics": cmd_fno_chain,
    "fno.liquidity": cmd_fno_liquidity,
    "fno.payoff": cmd_fno_payoff,
    "fno.max_pain": cmd_fno_max_pain,
    "fno.oi_buildup": cmd_fno_oi_buildup,
    "fno.strategy_catalog": cmd_fno_strategy_catalog,
    "mock.generate": cmd_mock_generate,
    "smc.detect": cmd_smc_detect,
    "mock.chain": cmd_mock_chain,
    "yahoo.quote": cmd_yahoo_quote,
    "yahoo.bars": cmd_yahoo_bars,
    "events.proximity": cmd_events_proximity,
    "forensic.report": cmd_forensic,
    "kronos.forecast": cmd_kronos_forecast,
    "intraday.suite": cmd_intraday_suite,
    "decision.evaluate": cmd_decision_evaluate,
    "decision.checklist": cmd_decision_checklist,
    "decision.sizing": cmd_decision_sizing,
    "decision.rr": cmd_decision_rr,
    "decision.expectancy": cmd_decision_expectancy,
    "decision.exposure": cmd_decision_exposure,
    "decision.stop_change": cmd_decision_stop_change,
    "decision.manage": cmd_decision_manage,
    "decision.exit_check": cmd_decision_exit_check,
    "decision.review": cmd_decision_review,
    "market.context": cmd_market_context,
    "fno.iv_stats": cmd_fno_iv_stats,
    "fno.strategy": cmd_fno_strategy,
    "fno.margin": cmd_fno_margin,
    "fno.greeks_portfolio": cmd_fno_greeks_portfolio,
    "learning.dataset": cmd_learning_dataset,
    "learning.train": cmd_learning_train,
    "learning.predict": cmd_learning_predict,
    "learning.experiment": cmd_learning_experiment,
    "learning.challenger": cmd_learning_challenger,
    "learning.drift": cmd_learning_drift,
    "learning.rollback_target": cmd_learning_rollback_target,
    "replay.validate_dataset": cmd_replay_validate_dataset,
    "replay.ingest": cmd_replay_ingest,
    "replay.detect_fidelity": cmd_replay_detect_fidelity,
    "replay.orderbook.snapshot": cmd_replay_orderbook_snapshot,
    "replay.orderbook.delta": cmd_replay_orderbook_delta,
    "replay.match": cmd_replay_match,
    "replay.queue.estimate": cmd_replay_queue_estimate,
    "replay.latency": cmd_replay_latency,
    "replay.slippage": cmd_replay_slippage,
    "replay.analytics": cmd_replay_analytics,
    "replay.event_process": cmd_replay_event_process,
    "replay.checkpoint.save": cmd_replay_checkpoint_save,
    "replay.checkpoint.load": cmd_replay_checkpoint_load,
    "vectorized.portfolio": cmd_vectorized_portfolio,
    "vectorized.sweep": cmd_vectorized_sweep,
    "vectorized.walkforward": cmd_vectorized_walkforward,
    "vectorized.risk": cmd_vectorized_risk,
    "vectorized.compare": cmd_vectorized_compare,
    "vectorized.signals": cmd_vectorized_signals,
    "vectordb.ingest": cmd_vectordb_ingest,
    "vectordb.search": cmd_vectordb_search,
    "vectordb.delete": cmd_vectordb_delete,
    "vectordb.list": cmd_vectordb_list,
    "vectordb.stats": cmd_vectordb_stats,
    "qdp.validate": cmd_qdp_validate,
    "qdp.compile": cmd_qdp_compile,
    "qdp.pipeline_status": cmd_qdp_pipeline_status,
    "qdp.inventory_summary": cmd_qdp_inventory_summary,
    "qdp.risk_check": cmd_qdp_risk_check,
    "qda.validate": cmd_qda_validate,
    "qda.compat": cmd_qda_compat,
    "qda.adapt_test": cmd_qda_adapt_test,
    "qda.backtest": cmd_qda_backtest,
}


def main(argv: list[str]) -> int:
    if len(argv) < 1 or argv[0] not in COMMANDS:
        print(json.dumps({"ok": False, "error": "UNKNOWN_COMMAND",
                          "detail": f"available: {sorted(COMMANDS)}"}))
        return 1
    try:
        raw = sys.stdin.read() or "{}"
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError as e:
        print(json.dumps({"ok": False, "error": "BAD_JSON", "detail": str(e)}))
        return 1
    try:
        started = datetime.now()
        data = COMMANDS[argv[0]](payload)
        print(json.dumps({"ok": True, "data": data,
                          "took_ms": int((datetime.now() - started).total_seconds() * 1000)}))
        return 0
    except EngineError as e:
        print(json.dumps({"ok": False, "error": e.code, "detail": e.detail}))
        return 1
    except ConnectionError as e:
        print(json.dumps({"ok": False, "error": "DATA_SOURCE_UNAVAILABLE", "detail": str(e)}))
        return 1
    except Exception as e:  # unexpected — never crash the transport contract
        print(json.dumps({"ok": False, "error": "ENGINE_EXCEPTION",
                          "detail": f"{type(e).__name__}: {e}"}))
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
