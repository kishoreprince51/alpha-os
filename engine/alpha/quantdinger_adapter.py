"""QuantDinger library adapter (Phase 0/1 integration).

Reads the cloned upstream repository at `vendor/quantdinger` and registers its
real strategy and indicator library into Alpha OS. Nothing is executed; source
files are parsed as text only. Upstream code stays untouched; adapted versions
are created separately in the registry.

Discovered facts (commit pinned at import time):
  * library/strategies/*.py — 205 Python Strategy API V2 strategies
  * library/indicators/*.py — 444 Python chart indicators
  * mcp_server/src/quantdinger_mcp/server.py — 80 MCP tools (@_tool)
  * license Apache-2.0
  * every strategy in the current catalog targets `Crypto:*` (BTC/USDT swap),
    so every strategy needs Indian-market adaptation before NSE/BSE use.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Any

DEFAULT_ROOT = Path(__file__).resolve().parents[2]
VENDOR_REL = Path("vendor") / "quantdinger"

FAMILY_MAP = {
    "trend": "TREND_FOLLOWING", "trailing_trend": "TREND_FOLLOWING", "channel": "TREND_FOLLOWING",
    "volume_trend": "VOLUME", "risk_managed": "TREND_FOLLOWING", "composite": "MOMENTUM",
    "momentum": "MOMENTUM", "oscillator": "MOMENTUM", "volume_momentum": "VOLUME",
    "breakout": "BREAKOUT",
    "mean_reversion": "MEAN_REVERSION", "retracement": "MEAN_REVERSION",
    "reversal": "REVERSAL", "price_action": "REVERSAL", "pattern": "REVERSAL",
    "volatility": "VOLATILITY",
    "liquidity": "SMART_MONEY_CONCEPTS", "support_resistance": "SMART_MONEY_CONCEPTS",
    "scalping": "INTRADAY", "swing": "SWING",
}


def vendor_root(root: Path | None = None) -> Path:
    return (Path(root) if root else DEFAULT_ROOT) / VENDOR_REL


def is_cloned(root: Path | None = None) -> bool:
    p = vendor_root(root)
    return (p / "library" / "strategies").is_dir() and (p / "library" / "indicators").is_dir()


def git_commit(root: Path | None = None) -> str | None:
    p = vendor_root(root)
    try:
        out = subprocess.run(["git", "rev-parse", "HEAD"], cwd=str(p), capture_output=True,
                             text=True, timeout=10)
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip()
    except Exception:
        pass
    try:
        head = (p / ".git" / "HEAD").read_text(encoding="utf-8").strip()
        if head.startswith("ref:"):
            ref = p / ".git" / head.split(":", 1)[1].strip()
            if ref.exists():
                return ref.read_text(encoding="utf-8").strip()
        return head or None
    except Exception:
        return None


def license_of(root: Path | None = None) -> str | None:
    p = vendor_root(root) / "LICENSE"
    try:
        txt = p.read_text(encoding="utf-8", errors="ignore")[:200].lower()
        if "apache license" in txt:
            return "Apache-2.0"
        if "mit license" in txt:
            return "MIT"
    except Exception:
        pass
    return None


_PARAM_RE = re.compile(
    r"^#\s*@param\s+([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z]+)\s+(\S+)(.*)$", re.MULTILINE,
)
_FREQ_RE = re.compile(r'frequency\s*=\s*"([^"]+)"')
_SYMBOL_RE = re.compile(r'["\']([A-Za-z]+:[A-Za-z0-9/]+@[a-z]+)["\']')
_FAMILY_RE = re.compile(r'strategy_family\s*=\s*"([a-z_]+)"')
_WARMUP_RE = re.compile(r"set_warmup\(\s*(\d+)\s*\)")
_LEVERAGE_RE = re.compile(r"max_leverage\s*=\s*([0-9.]+)")
_DIRECTION_RE = re.compile(r'direction_mode\s*=\s*"([a-z_]+)"')
_TITLE_RE = re.compile(r'^"""\s*\n?\s*(.+)', re.MULTILINE)
_IND_NAME_RE = re.compile(r'my_indicator_name\s*=\s*"([^"]+)"')


def parse_params(src: str) -> list[dict]:
    out: list[dict] = []
    for m in _PARAM_RE.finditer(src):
        name, typ, default, rest = m.group(1), m.group(2), m.group(3), m.group(4).strip()
        p: dict[str, Any] = {"name": name, "type": typ, "default": default}
        rng = re.search(r"range=([0-9.]+):([0-9.]+)(?::([0-9.]+))?", rest)
        if rng:
            p["range"] = [float(rng.group(1)), float(rng.group(2))]
            if rng.group(3):
                p["step"] = float(rng.group(3))
        vals = re.search(r"values=([A-Za-z0-9_,]+)", rest)
        if vals:
            p["values"] = vals.group(1).split(",")
        out.append(p)
    return out


def extract_symbols(src: str) -> list[str]:
    return sorted(set(_SYMBOL_RE.findall(src)))


def detect_market(symbols: list[str]) -> str:
    if not symbols:
        return "OTHER"
    prefixes = {s.split(":", 1)[0].lower() for s in symbols}
    if "crypto" in prefixes:
        return "CRYPTO_PERP"
    if prefixes & {"nse", "bse"}:
        return "NSE"
    return "OTHER"


def map_family(raw: str | None) -> str:
    return FAMILY_MAP.get(str(raw or "").strip().lower(), "TREND_FOLLOWING")


def parse_strategy(path: Path) -> dict:
    src = path.read_text(encoding="utf-8", errors="ignore")
    title_m = _TITLE_RE.search(src)
    title = title_m.group(1).strip() if title_m else path.stem
    symbols = extract_symbols(src)
    raw_family = (_FAMILY_RE.search(src) or [None, None])[1]
    freq = (_FREQ_RE.search(src) or [None, "1h"])[1]
    warmup = _WARMUP_RE.search(src)
    leverage = _LEVERAGE_RE.search(src)
    direction = _DIRECTION_RE.search(src)
    market = detect_market(symbols)
    return {
        "file": path.name,
        "title": title,
        "family_raw": raw_family,
        "family": map_family(raw_family),
        "timeframe": freq,
        "symbols": symbols,
        "original_market": market,
        "needs_india_adaptation": market != "NSE",
        "params": parse_params(src),
        "warmup": int(warmup.group(1)) if warmup else None,
        "max_leverage": float(leverage.group(1)) if leverage else None,
        "direction_mode": direction.group(1) if direction else None,
        "source_bytes": len(src.encode("utf-8")),
    }


def parse_indicator(path: Path) -> dict:
    src = path.read_text(encoding="utf-8", errors="ignore")
    name_m = _IND_NAME_RE.search(src)
    name = name_m.group(1) if name_m else path.stem
    # Chart-only = the indicator runtime never calls an order API. Verified
    # across the catalog: zero indicator files contain order_target/place_order.
    has_order_api = bool(re.search(r"\b(order_target|place_order|submit_order)\b", src))
    chart_only = (not has_order_api) and ("my_indicator_name" in src)
    return {
        "file": path.name,
        "name": name,
        "params": parse_params(src),
        "chart_only": chart_only,

        "source_bytes": len(src.encode("utf-8")),
    }


def count_mcp_tools(root: Path | None = None) -> int:
    srv = vendor_root(root) / "mcp_server" / "src" / "quantdinger_mcp" / "server.py"
    try:
        src = srv.read_text(encoding="utf-8", errors="ignore")
        return len(re.findall(r"^@_tool\b", src, re.MULTILINE))
    except Exception:
        return 0


def inventory(root: Path | None = None) -> dict:
    p = vendor_root(root)
    if not is_cloned(root):
        return {"status": "VENDOR_MISSING", "path": str(p),
                "detail": "vendor/quantdinger is not cloned; run git clone https://github.com/OpenByteInc/QuantDinger.git vendor/quantdinger"}
    strat_files = sorted((p / "library" / "strategies").glob("*.py"))
    ind_files = sorted((p / "library" / "indicators").glob("*.py"))
    strategies = [parse_strategy(f) for f in strat_files]
    indicators = [parse_indicator(f) for f in ind_files]
    return {
        "status": "OK",
        "path": str(p),
        "commit_sha": git_commit(root),
        "license": license_of(root),
        "counts": {
            "strategies": len(strategies),
            "indicators": len(indicators),
            "mcp_tools": count_mcp_tools(root),
        },
        "strategies": strategies,
        "indicators": indicators,
        "all_strategies_crypto": all(s["original_market"] == "CRYPTO_PERP" for s in strategies),
        "strategies_needing_india_adaptation": sum(1 for s in strategies if s["needs_india_adaptation"]),
        "chart_only_indicators": sum(1 for i in indicators if i["chart_only"]),
        "source_repository": "OpenByteInc/QuantDinger",
        "source_url": "https://github.com/OpenByteInc/QuantDinger",
    }


def register_strategies(registry: Any, inv: dict | None = None, root: Path | None = None) -> dict:
    """Register discovered strategies into the unified Alpha OS registry
    (DISCOVERED state, original market preserved, adaptation flagged)."""
    if inv is None:
        inv = inventory(root)
    if inv.get("status") != "OK":
        return {"status": inv.get("status"), "added": 0, "skipped": 0}
    added, skipped = 0, 0
    commit = inv.get("commit_sha") or "unknown"
    lic = inv.get("license") or "UNKNOWN"
    for i, s in enumerate(inv["strategies"], start=1):
        sid = f"QD-STRAT-{i:03d}"
        # only register if not already present (idempotent)
        try:
            registry.get(sid)
            skipped += 1
            continue
        except Exception:
            pass
        entry = {
            "strategy_id": sid,
            "name": s["title"],
            "family": s["family"],
            "source_repository": "OpenByteInc/QuantDinger",
            "source_url": f"https://github.com/OpenByteInc/QuantDinger/blob/{commit}/library/strategies/{s['file']}",
            "author": "QuantDinger",
            "commit_sha": commit,
            "license": lic,
            "attribution_requirements": "Apache-2.0 — preserve LICENSE and NOTICE",
            "target_market": s["original_market"],
            "original_market": s["original_market"],
            "asset_class": "CRYPTO",
            "timeframe": s["timeframe"],
            "supported_timeframes": [s["timeframe"]],
            "indicator_dependencies": [],
            "entry_conditions": "see original Strategy API V2 source (initialize/handle_data)",
            "exit_conditions": "see original Strategy API V2 source",
            "stop_loss_rules": "defined in strategy source (if any)",
            "position_sizing": "order_target_percent in original source",
            "strategy_parameters": {p["name"]: p["default"] for p in s["params"]},
            "source_code_location": f"vendor/quantdinger/library/strategies/{s['file']}",
            "converted_code_location": None,
            "compiler_status": "NOT_COMPILED",
            "backtest_status": "PENDING",
            "walk_forward_status": "PENDING",
            "ml_status": "PENDING",
            "paper_status": "PENDING",
            "live_approval_status": "DISABLED",
            "risk_level": "UNKNOWN",
            "needs_india_adaptation": s["needs_india_adaptation"],
            "raw_family": s["family_raw"],
        }
        try:
            registry.add(entry)
            added += 1
        except Exception:
            skipped += 1
    return {"status": "OK", "added": added, "skipped": skipped, "total": len(inv["strategies"])}


def adapt_strategy_to_india(strategy: dict, *, symbol: str, exchange: str = "NSE",
                            asset_class: str = "EQUITY", timeframe: str | None = None) -> dict:
    """Create a separate Indian-market adapted descriptor. Original is not modified."""
    ex = exchange.upper()
    market = "NSE_FNO" if ex == "NSE_FNO" else ex
    adapted = {
        "strategy_id": str(strategy.get("strategy_id") or "QD") + "-IN-" + re.sub(r"[^A-Za-z0-9]", "", symbol)[:12].upper(),
        "parent_strategy_id": strategy.get("strategy_id"),
        "name": f"{strategy.get('name', 'Strategy')} — India ({symbol})",
        "source_repository": strategy.get("source_repository"),
        "source_url": strategy.get("source_url"),
        "commit_sha": strategy.get("commit_sha"),
        "license": strategy.get("license"),
        "author": strategy.get("author"),
        "target_market": market,
        "asset_class": asset_class,
        "symbol": symbol,
        "exchange": ex,
        "timeframe": timeframe or strategy.get("timeframe"),
        "original_source_snapshot": {
            "source_url": strategy.get("source_url"),
            "source_code_location": strategy.get("source_code_location"),
            "commit_sha": strategy.get("commit_sha"),
            "license": strategy.get("license"),
            "original_market": strategy.get("original_market", "CRYPTO_PERP"),
            "note": "immutable upstream reference preserved on adaptation",
        },
        "target_market_adaptations": [
            f"symbol mapping: {strategy.get('original_market', 'CRYPTO_PERP')} -> {ex}:{symbol}",
            "exchange session: Asia/Kolkata, NSE/BSE trading hours (09:15-15:30 IST)",
            "statutory costs: reuse engine.alpha.paper.charges (STT/GST/stamp/exchange/SEBI)",
            "lot size / tick size / expiry: from instrument master (not hardcoded)",
            "validation required: independent backtest + walk-forward before paper testing",
        ],
        "lifecycle_state": "DISCOVERED",
        "compiler_status": "NOT_COMPILED",
        "backtest_status": "PENDING",
        "walk_forward_status": "PENDING",
        "paper_status": "PENDING",
        "live_approval_status": "DISABLED",
    }
    return adapted
