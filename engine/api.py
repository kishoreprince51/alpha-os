"""FastAPI wrapper around the same deterministic engine modules.

This is the HTTP transport for local/Docker deployments (ENGINE_MODE=http).
The Next.js server may call it at http://127.0.0.1:8810/<command>.
Not exposed publicly; bind localhost in production.
"""
from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from alpha import fno, indicators, mockgen, paper, quant, regime, scanner, smc  # noqa
from alpha import events as ev
from alpha import forensic as fore
from alpha import kronos as kronos_mod
from alpha import risk as riskmod
from alpha import yahoo as yh

app = FastAPI(title="Project Alpha Engine", version="1.0.0", docs_url=None, redoc_url=None)


def ok(data: Any) -> dict:
    return {"ok": True, "data": data}


def err(code: str, detail: str = "") -> JSONResponse:
    return JSONResponse({"ok": False, "error": code, "detail": detail}, status_code=400)


@app.post("/{command:path}")
async def run(command: str, request: Request):
    try:
        p: dict = await request.json()
    except Exception:
        p = {}
    bars = p.get("bars") or []
    try:
        if command == "health":
            return ok({"engine": "1.0.0", "transport": "http"})
        if command == "indicators":
            return ok(indicators.compute_snapshot(bars, p.get("timeframe", "1d"), p.get("intraday_bars")))
        if command == "scan":
            return ok(scanner.scan(p.get("universe") or [], p.get("index_bars") or [], p.get("params") or {}))
        if command == "risk.evaluate":
            return ok(riskmod.evaluate_trade(p.get("config") or {}, p.get("account") or {}, p.get("proposal") or {}))
        if command == "risk.halt_check":
            return ok(riskmod.evaluate_halt(p.get("config") or {}, p.get("account") or {}))
        if command == "risk.capital_report":
            return ok(riskmod.capital_survival_report(p.get("config") or {}, p.get("account") or {}, p.get("labeled_prices")))
        if command == "paper.fill":
            out = paper.simulate_fill(p.get("side"), p.get("qty"), p.get("order_type", "MARKET"),
                                      p.get("limit_price"), p.get("ref_price", 0), p.get("spread_bps", 6.0), p.get("seed"))
            if out.get("filled"):
                out["charges"] = paper.charges(p.get("side"), p.get("qty"), out["fill_price"], p.get("product", "INTRADAY"))
            return ok(out)
        if command == "paper.charges":
            return ok(paper.charges(p.get("side"), p.get("qty"), p.get("price", 0), p.get("product", "INTRADAY")))
        if command == "paper.valuation":
            return ok(paper.portfolio_valuation(p.get("positions") or [], p.get("labeled_prices") or {}))
        if command == "quant.walk_forward":
            return ok(quant.walk_forward(bars, int(p.get("horizon", 5)), int(p.get("folds", 5)), int(p.get("min_train", 300))))
        if command == "quant.predict":
            return ok(quant.predict_latest(bars, int(p.get("horizon", 5))))
        if command == "regime.classify":
            return ok(regime.classify(p.get("index_bars") or [], p.get("vix_bars")))
        if command == "fno.greeks":
            return ok(fno.bs_greeks(p.get("spot"), p.get("strike"), p.get("t_years"), p.get("r", 0.065), p.get("sigma"), p.get("option", "CE")))
        if command == "fno.chain_metrics":
            return ok(fno.chain_metrics(p.get("chain") or [], p.get("spot", 0)))
        if command == "fno.payoff":
            return ok(fno.payoff(p.get("legs") or [], p.get("spots")))
        if command == "yahoo.quote":
            return ok(yh.quote(p["symbol"]))
        if command == "yahoo.bars":
            return ok({"bars": yh.daily_bars(p["symbol"], int(p.get("range_days", 365)))})
        if command == "events.proximity":
            return ok(ev.event_proximity(p.get("events") or [], p["now_iso"], p.get("sector"), float(p.get("horizon_days", 7.0))))
        if command == "forensic.report":
            return ok(fore.report(p.get("trade") or {}, p.get("recommendation"), p.get("fills")))
        if command == "kronos.forecast":
            if not bars:
                return err("BAD_INPUT", "kronos.forecast requires non-empty 'bars'")
            return ok(kronos_mod.forecast(str(p.get("symbol", "UNKNOWN")), bars,
                                           horizon=int(p.get("horizon", 5)),
                                           source=str(p.get("source", "MOCK"))))
        if command == "mock.generate":
            return ok(mockgen.generate_all(int(p.get("days", 500))))
        if command == "smc.detect":
            if not bars:
                return err("BAD_INPUT", "smc.detect requires non-empty 'bars'")
            evs = smc.detect_all(bars, instrument=p.get("instrument", ""), exchange=p.get("exchange", ""),
                                  timeframe=p.get("timeframe", "1d"), source=p.get("source", ""))
            return ok({"events": smc.to_dict_list(evs), "count": len(evs)})
        return err("UNKNOWN_COMMAND", command)
    except Exception as e:
        code = getattr(e, "code", type(e).__name__)
        return err(str(code), str(e))
