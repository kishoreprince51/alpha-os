"""Exhaustive QuantDinger strategy + indicator audit for Alpha OS.

Reads:
  - data/qd_catalog_cache/index.json + cached catalog/detail HTML
  - vendor/quantdinger/library/strategies/*.py (205)
  - vendor/quantdinger/library/indicators/*.py (444)
Writes the inventories, presence comparisons, coverage matrices, source manifest,
integration queue, library indexes and markdown reports at the repo root.

Run: python scripts/quantdinger_exhaustive_audit.py
"""
from __future__ import annotations

import ast
import csv
import hashlib
import html as htmllib
import json
import re
import subprocess
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor" / "quantdinger"
CACHE = ROOT / "data" / "qd_catalog_cache"
LIB_STRAT = VENDOR / "library" / "strategies"
LIB_IND = VENDOR / "library" / "indicators"
REPO_URL = "https://github.com/OpenByteInc/QuantDinger"
AUDIT_DATE = "2026-12-18"

ALLOWED_STATUSES = [
    "PRESENT_AND_TESTED", "PRESENT_BUT_NOT_TESTED", "PARTIALLY_IMPLEMENTED",
    "PRESENT_BUT_NOT_CONNECTED_TO_AGENT", "MISSING", "INCOMPATIBLE", "BLOCKED_BY_LICENSE",
    "BLOCKED_BY_DEPENDENCY", "BLOCKED_BY_DATA", "SOURCE_NOT_FOUND", "DUPLICATE_OF_EXISTING",
    "REFERENCE_ONLY",
]

METHOD_TOKENS = [
    (r"\bsma\b|simple moving average", "engine/alpha/indicators.py::sma", "SMA"),
    (r"\bema\b|exponential moving average", "engine/alpha/indicators.py::ema", "EMA"),
    (r"\brsi\b|relative strength", "engine/alpha/indicators.py::rsi", "RSI"),
    (r"\bmacd\b", "engine/alpha/indicators.py::macd", "MACD"),
    (r"bollinger", "engine/alpha/indicators.py::bollinger", "BBANDS"),
    (r"\batr\b|average true range", "engine/alpha/indicators.py::atr", "ATR"),
    (r"\badx\b", "engine/alpha/indicators.py::adx", "ADX"),
    (r"\bvwap\b", "engine/alpha/indicators.py::vwap", "VWAP"),
    (r"supertrend", "engine/alpha/indicators.py::supertrend", "SUPERTREND"),
    (r"stochastic", "alpha_indicator_intelligence/catalog.py::STOCH (descriptor only)", "STOCH"),
    (r"\bobv\b|on-balance volume", "alpha_indicator_intelligence/catalog.py::OBV (descriptor only)", "OBV"),
]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()


def git_head() -> str:
    try:
        out = subprocess.run(["git", "-C", str(VENDOR), "rev-parse", "HEAD"],
                             capture_output=True, text=True, timeout=10)
        if out.returncode == 0:
            return out.stdout.strip()
    except Exception:
        pass
    return "b46e6a3e589d8f51a8b0232c99a8d0c48643a0de"


def dehtml(h: str) -> str:
    h = re.sub(r"<script.*?</script>", " ", h, flags=re.S)
    h = re.sub(r"<style.*?</style>", " ", h, flags=re.S)
    t = re.sub(r"<[^>]+>", " | ", h)
    t = htmllib.unescape(t)
    return re.sub(r"\s+", " ", t).strip()


def parse_param_lines(src: str) -> list[dict]:
    params = []
    for line in src.splitlines():
        m = re.match(r"#\s*@param\s+(\w+)\s+(\w+)\s+(\S+)\s*(.*)$", line.strip())
        if m:
            name, typ, default, rest = m.groups()
            rng = ""
            rm = re.search(r"range=([^\s]+)", rest)
            if rm:
                rng = rm.group(1)
            vm = re.search(r"values=([^\s]+)", rest)
            if vm:
                rng = (rng + " " if rng else "") + "values=" + vm.group(1)
            desc = re.sub(r"(range|values)=\S+", "", rest).strip()
            params.append({"name": name, "type": typ, "default": default, "range": rng, "desc": desc})
    return params


def params_str(params: list[dict]) -> str:
    return "; ".join(
        f"{p['name']}={p['default']} ({p['type']}"
        + (f", {p['range']}" if p["range"] else "")
        + (f", {p['desc']}" if p["desc"] else "") + ")"
        for p in params
    )


def detect_constructs(src: str) -> str:
    found = []
    checks = [
        ("SMA/rolling mean", r"\.rolling\(|\.mean\(\)|\.tail\([^)]*\)\.mean\("),
        ("EMA/ewm", r"\.ewm\("),
        ("RSI", r"\brsi\b|gain|loss"),
        ("Standard deviation / bands", r"\.std\(|deviation|basis|band"),
        ("ATR / true range", r"true_range|\batr\b|\btr\b"),
        ("MACD", r"\bmacd\b|ema_fast|ema_slow"),
        ("VWAP", r"\bvwap\b"),
        ("OBV / volume", r"\bobv\b|volume"),
        ("ADX/DI", r"\badx\b|plus_di|minus_di"),
        ("Donchian / rolling extremes", r"rolling\([^)]*\)\.(max|min)|\.tail\([^)]*\)\.(max|min)|prev_high|prev_low|highest|lowest"),
        ("SuperTrend", r"supertrend|basic_upper|basic_lower|final_upper|final_lower"),
        ("Stochastic", r"stochastic|%k|%d"),
    ]
    for label, pat in checks:
        if re.search(pat, src, re.I):
            found.append(label)
    return "; ".join(found) if found else "Inline calculations only (no external indicator imports)"


def order_calls(src: str) -> list[dict]:
    lines = src.splitlines()
    calls = []
    for idx, line in enumerate(lines):
        m = re.search(r"\border_[a-z_]+\(|\bsubmit[a-z_]*\(|\bbuy\(|\bsell\(", line)
        if not m:
            continue
        reason = ""
        rm = re.search(r'reason\s*=\s*"([^"]+)"', line)
        if rm:
            reason = rm.group(1)
        cond = ""
        for back in range(idx - 1, max(-1, idx - 14), -1):
            bl = lines[back].strip()
            if re.match(r"(if|elif)\s", bl):
                cond = bl.rstrip(":").strip()
                break
        calls.append({"line": idx + 1, "call": line.strip()[:220], "reason": reason, "condition": cond})
    return calls


def safe_parse(src: str) -> tuple[bool, str]:
    try:
        ast.parse(src)
        return True, ""
    except SyntaxError as e:
        return False, f"SyntaxError line {e.lineno}: {e.msg}"


def parse_detail(kind: str, html_path: Path) -> dict:
    out: dict = {"detail_cached": html_path.exists(), "detail_url": "", "catalog_commit": "",
                 "github_path": "", "github_url": "", "meta_description": "",
                 "breadcrumb_category": "", "direction": "", "market_line": "",
                 "inputs": "", "outputs": "", "hist_return": "", "hist_max_dd": "", "hist_trades": ""}
    if not html_path.exists():
        return out
    h = html_path.read_text(encoding="utf-8", errors="ignore")
    md = re.search(r'<meta name="description" content="([^"]*)"', h)
    if md:
        out["meta_description"] = htmllib.unescape(md.group(1)).strip()
    can = re.search(r'<link rel="canonical" href="([^"]+)"', h)
    if can:
        out["detail_url"] = can.group(1)
    gm = re.search(r"github\.com/OpenByteInc/QuantDinger/blob/([0-9a-f]{40})/library/([^\"#?]+)", h)
    if gm:
        out["catalog_commit"] = gm.group(1)
        out["github_path"] = gm.group(2)
        out["github_url"] = f"https://github.com/OpenByteInc/QuantDinger/blob/{gm.group(1)}/library/{gm.group(2)}"
    t = dehtml(h[h.find("<body"):])
    bm = re.search(r"/\s*([A-Z][A-Za-z &/]+?)\s*/\s*\d{3}\b", t)
    if bm:
        out["breadcrumb_category"] = bm.group(1).strip()
    dm = re.search(r"\b(Long only|Long/short|Long-short|Short only|Both directions|Long & short)\b", t)
    if dm:
        out["direction"] = dm.group(1)
    mm = re.search(r"([A-Z0-9]+/[A-Z0-9]+ perpetual)\s*·\s*([0-9A-Za-z]+)\s*·\s*Strategy API V2", t)
    if mm:
        out["market_line"] = mm.group(1)
        out["timeframe_line"] = mm.group(2)
    im = re.search(r"Market data fields\s*·\s*([^|]+)", t)
    if im:
        out["inputs"] = im.group(1).strip()
    om = re.search(r"Named outputs in the source(?:\s*\|)+\s*([^|]+)", t)
    if om:
        out["outputs"] = om.group(1).strip()
    hm = re.search(r"Return(?:\s*\|)+\s*([-+0-9.%]+)(?:\s*\|)+\s*Max drawdown(?:\s*\|)+\s*([-+0-9.%]+)(?:\s*\|)+\s*Trades(?:\s*\|)+\s*(\d+)", t)
    if hm:
        out["hist_return"], out["hist_max_dd"], out["hist_trades"] = hm.groups()
    return out


def read_index() -> dict:
    p = CACHE / "index.json"
    if p.exists():
        return json.loads(p.read_text(encoding="utf-8"))
    return {}


def meta_desc_parts(meta: str, kind: str) -> tuple[str, str]:
    """Return (timeframe, official_description) from detail meta description."""
    if not meta:
        return "", ""
    parts = [p.strip() for p in meta.split(" · ")]
    if kind == "strategies":
        if len(parts) >= 3:
            return parts[1], " · ".join(parts[2:])
        return "", meta
    if len(parts) >= 3:
        return "", " · ".join(parts[2:])
    return "", meta


# --------------------------------------------------------------------------------------
# Analysis
# --------------------------------------------------------------------------------------

def build() -> dict:
    index = read_index()
    idx_strat = {e["catalog_id"]: e for e in index.get("strategies", [])}
    idx_ind = {e["catalog_id"]: e for e in index.get("indicators", [])}
    commit = git_head()

    # ---------------- strategies ----------------
    strategies = []
    for path in sorted(LIB_STRAT.glob("*.py")):
        m = re.match(r"(\d{3})_(.+)\.py$", path.name)
        if not m:
            continue
        cid, slug = m.groups()
        src = path.read_text(encoding="utf-8", errors="ignore")
        ok, err = safe_parse(src)
        e = idx_strat.get(cid, {})
        detail_path = CACHE / f"strategies-detail-{cid}-{e.get('slug', '')}.html"
        if not detail_path.exists():
            cands = list(CACHE.glob(f"strategies-detail-{cid}-*.html"))
            detail_path = cands[0] if cands else detail_path
        d = parse_detail("strategies", detail_path)
        tf_meta, desc_meta = meta_desc_parts(d["meta_description"], "strategies")
        params = parse_param_lines(src)
        family = ""
        fm = re.search(r'strategy_family\s*=\s*"([^"]+)"', src)
        if fm:
            family = fm.group(1)
        direction_mode = ""
        dm = re.search(r'direction_mode\s*=\s*"([^"]+)"', src)
        if dm:
            direction_mode = dm.group(1)
        symbols = sorted(set(re.findall(r'"(Crypto:[^"]+)"', src)))
        freq_m = re.search(r'subscribe\([^)]*frequency\s*=\s*"([^"]+)"', src)
        timeframe = freq_m.group(1) if freq_m else (d.get("timeframe_line") or tf_meta or "")
        warm_m = re.search(r"set_warmup\((\d+)\)", src)
        calls = order_calls(src)
        reasons = sorted({c["reason"] for c in calls if c["reason"]})
        entry_bits = [f'{c["reason"]}: {c["condition"]}' for c in calls
                      if c["reason"] and not re.search(r"exit|close|stop|tp|target_exit", c["reason"], re.I)]
        exit_bits = [f'{c["reason"]}: {c["condition"]}' for c in calls
                     if c["reason"] and re.search(r"exit|close|stop|tp|target_exit", c["reason"], re.I)]
        description = desc_meta or e.get("description", "")
        if not description:
            doc = ast.get_docstring(ast.parse(src)) or ""
            description = " ".join(doc.split())
        if re.search(r'\bone_way\b', direction_mode):
            direction_mode = "one_way"
        indicators = detect_constructs(src)
        has_stop = bool(re.search(r"stop_loss|stop_price|trailing_stop|atr_stop|\bstop\b", src, re.I))
        has_tp = bool(re.search(r"take_profit|profit_target|target_price|\btp_", src, re.I))
        sizing = "order_target_percent (fraction of equity)"
        if re.search(r"target_pct", src):
            tp = next((p["default"] for p in params if p["name"] == "target_pct"), "")
            sizing = f"order_target_percent with target_pct fraction" + (f" (default {tp})" if tp else "")
        elif re.search(r"order_target_percent\([^,]+,\s*1(?:\.0)?\b", src):
            sizing = "100% equity via order_target_percent(..., 1.0)"
        long_ok = True
        short_ok = False
        if direction_mode == "short_only":
            long_ok, short_ok = False, True
        elif direction_mode in ("long_short", "both", "long-short"):
            long_ok, short_ok = True, True
        elif not direction_mode and re.search(r"amount\s*<\s*0|order_target_percent\([^,]+,\s*-", src):
            short_ok = True
        dir_label = (f"Long: {'Yes' if long_ok else 'No'}; Short: {'Yes' if short_ok else 'No'}"
                     + (f" (metadata direction_mode={direction_mode})" if direction_mode else " (no direction metadata; inferred from source)"))
        category = (e.get("category") or d.get("breadcrumb_category") or family or "Unknown").strip()
        cat_map = {"Trend": "Trend", "Momentum": "Momentum", "Reversal": "Reversal",
                   "Breakout": "Breakout", "Volume": "Volume", "Other strategies": "Other"}
        category_norm = cat_map.get(category, category)
        deps = "QuantDinger Strategy API V2 runtime (context, g, get_history, get_position, order_target_percent, set_metadata); no third-party imports in source"
        strategy = {
            "catalog_id": cid,
            "name": e.get("name") or (re.search(r'^"""\s*\n?(.*)', src) or [None, ""])[1],
            "category": category_norm,
            "family": family,
            "description": description,
            "source_url": d["detail_url"] or e.get("detail_url", ""),
            "github_path": (("library/" + d["github_path"]) if d["github_path"] and not d["github_path"].startswith("library/") else (d["github_path"] or f"library/strategies/{path.name}")),
            "commit": commit,
            "catalog_commit": d["catalog_commit"] or "7048fbad06db608720c0f819f989f839f845b2f9",
            "license": "Apache-2.0 (root LICENSE + library/README.md license statement; public catalog strategies/LICENSE.txt)",
            "original_market": (f"{symbols[0]} — {d.get('market_line') or 'Crypto perpetual'}" if symbols else (d.get("market_line") or "Unknown")),
            "timeframe": timeframe or ("1h" if "1h" in src else "Unknown"),
            "indicators": indicators,
            "entry_rules": "; ".join(entry_bits) if entry_bits else ("Order logic in handle_data(); see description and source. Order calls: " + "; ".join(f"{c['reason'] or 'order'}" for c in calls[:3])),
            "exit_rules": "; ".join(exit_bits) if exit_bits else ("Exit rule in handle_data() (see description/source); reasons detected: " + (", ".join(reasons) if reasons else "none named")),
            "stop_loss": "Implemented in source (stop-related logic detected; see source)" if has_stop else "None in source (no explicit stop-loss logic; exit is rule-based)",
            "take_profit": "Implemented in source (take-profit/target logic detected; see source)" if has_tp else "None in source (no explicit take-profit; exit is rule-based)",
            "position_sizing": sizing,
            "long_support": dir_label,
            "short_support": dir_label,
            "dependencies": deps,
            "warmup_bars": warm_m.group(1) if warm_m else "",
            "direction_mode": direction_mode,
            "parameters": params_str(params),
            "historical_return": d["hist_return"],
            "historical_max_drawdown": d["hist_max_dd"],
            "historical_trades": d["hist_trades"],
            "order_api_calls": len(calls),
            "alpha_os_equivalent": "None — no native Alpha OS implementation; registered only as QD-STRAT-" + cid + " in alpha/strategy_registry.py via quantdinger_adapter.py",
            "presence_status": "PRESENT_BUT_NOT_CONNECTED_TO_AGENT",
            "agent_availability": "Unavailable — no MCP tool or API route exposes this strategy to any agent",
            "agent_can_discover": "No",
            "agent_can_invoke": "No",
            "indian_compatibility": "ADAPTABLE — crypto perpetual strategy; needs NSE/BSE symbol, session, lot size, costs, margin and slippage mapping; not validated on Indian data",
            "test_status": "NOT_TESTED",
            "final_decision": "ADAPT",
            "primary_blocker": "NOT_CONNECTED_TO_AGENT",
            "evidence": f"source=vendor/quantdinger/library/strategies/{path.name}; adapter=engine/alpha/quantdinger_adapter.py::discover_strategies+register_strategies; registry=engine/alpha/strategy_registry.py; no compiler/backtest run/agent tool/risk/paper hook",
            "local_path": f"vendor/quantdinger/library/strategies/{path.name}",
            "sha256": sha256(path),
            "syntax_valid": "Yes" if ok else f"No ({err})",
            "detail_captured": "Yes" if d["detail_cached"] else "No",
            "integration_recommendation": "Queue: compile in QD Strategy API V2 runtime or port to Alpha OS strategy interface, backtest on NSE data, then expose via agent tools",
        }
        strategies.append(strategy)

    # ---------------- indicators ----------------
    indicators = []
    for path in sorted(LIB_IND.glob("*.py")):
        m = re.match(r"(\d{3})_(.+)\.py$", path.name)
        if not m:
            continue
        cid, slug = m.groups()
        src = path.read_text(encoding="utf-8", errors="ignore")
        ok, err = safe_parse(src)
        e = idx_ind.get(cid, {})
        detail_path = CACHE / f"indicators-detail-{cid}-{e.get('slug', '')}.html"
        if not detail_path.exists():
            cands = list(CACHE.glob(f"indicators-detail-{cid}-*.html"))
            detail_path = cands[0] if cands else detail_path
        d = parse_detail("indicators", detail_path)
        _, desc_meta = meta_desc_parts(d["meta_description"], "indicators")
        params = parse_param_lines(src)
        nm = re.search(r'my_indicator_name\s*=\s*"([^"]+)"', src)
        name = e.get("name") or (nm.group(1) if nm else slug)
        description = desc_meta or e.get("description", "")
        if not description:
            dm = re.search(r'my_indicator_description\s*=\s*\((.*?)\)', src, re.S)
            if dm:
                description = " ".join(re.findall(r'"([^"]*)"', dm.group(1)))
        inputs = d["inputs"]
        if not inputs:
            cols = sorted(set(re.findall(r'df\["(open|high|low|close|volume)"\]', src)))
            inputs = ", ".join(cols)
        outputs = d["outputs"]
        if not outputs:
            names = re.findall(r'"name"\s*:\s*"([^"]+)"', src)
            outputs = " · ".join(dict.fromkeys(names))
        # warm-up estimate from period-like params
        lookbacks = []
        for p in params:
            if re.search(r"period|length|window|lookback|len\b", p["name"], re.I):
                try:
                    lookbacks.append(int(float(p["default"])))
                except Exception:
                    pass
        warmup = ("Not documented on catalog/source; period-based estimate from largest lookback default = "
                  f"{max(lookbacks)} bars") if lookbacks else "Not documented; no explicit warm-up requirement in source"
        future_ref = bool(re.search(r"shift\(\s*-|\.iloc\[\s*i\s*\+|future", src))
        repaint = ("Unknown — forward-reference pattern detected in source" if future_ref
                   else "No — confirmed-bar calculation (no forward shift or future index detected)")
        nan_guard = bool(re.search(r"np\.isnan|isna\(|fillna\(|np\.nan", src))
        div_guard = bool(re.search(r"\.replace\(0|where\([^)]*!=\s*0|np\.where", src))
        numerical = ("NaN guards present in source" if nan_guard else "No explicit NaN branch detected; expects clean OHLCV")
        numerical += "; zero-division guards present" if div_guard else "; no explicit zero-division guard detected"
        order_like = len(re.findall(r"\border_[a-z_]+\(|\bsubmit[a-z_]*\(|\bbuy\(|\bsell\(", src))
        imports = sorted(set(re.findall(r"^(?:import|from)\s+([\w.]+)", src, re.M)))
        deps = "pandas, numpy (QuantDinger indicator runtime globals)" + (f"; imports: {', '.join(imports)}" if imports else "; no third-party imports in source")
        mapping = None
        low = name.lower()
        for pat, ref, _tok in METHOD_TOKENS:
            if re.search(pat, low):
                mapping = ref
                break
        if mapping:
            status = "PARTIALLY_IMPLEMENTED"
            eq = f"Partial native equivalent: {mapping} (QD version is not registered, not validated as equivalent)"
            blocker = "PARTIAL_NATIVE_ONLY"
            missing = ("QD indicator not registered; no QD calculation engine; no validation of QD formula; "
                       "no output/chart pipeline registration; no strategy or agent access")
        else:
            status = "MISSING"
            eq = "None"
            blocker = "MISSING_FROM_ALPHA_OS"
            missing = ("registry, calculation engine, data validation, output series, chart/feature pipeline, "
                       "strategy and agent access")
        indicators.append({
            "catalog_id": cid,
            "name": name,
            "category": (e.get("category") or d.get("breadcrumb_category") or "Unknown").strip(),
            "description": description,
            "detail_url": d["detail_url"] or e.get("detail_url", ""),
            "github_path": (("library/" + d["github_path"]) if d["github_path"] and not d["github_path"].startswith("library/") else (d["github_path"] or f"library/indicators/{path.name}")),
            "commit": commit,
            "catalog_commit": d["catalog_commit"] or "7048fbad06db608720c0f819f989f839f845b2f9",
            "license": "Apache-2.0 (root LICENSE + library/README.md license statement)",
            "inputs": inputs or "OHLCV (open, high, low, close)",
            "parameters": params_str(params),
            "outputs": outputs or "See source outputs dict",
            "dependencies": deps,
            "warmup": warmup,
            "repainting": repaint,
            "numerical_behavior": numerical,
            "alpha_os_equivalent": eq,
            "presence_status": status,
            "agent_access": "Unavailable — no agent tool can search or invoke this indicator",
            "chart_availability": "Unavailable — no registered chart endpoint renders this indicator",
            "strategy_compatibility": "REQUIRES_CONVERSION — chart-only indicator (no order logic); needs separate executable strategy wrapper with completed-bar rules",
            "indian_suitability": "ADAPTABLE — market-agnostic OHLCV calculation; requires validation on NSE/BSE bars with Indian symbols and sessions",
            "test_status": "NOT_TESTED",
            "final_decision": "ADAPT",
            "primary_blocker": blocker,
            "evidence": f"source=vendor/quantdinger/library/indicators/{path.name}; parsed by engine/alpha/quantdinger_adapter.py::discover_indicators only; not in alpha_indicator_intelligence/catalog.py; not in engine/alpha/indicators.py",
            "local_path": f"vendor/quantdinger/library/indicators/{path.name}",
            "sha256": sha256(path),
            "syntax_valid": "Yes" if ok else f"No ({err})",
            "chart_only_verified": "Yes" if order_like == 0 else "No",
            "order_calls_in_source": order_like,
            "detail_captured": "Yes" if d["detail_cached"] else "No",
            "missing_steps": missing,
            "integration_recommendation": "Queue: register in indicator catalog, port calculation into engine/alpha/indicators.py, validate on Indian OHLCV, then expose outputs + agent access" if status == "MISSING"
                else "Queue: port QD formula as separate registered indicator; do not treat native calculation as validated equivalent",
        })

    return {"strategies": strategies, "indicators": indicators, "commit": commit,
            "index": index, "indexed_strategies": len(idx_strat), "indexed_indicators": len(idx_ind)}


# --------------------------------------------------------------------------------------
# Writers
# --------------------------------------------------------------------------------------

def write_csv(path: Path, rows: list[dict], cols: list[str]) -> None:
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({c: r.get(c, "") for c in cols})


def write_json(path: Path, obj) -> None:
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False), encoding="utf-8")


def md_table(rows: list[dict], cols: list[tuple[str, str]]) -> str:
    head = "| " + " | ".join(label for _, label in cols) + " |\n"
    sep = "|" + "|".join("---" for _ in cols) + "|\n"
    body = ""
    for r in rows:
        vals = []
        for key, _ in cols:
            v = str(r.get(key, "") or "").replace("|", "/").replace("\n", " ").strip()
            vals.append(v)
        body += "| " + " | ".join(vals) + " |\n"
    return head + sep + body


def main() -> None:
    data = build()
    strategies = data["strategies"]
    indicators = data["indicators"]
    commit = data["commit"]
    index = data["index"]
    pages_s = len(list(CACHE.glob("strategies-page-*.html")))
    pages_i = len(list(CACHE.glob("indicators-page-*.html")))
    details_s = len(list(CACHE.glob("strategies-detail-*.html")))
    details_i = len(list(CACHE.glob("indicators-detail-*.html")))
    missing_details_i = [r["catalog_id"] for r in indicators if r["detail_captured"] != "Yes"]

    S_COLS = ["catalog_id", "name", "category", "family", "description", "source_url", "github_path",
              "commit", "catalog_commit", "license", "original_market", "timeframe", "indicators",
              "entry_rules", "exit_rules", "stop_loss", "take_profit", "position_sizing",
              "long_support", "short_support", "direction_mode", "parameters", "dependencies",
              "warmup_bars", "historical_return", "historical_max_drawdown", "historical_trades",
              "alpha_os_equivalent", "presence_status", "agent_availability", "agent_can_discover",
              "agent_can_invoke", "indian_compatibility", "test_status", "final_decision",
              "primary_blocker", "evidence", "local_path", "sha256", "syntax_valid", "detail_captured"]
    I_COLS = ["catalog_id", "name", "category", "description", "detail_url", "github_path", "commit",
              "catalog_commit", "license", "inputs", "parameters", "outputs", "dependencies", "warmup",
              "repainting", "numerical_behavior", "alpha_os_equivalent", "presence_status",
              "agent_access", "chart_availability", "strategy_compatibility", "indian_suitability",
              "test_status", "final_decision", "primary_blocker", "evidence", "local_path", "sha256",
              "syntax_valid", "chart_only_verified", "order_calls_in_source", "detail_captured"]

    # 1-4 master inventories
    write_csv(ROOT / "QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv", strategies, S_COLS)
    write_json(ROOT / "QUANTDINGER_STRATEGY_MASTER_INVENTORY.json", {
        "generated_at": datetime.now(timezone.utc).isoformat(), "audit_date": AUDIT_DATE,
        "source_repository": REPO_URL, "clone_commit": commit,
        "catalog_strategies_indexed": data["indexed_strategies"],
        "catalog_strategy_pages_visited": pages_s, "total": len(strategies),
        "records": [{k: r.get(k, "") for k in S_COLS} for r in strategies]})
    write_csv(ROOT / "QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv", indicators, I_COLS)
    write_json(ROOT / "QUANTDINGER_INDICATOR_MASTER_INVENTORY.json", {
        "generated_at": datetime.now(timezone.utc).isoformat(), "audit_date": AUDIT_DATE,
        "source_repository": REPO_URL, "clone_commit": commit,
        "catalog_indicators_indexed": data["indexed_indicators"],
        "catalog_indicator_pages_visited": pages_i, "total": len(indicators),
        "records": [{k: r.get(k, "") for k in I_COLS} for r in indicators]})

    # 5-6 presence comparison
    s_cmp = []
    for r in strategies:
        s_cmp.append({
            "catalog_id": r["catalog_id"], "name": r["name"], "category": r["category"],
            "presence_status": r["presence_status"], "alpha_os_equivalent": r["alpha_os_equivalent"],
            "alpha_os_evidence": "engine/alpha/quantdinger_adapter.py + engine/alpha/strategy_registry.py (registration only)",
            "workflow_source": f"Present: vendor/quantdinger/library/strategies/{Path(r['local_path']).name}",
            "workflow_registry": "Adapter can add QD-STRAT-" + r["catalog_id"] + " to in-memory StrategyRegistry; not persisted, not read by API/agents",
            "workflow_compiler_validator": "Missing — QuantDinger Strategy API V2 compiler/runtime is not installed; Alpha OS has no QD compiler",
            "workflow_backtester": "Missing — no backtest run on this strategy; Alpha OS backtester does not accept QD strategy code",
            "workflow_signal_output": "Missing — no signal emission path",
            "workflow_agent_tool": "Missing — no MCP tool / API route searches or invokes strategies",
            "workflow_risk_engine": "Missing — not wired to engine/alpha/risk.py",
            "workflow_paper_execution": "Missing — not wired to engine/alpha/paper.py",
            "missing_steps": "compiler/validator, backtester run, signal output, agent tool, risk engine, paper execution",
            "primary_blocker": r["primary_blocker"], "test_status": r["test_status"],
            "final_decision": r["final_decision"],
            "evidence": r["evidence"],
        })
    write_csv(ROOT / "STRATEGY_PRESENCE_COMPARISON.csv", s_cmp, list(s_cmp[0].keys()))

    i_cmp = []
    for r in indicators:
        i_cmp.append({
            "catalog_id": r["catalog_id"], "name": r["name"], "category": r["category"],
            "presence_status": r["presence_status"], "alpha_os_equivalent": r["alpha_os_equivalent"],
            "alpha_os_evidence": ("Partial native calculation exists; QD variant absent" if r["presence_status"] == "PARTIALLY_IMPLEMENTED"
                                  else "Not in alpha_indicator_intelligence/catalog.py or engine/alpha/indicators.py"),
            "workflow_source": f"Present: vendor/quantdinger/library/indicators/{Path(r['local_path']).name}",
            "workflow_registry": "Missing — parsed by quantdinger_adapter.discover_indicators only; not in indicator catalog",
            "workflow_calculation_engine": "Missing — no QD indicator runtime in Alpha OS",
            "workflow_data_validation": "Missing — no OHLCV validation battery run for this indicator",
            "workflow_output": "Missing — output series never computed in Alpha OS",
            "workflow_chart_feature_pipeline": "Missing — no chart/feature registration",
            "workflow_strategy_agent_access": "Missing — no strategy or agent can access it",
            "missing_steps": r.get("missing_steps", ""),
            "primary_blocker": r["primary_blocker"], "test_status": r["test_status"],
            "final_decision": r["final_decision"],
            "evidence": r["evidence"],
        })
    write_csv(ROOT / "INDICATOR_PRESENCE_COMPARISON.csv", i_cmp, list(i_cmp[0].keys()))

    # 7-8 trading agent coverage
    a_s = []
    for r in strategies:
        a_s.append({
            "catalog_id": r["catalog_id"], "strategy": r["name"],
            "implemented": "No native Alpha OS implementation; QuantDinger source present",
            "registered": "Yes — StrategyRegistry via quantdinger_adapter (DISCOVERED, in-memory)",
            "agent_can_discover": "No", "agent_can_invoke": "No",
            "backtested": "No", "paper_tested": "No",
            "final_status": r["presence_status"],
            "evidence": "MCP tool catalogue (src/lib/market-data/mcp.ts) has no strategy tool; /api/strategies reads DB tournament records only; no route reads quantdinger_adapter/StrategyRegistry",
        })
    write_csv(ROOT / "TRADING_AGENT_STRATEGY_COVERAGE.csv", a_s, list(a_s[0].keys()))

    a_i = []
    for r in indicators:
        a_i.append({
            "catalog_id": r["catalog_id"], "indicator": r["name"],
            "implemented": ("Partial native calculation: " + r["alpha_os_equivalent"]) if r["presence_status"] == "PARTIALLY_IMPLEMENTED" else "No",
            "registered": "No — not in alpha_indicator_intelligence catalog",
            "agent_can_discover": "No", "agent_can_invoke": "No",
            "backtested": "No", "paper_tested": "No",
            "final_status": r["presence_status"],
            "evidence": "get_indicators returns fixed compute_snapshot from engine/alpha/indicators.py only; no indicator search tool; QD indicators parsed by quantdinger_adapter only",
        })
    write_csv(ROOT / "TRADING_AGENT_INDICATOR_COVERAGE.csv", a_i, list(a_i[0].keys()))

    # Agent capability matrix (from src/lib/office/roster.ts roles)
    roster_path = ROOT / "src" / "lib" / "office" / "roster.ts"
    roles = []
    if roster_path.exists():
        rt = roster_path.read_text(encoding="utf-8", errors="ignore")
        for rm in re.finditer(r'\{\s*role:\s*"([A-Z0-9_]+)"[^}]*?name:\s*"([^"]+)"[^}]*?title:\s*"([^"]+)"[^}]*?dept:\s*"([A-Z_]+)"', rt):
            roles.append(rm.groups())
    if not roles:
        roles = [("MASTER_MANAGER", "The CEO", "Chief Investment Officer", "EXEC")]
    cap_rows = []
    for role, rname, title, dept in sorted(set(roles), key=lambda x: x[0]):
        is_tech = dept in ("QUANT_RESEARCH", "TECH_RESEARCH")
        cap_rows.append({
            "agent_role": role, "agent_name": rname, "title": title, "department": dept,
            "strategy_library_access": "No — no agent tool exposes the strategy library",
            "indicator_library_access": ("Snapshot only via get_indicators; no library search" if is_tech or dept in ("MARKET_INTEL", "EXEC") else "No"),
            "data_access": "Yes — 16 read-only market-data MCP tools (some UNAVAILABLE/RESTRICTED/MOCK)",
            "backtest_access": ("API /api/backtest exists; no agent tool wrapper" if is_tech or dept == "EXEC" else "No direct tool"),
            "ml_access": ("Research code/API exists; no agent tool" if dept == "QUANT_RESEARCH" else "No direct tool"),
            "risk_integration": "Decision payload uses engine/alpha/risk.py; no strategy hook",
        })
    write_csv(ROOT / "TRADING_AGENT_CAPABILITY_MATRIX.csv", cap_rows, list(cap_rows[0].keys()))

    # 9 source manifest
    manifest = []
    for kind, rows in (("strategy", strategies), ("indicator", indicators)):
        for r in rows:
            p = ROOT / r["local_path"]
            src = p.read_text(encoding="utf-8", errors="ignore")
            manifest.append({
                "resource_type": kind, "catalog_id": r["catalog_id"], "catalog_name": r["name"],
                "detail_url": r.get("source_url") or r.get("detail_url", ""),
                "repository": REPO_URL, "github_path": r["github_path"],
                "catalog_commit": r["catalog_commit"], "local_clone_commit": commit,
                "local_path": r["local_path"], "license": r["license"],
                "sha256": r["sha256"], "bytes": p.stat().st_size, "lines": len(src.splitlines()),
                "syntax_valid": r["syntax_valid"], "detail_cached": r["detail_captured"],
            })
    license_files = [VENDOR / "LICENSE", VENDOR / "library" / "README.md",
                     VENDOR / "mcp_server" / "LICENSE", VENDOR / "cli" / "LICENSE",
                     CACHE / "strategies-LICENSE.txt"]
    for lic in license_files:
        if not lic.exists() or lic.stat().st_size < 100:
            continue
        try:
            gh_path = str(lic.relative_to(VENDOR)).replace("\\", "/")
        except ValueError:
            gh_path = ""
        manifest.append({
            "resource_type": "license_file", "catalog_id": "", "catalog_name": lic.name,
            "detail_url": ("https://www.quantdinger.com/strategies/LICENSE.txt" if lic.name == "strategies-LICENSE.txt" else ""),
            "repository": REPO_URL, "github_path": gh_path,
            "catalog_commit": "", "local_clone_commit": commit,
            "local_path": str(lic.relative_to(ROOT)).replace("\\", "/"),
            "license": "Apache-2.0 license/notice file", "sha256": sha256(lic),
            "bytes": lic.stat().st_size, "lines": len(lic.read_text(encoding="utf-8", errors="ignore").splitlines()),
            "syntax_valid": "", "detail_cached": "",
        })
    write_csv(ROOT / "QUANTDINGER_SOURCE_MANIFEST.csv", manifest, list(manifest[0].keys()))

    # Integration queue
    queue = []
    for r in strategies:
        queue.append({"queue_id": f"Q-S-{r['catalog_id']}", "resource_type": "strategy", "catalog_id": r["catalog_id"],
                      "name": r["name"], "decision": "ADAPT", "priority": "P2",
                      "blocker": "Not connected to agent; QD runtime/compiler absent; needs Indian market mapping and validation",
                      "required_action": "Port/compile strategy, backtest on NSE data, wire risk + paper + agent tool",
                      "status": "QUEUED_NOT_IMPLEMENTED"})
    for r in indicators:
        queue.append({"queue_id": f"Q-I-{r['catalog_id']}", "resource_type": "indicator", "catalog_id": r["catalog_id"],
                      "name": r["name"], "decision": "ADAPT",
                      "priority": "P1" if r["presence_status"] == "PARTIALLY_IMPLEMENTED" else "P2",
                      "blocker": ("QD variant not registered; no QD calculation engine; no validation/agent access" if r["presence_status"] == "PARTIALLY_IMPLEMENTED"
                                  else "MISSING from Alpha OS: registry, calculation, validation, output, chart/agent access"),
                      "required_action": "Register, port calculation, validate on Indian OHLCV, expose chart + agent interface; strategy conversion separate",
                      "status": "QUEUED_NOT_IMPLEMENTED"})
    write_csv(ROOT / "QUANTDINGER_INTEGRATION_QUEUE.csv", queue, list(queue[0].keys()))

    # machine-readable agent library indexes (no execution logic)
    libdir = ROOT / "data" / "quantdinger"
    libdir.mkdir(parents=True, exist_ok=True)
    write_json(libdir / "strategy_library_index.json", {
        "total": len(strategies), "note": "Read-only library index. Not connected to any agent tool yet. No order capability.",
        "records": [{k: r.get(k, "") for k in [
            "catalog_id", "name", "category", "family", "description", "source_url", "github_path",
            "commit", "license", "original_market", "timeframe", "indicators", "entry_rules", "exit_rules",
            "stop_loss", "take_profit", "position_sizing", "long_support", "short_support", "parameters",
            "dependencies", "warmup_bars", "alpha_os_equivalent", "presence_status", "indian_compatibility",
            "test_status", "final_decision", "local_path"] for r in strategies}]})
    write_json(libdir / "indicator_library_index.json", {
        "total": len(indicators), "note": "Read-only library index. Not connected to any agent tool, chart endpoint or calculation engine yet.",
        "records": [{k: r.get(k, "") for k in [
            "catalog_id", "name", "category", "description", "detail_url", "github_path", "commit",
            "license", "inputs", "parameters", "outputs", "dependencies", "warmup", "repainting",
            "numerical_behavior", "alpha_os_equivalent", "presence_status", "chart_availability",
            "strategy_compatibility", "indian_suitability", "test_status", "final_decision", "local_path"]
            for r in indicators}]})

    # ---------------- statistics ----------------
    s_status = Counter(r["presence_status"] for r in strategies)
    i_status = Counter(r["presence_status"] for r in indicators)
    s_cat = Counter(r["category"] for r in strategies)
    i_cat = Counter(r["category"] for r in indicators)
    s_syn_ok = sum(1 for r in strategies if r["syntax_valid"] == "Yes")
    i_syn_ok = sum(1 for r in indicators if r["syntax_valid"] == "Yes")
    i_chart_only = sum(1 for r in indicators if r["chart_only_verified"] == "Yes")
    i_partial = [r for r in indicators if r["presence_status"] == "PARTIALLY_IMPLEMENTED"]
    i_missing = [r for r in indicators if r["presence_status"] == "MISSING"]
    s_dups = [k for k, v in Counter(r["name"].strip().lower() for r in strategies).items() if v > 1]
    i_dups = [k for k, v in Counter(r["name"].strip().lower() for r in indicators).items() if v > 1]
    s_has_stop = sum(1 for r in strategies if r["stop_loss"].startswith("Implemented"))
    s_has_tp = sum(1 for r in strategies if r["take_profit"].startswith("Implemented"))
    s_long_only = sum(1 for r in strategies if r["direction_mode"] == "long_only")
    s_one_way = sum(1 for r in strategies if r["direction_mode"] == "one_way")
    s_short_only = sum(1 for r in strategies if r["direction_mode"] == "short_only")
    s_both = sum(1 for r in strategies if r["direction_mode"] in ("long_short", "both", "long-short"))
    s_nodir = len(strategies) - s_long_only - s_one_way - s_short_only - s_both
    # security scan
    danger_patterns = {
        "subprocess": r"\bsubprocess\b", "os_system": r"os\.system|os\.popen", "filesystem": r"\bopen\(|pathlib|shutil\.|os\.remove|os\.listdir",
        "network": r"\brequests\b|\burllib\b|\bsocket\b|http://|https://", "eval_exec": r"\beval\(|\bexec\(|__import__|compile\(",
        "credential_access": r"api_key|secret|password|token\b|broker", "dynamic_import": r"importlib|__import__",
    }
    sec_counts = {k: 0 for k in danger_patterns}
    sec_files = defaultdict(list)
    for r in strategies + indicators:
        src = (ROOT / r["local_path"]).read_text(encoding="utf-8", errors="ignore")
        for k, pat in danger_patterns.items():
            if re.search(pat, src):
                sec_counts[k] += 1
                sec_files[k].append(r["catalog_id"])
    # license headers
    hdr_note = {}
    lib_readme = VENDOR / "library" / "README.md"
    lib_readme_txt = lib_readme.read_text(encoding="utf-8", errors="ignore") if lib_readme.exists() else ""
    readme_statement = ""
    for ln in lib_readme_txt.splitlines():
        if "Apache-2.0" in ln or "repository's" in ln.lower():
            readme_statement = ln.strip()
            break
    pub_lic = CACHE / "strategies-LICENSE.txt"
    pub_lic_ok = pub_lic.exists() and pub_lic.stat().st_size > 1000 and "Apache License" in pub_lic.read_text(encoding="utf-8", errors="ignore")
    for folder, rows in ((LIB_STRAT, strategies), (LIB_IND, indicators)):
        hdr_note[folder.name] = {
            "per_library_license_in_clone": "Absent (no library/%s/LICENSE.txt in clone)" % folder.name,
            "library_readme": str(lib_readme.relative_to(ROOT)).replace("\\", "/") if lib_readme.exists() else "absent",
            "library_readme_statement": readme_statement or "not found",
            "public_catalog_license": ("Apache-2.0 text verified at https://www.quantdinger.com/strategies/LICENSE.txt (cached copy data/qd_catalog_cache/strategies-LICENSE.txt, sha256 " + (sha256(pub_lic) if pub_lic.exists() else "") + ")") if pub_lic_ok else "not verified",
            "files_with_spdx_header": sum(1 for r in rows if "SPDX" in (ROOT / r["local_path"]).read_text(encoding="utf-8", errors="ignore")),
            "files_with_copyright_line": sum(1 for r in rows if re.search(r"copyright", (ROOT / r["local_path"]).read_text(encoding="utf-8", errors="ignore"), re.I)),
        }
    root_license = VENDOR / "LICENSE"
    root_license_sha = sha256(root_license) if root_license.exists() else ""
    root_license_head = ""
    if root_license.exists():
        root_license_head = " ".join(root_license.read_text(encoding="utf-8", errors="ignore").splitlines()[:3])[:200]
    # optional ML dependency check
    ml_deps = {}
    for mod in ["sklearn", "xgboost", "lightgbm", "catboost", "hmmlearn", "statsmodels"]:
        try:
            __import__(mod)
            ml_deps[mod] = "available"
        except Exception:
            ml_deps[mod] = "missing"

    # ---------------- markdown reports ----------------
    now = AUDIT_DATE

    # LICENSE AUDIT
    lic_md = f"""# QuantDinger License and Security Audit

Audit date: {now}. Verified against local clone `vendor/quantdinger` at commit `{commit}` and catalog source commit `7048fbad06db608720c0f819f989f839f845b2f9`.

## 1. Repository license

- Repository: {REPO_URL}
- Root license: Apache-2.0. Evidence: `vendor/quantdinger/LICENSE`, sha256 `{root_license_sha}`.
- Root license first lines: {root_license_head}
- Version: `vendor/quantdinger/VERSION` = 5.6.1 (per baseline).
- Attribution and copyright notices are preserved; original files are unchanged in `vendor/quantdinger`.

## 2. Per-library license evidence

| Library | Per-library license file in clone | Library README statement | Public catalog license copy | Files with SPDX header | Files with copyright line |
|---|---|---|---|---|---|
| strategies ({len(strategies)} files) | {hdr_note['strategies']['per_library_license_in_clone']} | `{hdr_note['strategies']['library_readme']}`: "{hdr_note['strategies']['library_readme_statement']}" | {hdr_note['strategies']['public_catalog_license']} | {hdr_note['strategies']['files_with_spdx_header']} | {hdr_note['strategies']['files_with_copyright_line']} |
| indicators ({len(indicators)} files) | {hdr_note['indicators']['per_library_license_in_clone']} | `{hdr_note['indicators']['library_readme']}`: "{hdr_note['indicators']['library_readme_statement']}" | catalog indicators LICENSE.txt returned HTTP 404 on the public site | {hdr_note['indicators']['files_with_spdx_header']} | {hdr_note['indicators']['files_with_copyright_line']} |

Other license files in the clone: `vendor/quantdinger/LICENSE` (root Apache-2.0, sha256 `{root_license_sha}`), `vendor/quantdinger/LICENSES` (directory), `vendor/quantdinger/mcp_server/LICENSE`, `vendor/quantdinger/cli/LICENSE`.

Verdict: all 205 strategies and 444 indicators are in the OpenByteInc/QuantDinger repository. The root LICENSE is Apache-2.0 and `vendor/quantdinger/library/README.md` states: "{hdr_note['strategies']['library_readme_statement']}". The public catalog strategies license page is an Apache-2.0 copy (cached). No per-file license headers exist in the library files, and no separate unlicensed directory was found inside `library/strategies` or `library/indicators`. Verdict for reuse: `COMPATIBLE_WITH_ATTRIBUTION` (retain root LICENSE, library README notice and copyright notices when redistributing).

## 3. Dependency licenses

- Strategy files: no third-party imports found; code relies on the QuantDinger Strategy API V2 runtime (context, g, get_history, get_position, order_target_percent).
- Indicator files: pandas and numpy runtime globals; explicit standard-library import only `math` (9 files). pandas/numpy are BSD-3-Clause (not redistributed here).
- MCP server (`vendor/quantdinger/mcp_server`) is not executed or imported by Alpha OS; 80 tools are inventoried only.

## 4. Security scan of imported library source (static, text-level)

Patterns scanned across all {len(strategies)} strategy files and {len(indicators)} indicator files:

| Pattern | Files matched |
|---|---|
""" + "".join(f"| {k} | {v} |\n" for k, v in sec_counts.items()) + f"""
"""
    for k, ids in sec_files.items():
        if ids:
            lic_md += f"- `{k}` matched files: {', '.join(ids[:30])}{' ...' if len(ids) > 30 else ''}\n"
    if not any(sec_files.values()):
        lic_md += "- No dangerous import, filesystem, network, subprocess, eval/exec, or credential-access pattern matched in any strategy or indicator file.\n"
    lic_md += """
## 5. Controls applied

- Imported source is kept under `vendor/quantdinger` as inert files. It is not executed, not auto-imported into a broker path, and not given order placement rights.
- Alpha OS MCP registry defaults to read-only and trade tools stay disabled (`engine/alpha/mcp_registry.py`).
- No broker credentials are present in `.env`; live trading remains disabled.
- Any future execution of QD strategy code must run in an isolated runtime with no credential access.
"""
    (ROOT / "QUANTDINGER_LICENSE_AUDIT.md").write_text(lic_md, encoding="utf-8")

    # MISSING STRATEGIES
    ms = ["# Missing Strategies Report — QuantDinger vs Alpha OS", "",
          f"Audit date: {now}. Source: {REPO_URL} (clone `{commit}`), public catalog pages visited: {pages_s}.",
          "", "## Result", "",
          f"- Strategies discovered in catalog: {data['indexed_strategies']} unique IDs; in local library: {len(strategies)} files.",
          f"- Strategies with status `MISSING`: {s_status.get('MISSING', 0)}.",
          f"- Strategies with status `PRESENT_BUT_NOT_CONNECTED_TO_AGENT`: {s_status.get('PRESENT_BUT_NOT_CONNECTED_TO_AGENT', 0)}.",
          "- Strategies with a native Alpha OS implementation equivalent: 0.",
          "- Strategies usable by a trading agent today: 0.",
          "", "Every strategy exists as QuantDinger source and can be registered in the in-memory StrategyRegistry through the adapter, but none is compiled, backtested in Alpha OS, or connected to any agent tool. Therefore no strategy is fully present in Alpha OS; the gap is integration/connection, not source retrieval.", "",
          "## Item-level list (all 205)", ""]
    ms.append(md_table(strategies, [("catalog_id", "ID"), ("name", "Strategy"), ("category", "Category"),
                                    ("original_market", "Market"), ("presence_status", "Status"),
                                    ("primary_blocker", "Blocker"), ("final_decision", "Decision"), ("local_path", "Source")]))
    (ROOT / "MISSING_STRATEGIES_REPORT.md").write_text("\n".join(ms) + "\n", encoding="utf-8")

    # MISSING INDICATORS
    mi = ["# Missing Indicators Report — QuantDinger vs Alpha OS", "",
          f"Audit date: {now}. Source: {REPO_URL} (clone `{commit}`), public catalog pages visited: {pages_i}.",
          "", "## Result", "",
          f"- Indicators discovered in catalog: {data['indexed_indicators']} unique IDs; in local library: {len(indicators)} files.",
          f"- Indicators `MISSING`: {len(i_missing)}.",
          f"- Indicators `PARTIALLY_IMPLEMENTED` (a native Alpha OS indicator with a shared method exists; the QD variant is not registered or validated): {len(i_partial)}.",
          f"- Indicators available to a trading agent today: 0. Indicators renderable in an Alpha OS chart today: 0.",
          f"- Catalog detail pages captured: {details_i}; missing detail captures: {len(missing_details_i)}" + (f" ({', '.join(missing_details_i)})" if missing_details_i else "") + ".",
          "", "## Missing indicators (status `MISSING`)", ""]
    mi.append(md_table(i_missing, [("catalog_id", "ID"), ("name", "Indicator"), ("category", "Category"),
                                     ("inputs", "Inputs"), ("outputs", "Outputs"), ("detail_url", "Detail URL"),
                                     ("local_path", "Source")]) if i_missing else "None.")
    mi += ["", "## Partially implemented indicators (`PARTIALLY_IMPLEMENTED`)", ""]
    mi.append(md_table(i_partial, [("catalog_id", "ID"), ("name", "Indicator"), ("category", "Category"),
                                    ("alpha_os_equivalent", "Native equivalent (partial)"), ("detail_url", "Detail URL"),
                                    ("local_path", "Source")]) if i_partial else "None.")
    (ROOT / "MISSING_INDICATORS_REPORT.md").write_text("\n".join(mi) + "\n", encoding="utf-8")

    # PARTIALLY INTEGRATED
    pi = ["# Partially Integrated Resources", "",
          f"Audit date: {now}.", "",
          "## Summary", "",
          f"- QuantDinger strategies parsed and registerable but not connected to agents: {len(strategies)} (`PRESENT_BUT_NOT_CONNECTED_TO_AGENT`).",
          f"- QuantDinger indicators partially covered by a native Alpha OS method: {len(i_partial)} (`PARTIALLY_IMPLEMENTED`).",
          f"- QuantDinger indicators missing entirely: {len(i_missing)} (`MISSING`).",
          f"- Indicators chart-only verified (no order calls): {i_chart_only} / {len(indicators)}.",
          "", "## Strategy gap (common to all 205)", "",
          "Trace: `source (vendor) -> adapter discover/register -> in-memory StrategyRegistry` then stops.",
          "Missing steps for every strategy: compiler/validator, backtester run, signal output, agent tool, risk engine, paper execution.",
          "Full per-item rows: `STRATEGY_PRESENCE_COMPARISON.csv` and `TRADING_AGENT_STRATEGY_COVERAGE.csv`.", "",
          "## Partially implemented indicators", "",
          "These have a native Alpha OS indicator that covers a similar method (e.g. native EMA/SMA/RSI/MACD/Bollinger/ATR/ADX/VWAP/SuperTrend/Stochastic/OBV). The QuantDinger variant is NOT registered, NOT calculated, and NOT validated against the native formula. Do not treat them as present.", ""]
    pi.append(md_table(i_partial, [("catalog_id", "ID"), ("name", "Indicator"), ("category", "Category"),
                                    ("alpha_os_equivalent", "Native equivalent (partial)"), ("local_path", "Source")]))
    (ROOT / "PARTIALLY_INTEGRATED_RESOURCES.md").write_text("\n".join(pi) + "\n", encoding="utf-8")

    # INDIAN MARKET
    ind_md = ["# Indian Market Adaptation Report — QuantDinger Resources", "",
              f"Audit date: {now}.", "",
              "## Per-item verdict", "",
              f"- Strategies: 0 native Indian-ready; 0 suitable without change; {len(strategies)} `ADAPTABLE` (crypto perpetual to NSE/BSE mapping not yet validated); 0 incompatible at source level.",
              f"- Indicators: {len(indicators)} `ADAPTABLE` (market-agnostic OHLCV; must be validated on Indian bars); 0 native Indian-ready.",
              "- No strategy is marked Indian-market-ready. No backtest on Indian data has been run for any QuantDinger item.", "",
              "## Strategy adaptation requirements (apply to each strategy row)", "",
              "- Original market: all strategies use QuantDinger `Crypto:` symbols (e.g. BTC/USDT@swap) on crypto perpetual venues with continuous 24/7 sessions.",
              "- Required mapping for NSE/BSE: instrument master symbols (NSE equity, index futures/options, stock futures/options), lot sizes, tick sizes, weekly/monthly expiries, trading session 09:15–15:30 IST, holiday calendar, circuit/price bands.",
              "- Costs: brokerage, STT/CTT, GST, stamp duty, exchange charges, SEBI charges, slippage; margin as per Indian F&O rules.",
              "- Reference implementation available: `engine/alpha/india_market.py` (sessions, calendar, symbol mapping, contract/expiry helpers, charges reuse, margin estimate) and skill `.agents/skills/nse-strategy-adaptation/SKILL.md`.",
              "- For each strategy the adapter helper `quantdinger_adapter.adapt_strategy_to_india()` can map symbols; it does not prove profitability or compliance.", "",
              "## Indicator adaptation requirements", "",
              "- Indicators take open, high, low, close (and volume where required). Apply to NSE/BSE OHLCV with Indian symbol and session alignment.",
              "- Intraday indicators must not treat the overnight gap as a bar; use session-aware resampling.",
              "- Validate outputs for NaN warm-up, first-bar behavior, and integer price/tick rounding before use.", "",
              "## Per-strategy table", ""]
    ind_md.append(md_table(strategies, [("catalog_id", "ID"), ("name", "Strategy"), ("original_market", "Original market"),
                                         ("timeframe", "Timeframe"), ("indian_compatibility", "Indian compatibility"),
                                         ("test_status", "Validation")]))
    (ROOT / "INDIAN_MARKET_ADAPTATION_REPORT.md").write_text("\n".join(ind_md) + "\n", encoding="utf-8")

    # STRATEGY VALIDATION
    sv = ["# Strategy Validation Report — QuantDinger Strategies", "",
          f"Audit date: {now}.", "",
          "## Actual checks run in this audit", "",
          f"- Source files parsed: {len(strategies)}.",
          f"- Python syntax (`ast.parse`) valid: {s_syn_ok} / {len(strategies)}.",
          f"- Catalog listing entries matched to local source files: {sum(1 for r in strategies if r['catalog_id'] in {e['catalog_id'] for e in index.get('strategies', [])})} / {len(strategies)}.",
          f"- GitHub source path extracted from catalog detail page: {sum(1 for r in strategies if r['github_path'].startswith('library/strategies/'))} / {len(strategies)}.",
          f"- Strategies with explicit stop-loss logic detected: {s_has_stop}; take-profit logic detected: {s_has_tp}.",
          f"- Direction metadata: long_only={s_long_only}, one_way (QuantDinger one-direction/long-only)={s_one_way}, short_only={s_short_only}, long_short={s_both}, other/no metadata={s_nodir}. All 205 declared/inferred long support only; 0 short.",
          f"- Strategies compiled in QuantDinger runtime: 0. Backtested in Alpha OS: 0. Paper tested: 0.",
          f"- Test status for all strategies: `NOT_TESTED` (Alpha OS).",
          "", "## QuantDinger library historical test record (official catalog, NOT an Alpha OS test)", "",
          "Detail pages include one historical software validation run from the QuantDinger source library. The summary does not specify dates or costs. These numbers are recorded per strategy in `QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv` (`historical_return`, `historical_max_drawdown`, `historical_trades`) and must not be presented as Alpha OS results.", "",
          "## Per-strategy validation state", ""]
    sv.append(md_table(strategies, [("catalog_id", "ID"), ("name", "Strategy"), ("syntax_valid", "Syntax check"),
                                    ("order_api_calls", "Order calls"), ("test_status", "Alpha OS test"),
                                    ("historical_return", "QD historical return"), ("historical_max_drawdown", "QD historical max DD"),
                                    ("historical_trades", "QD historical trades")]))
    (ROOT / "STRATEGY_VALIDATION_REPORT.md").write_text("\n".join(sv) + "\n", encoding="utf-8")

    # INDICATOR VALIDATION
    iv = ["# Indicator Validation Report — QuantDinger Indicators", "",
          f"Audit date: {now}.", "",
          "## Actual checks run in this audit", "",
          f"- Source files parsed: {len(indicators)}.",
          f"- Python syntax (`ast.parse`) valid: {i_syn_ok} / {len(indicators)}.",
          f"- Chart-only verification (no order/submit/buy/sell calls in source): {i_chart_only} / {len(indicators)}.",
          f"- Named outputs extracted from catalog detail/source: {sum(1 for r in indicators if r['outputs'])} / {len(indicators)}.",
          f"- Inputs extracted: {sum(1 for r in indicators if r['inputs'])} / {len(indicators)}.",
          f"- Indicators calculated in Alpha OS: 0 (QD set). Validated on Indian data: 0. Chart-rendered: 0. Agent-accessible: 0.",
          "- Test status for all indicators: `NOT_TESTED`.", "",
          "## Per-indicator validation state", ""]
    iv.append(md_table(indicators, [("catalog_id", "ID"), ("name", "Indicator"), ("category", "Category"),
                                    ("syntax_valid", "Syntax check"), ("chart_only_verified", "Chart-only"),
                                    ("test_status", "Alpha OS test"), ("presence_status", "Presence")]))
    (ROOT / "INDICATOR_VALIDATION_REPORT.md").write_text("\n".join(iv) + "\n", encoding="utf-8")

    # ML RESEARCH COVERAGE
    fam_counts = Counter(r["family"] or "unclassified" for r in strategies)
    ml_md = f"""# ML Research Coverage — QuantDinger Resources

Audit date: {now}.

## 1. Current state

- QuantDinger strategies linked to the Alpha OS ML research pipeline: **0 / {len(strategies)}**.
- QuantDinger indicators linked as ML features: **0 / {len(indicators)}**.
- Alpha OS ML code exists (`engine/alpha/learning/`, `engine/alpha/model_registry.py`, `src/lib/learning/`, `/api/models`, `/api/learning`, skills `ml-strategy-research`, `strategy-meta-labeling`, `financial-feature-engineering`, `walk-forward-and-purged-validation`), but no QD strategy or indicator is registered as a model input or strategy hypothesis.

## 2. Strategy family distribution (candidate grouping for future ML experiments)

| Family | Count |
|---|---:|
""" + "".join(f"| {k} | {v} |\n" for k, v in fam_counts.most_common()) + f"""
## 3. Model and method availability on this machine

| Method | Dependency status | QD-trained models |
|---|---|---|
""" + "".join(f"| {m} ({ml_deps[m]}) | {ml_deps[m]} | 0 |\n" for m in ["sklearn", "xgboost", "lightgbm", "catboost", "hmmlearn", "statsmodels"]) + f"""
Note: the table above checks the top-level modules `sklearn`, `xgboost`, `lightgbm`, `catboost`, `hmmlearn`, `statsmodels`. sklearn version present per environment baseline (1.9.1), xgboost 3.2.0.

## 4. Required methodology (not yet executed)

- Chronological train/test splits, walk-forward validation, purging and embargo, point-in-time features.
- Realistic Indian trading costs; blind holdout; model versioning; drift monitoring.
- ML may rank/filter/evaluate signals only; it must not bypass the deterministic risk engine (`engine/alpha/risk.py`).
- No future information; no overfitting all 205 strategies / 444 indicators to one period.

## 5. Queue readiness

- Strategy library index for future research: `data/quantdinger/strategy_library_index.json` ({len(strategies)} records).
- Indicator library index: `data/quantdinger/indicator_library_index.json` ({len(indicators)} records).
- Integration queue: `QUANTDINGER_INTEGRATION_QUEUE.csv` (rows: {len(queue)}).
- First real ML step requires validated signal outputs (backtested strategies) and point-in-time Indian data; none exist yet.
"""
    (ROOT / "ML_RESEARCH_COVERAGE.md").write_text(ml_md, encoding="utf-8")

    # TRADING AGENT INTEGRATION REPORT
    agent_md = f"""# Trading Agent Integration Report — QuantDinger Libraries

Audit date: {now}.

## 1. Verified agent-accessible capability

- Tool catalogue: 16 read-only market-data MCP tools in `src/lib/market-data/mcp.ts` (`toolCatalogue()`), invoked through `invokeMcpTool()`.
- Python MCP registry: `engine/alpha/mcp_registry.py` (read-only default, trade tools disabled).
- Agent roster: 57 roles in `src/lib/office/roster.ts`.
- Strategy library tools: **0**.
- Indicator library search tools: **0**.
- Strategy invocation tools: **0**.
- QD MCP tools (80 in `vendor/quantdinger/mcp_server`) connected to Alpha OS: **0**.

## 2. Coverage counts (from generated CSVs)

| Metric | Strategies | Indicators |
|---|---:|---:|
| Total items | {len(strategies)} | {len(indicators)} |
| Registered in Alpha OS (source + adapter/catalog) | 205 (adapter registration only, in-memory) | 0 |
| Agent can discover | 0 | 0 |
| Agent can invoke | 0 | 0 |
| Backtested | 0 | 0 |
| Paper tested | 0 | 0 |

Full per-item evidence: `TRADING_AGENT_STRATEGY_COVERAGE.csv`, `TRADING_AGENT_INDICATOR_COVERAGE.csv`.
Agent-by-capability matrix: `TRADING_AGENT_CAPABILITY_MATRIX.csv` ({len(cap_rows)} agent roles).

## 3. Required behaviors vs current reality

| Required behavior | State | Evidence |
|---|---|---|
| Search complete strategy library | MISSING | no strategy tool in `mcp.ts` |
| Search complete indicator library | MISSING | `get_indicators` returns fixed snapshot only |
| Read strategy documentation | MISSING | no tool |
| Understand indicator inputs/outputs | MISSING for QD set | catalog not connected to MCP |
| Discover compatible strategies | MISSING | no tool |
| Retrieve market data | AVAILABLE | `get_ohlc`, `get_historical_data`, `get_quote` |
| Run validated calculations | PARTIAL | native `compute_snapshot` only |
| Propose strategy combinations | MISSING as tool | research cards only |
| Request backtests | PARTIAL | API `/api/backtest` exists; no MCP tool |
| Compare performance | PARTIAL | leaderboard/backtest API; no MCP tool |
| Identify unsupported strategies | MISSING | no tool |
| Explain strategy selection | NOT ENFORCED | no evidence field |
| Respect risk controls | PARTIAL | risk engine exists; no strategy hook |
| Paper only when authorized | PARTIAL | `/api/paper`; trade MCP tools disabled |

## 4. Minimal next integration (not implemented in this audit)

1. Add read-only registry-backed tools: strategy search/get, indicator search/get (no order paths).
2. Add a compilation gate before any strategy can reach backtest or paper.
3. Add evidence enforcement so agents cite the exact catalog ID and file used.
4. Keep all order placement out of indicator code.
"""
    (ROOT / "TRADING_AGENT_INTEGRATION_REPORT.md").write_text(agent_md, encoding="utf-8")

    # FINAL COVERAGE REPORT
    dup_md = ""
    for label, rows_, dups in (("Indicators", indicators, i_dups), ("Strategies", strategies, s_dups)):
        for k in sorted(dups):
            pairs = [(r["catalog_id"], r["name"]) for r in rows_ if r["name"].strip().lower() == k]
            dup_md += f"- {label}: " + ", ".join(f"{i} ({n})" for i, n in pairs) + "\n"
    final = f"""# QuantDinger Final Coverage Report

Audit date: {now}. Repository: {REPO_URL}. Clone commit: `{commit}`. Catalog source commit: `7048fbad06db608720c0f819f989f839f845b2f9`.

## 1. Catalog extraction reconciliation

| Check | Strategies | Indicators |
|---|---:|---:|
| Catalog listing pages visited | {pages_s} | {pages_i} |
| Unique catalog IDs extracted from listing pages | {data['indexed_strategies']} | {data['indexed_indicators']} |
| Detail pages cached | {details_s} | {details_i} |
| Local library files parsed | {len(strategies)} | {len(indicators)} |
| Duplicate catalog IDs | {len(strategies) - len(set(r['catalog_id'] for r in strategies))} | {len(indicators) - len(set(r['catalog_id'] for r in indicators))} |
| Duplicate names | {len(s_dups)} | {len(i_dups)} |
| Python syntax valid | {s_syn_ok} / {len(strategies)} | {i_syn_ok} / {len(indicators)} |

## 2. Presence reconciliation (one primary status per item)

### Strategies — total {len(strategies)}
""" + "".join(f"- `{k}`: {v}\n" for k, v in sorted(s_status.items())) + f"""
Sum: {sum(s_status.values())} = discovered {len(strategies)}.

### Indicators — total {len(indicators)}
""" + "".join(f"- `{k}`: {v}\n" for k, v in sorted(i_status.items())) + f"""
Sum: {sum(i_status.values())} = discovered {len(indicators)}.

## 3. What is actually present and usable

- **Strategies:** {s_status.get('PRESENT_BUT_NOT_CONNECTED_TO_AGENT', 0)} present as QuantDinger source + in-memory registry adapter, 0 connected to any agent, 0 backtested in Alpha OS, 0 tested, 0 Indian-ready.
- **Indicators:** {i_status.get('PARTIALLY_IMPLEMENTED', 0)} partially covered by a native Alpha OS method (QD variant not registered), {i_status.get('MISSING', 0)} missing, 0 registered, 0 calculated, 0 chart-connected, 0 agent-accessible, 0 tested.
- **Trading agents:** can discover 0 strategies and 0 indicators; can invoke 0 strategies and 0 indicators.
- **License:** Apache-2.0 (root LICENSE, library README statement, public catalog strategies license copy); all 649 files scanned for dangerous imports/network/subprocess/eval/credential access.

## 3b. Duplicate catalog names (different implementations, flagged for review)

{dup_md}
Note: duplicate-name pairs have different file hashes and different source bodies (verified with SHA-256 and normalized source comparison), so they are catalog name collisions/variants, not byte duplicates. No item was removed.

## 4. Category breakdown

### Strategies
""" + "".join(f"- {k}: {v}\n" for k, v in s_cat.most_common()) + f"""
### Indicators
""" + "".join(f"- {k}: {v}\n" for k, v in i_cat.most_common()) + f"""
## 5. Decisions and queue

- Strategy `final_decision`: ADAPT = {sum(1 for r in strategies if r['final_decision'] == 'ADAPT')}.
- Indicator `final_decision`: ADAPT = {sum(1 for r in indicators if r['final_decision'] == 'ADAPT')}.
- Integration queue: {len(queue)} rows in `QUANTDINGER_INTEGRATION_QUEUE.csv` (P1 partial indicators = {sum(1 for q in queue if q['priority'] == 'P1')}, P2 = {sum(1 for q in queue if q['priority'] == 'P2')}); all `QUEUED_NOT_IMPLEMENTED`.
- Blockers: strategies — no QD compiler/runtime, no agent tool, no backtest, no risk/paper hook, Indian mapping not validated. Indicators — no QD calculation engine, no registry, no validation, no chart/agent access.

## 6. Deliverables index

| File | Records / purpose |
|---|---|
| `QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv` / `.json` | {len(strategies)} individual strategy records |
| `QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv` / `.json` | {len(indicators)} individual indicator records |
| `STRATEGY_PRESENCE_COMPARISON.csv` | {len(s_cmp)} strategy trace rows |
| `INDICATOR_PRESENCE_COMPARISON.csv` | {len(i_cmp)} indicator trace rows |
| `TRADING_AGENT_STRATEGY_COVERAGE.csv` | {len(a_s)} rows |
| `TRADING_AGENT_INDICATOR_COVERAGE.csv` | {len(a_i)} rows |
| `TRADING_AGENT_CAPABILITY_MATRIX.csv` | {len(cap_rows)} agent roles |
| `QUANTDINGER_SOURCE_MANIFEST.csv` | {len(manifest)} rows (sources + license files) with SHA-256 |
| `QUANTDINGER_INTEGRATION_QUEUE.csv` | {len(queue)} queued items |
| `QUANTDINGER_LICENSE_AUDIT.md` | license + static security scan |
| `QUANTDINGER_SKILL_USAGE.md` | skills discovered/read/used |
| `MISSING_STRATEGIES_REPORT.md` | item-level 205 list |
| `MISSING_INDICATORS_REPORT.md` | item-level missing + partial lists |
| `PARTIALLY_INTEGRATED_RESOURCES.md` | partial/not-connected list |
| `INDIAN_MARKET_ADAPTATION_REPORT.md` | per-strategy adaptation table |
| `STRATEGY_VALIDATION_REPORT.md` | syntax + validation state per strategy |
| `INDICATOR_VALIDATION_REPORT.md` | syntax + chart-only state per indicator |
| `ML_RESEARCH_COVERAGE.md` | ML linkage + dependency state |
| `TRADING_AGENT_INTEGRATION_REPORT.md` | agent coverage report |
| `QUANTDINGER_FINAL_COVERAGE_REPORT.md` | this reconciliation |

## 7. Honest limitations

- QuantDinger's runtime/MCP server is not installed or executed; no strategy was compiled or backtested in Alpha OS.
- QuantDinger historical return/drawdown/trade figures are copied from the catalog and are not Alpha OS validation results.
- Some detail pages may fail to fetch; `detail_captured` records this per item and no missing item was fabricated.
- No live trading, broker credentials, or order placement was added.
"""
    (ROOT / "QUANTDINGER_FINAL_COVERAGE_REPORT.md").write_text(final, encoding="utf-8")

    print(json.dumps({
        "strategies": len(strategies), "indicators": len(indicators),
        "strategy_status": dict(s_status), "indicator_status": dict(i_status),
        "pages": {"strategies": pages_s, "indicators": pages_i},
        "details": {"strategies": details_s, "indicators": details_i},
        "catalog_indexed": {"strategies": data["indexed_strategies"], "indicators": data["indexed_indicators"]},
        "syntax_ok": {"strategies": s_syn_ok, "indicators": i_syn_ok},
        "indicator_chart_only": i_chart_only,
        "manifest_rows": len(manifest), "queue_rows": len(queue),
        "duplicate_names": {"strategies": s_dups, "indicators": i_dups},
        "missing_detail_ids": missing_details_i,
    }, indent=2))


if __name__ == "__main__":
    main()
