#!/usr/bin/env python3
"""Phase 5 research probe: nselib (PyPI) — ARCHIVES-CLASS functions only.

Deliberate compliance decision: we test ONLY the functions that fetch
official public downloadable files from nsearchives.nseindia.com /
archives.nseindia.com (classification B). We do NOT invoke nselib's
www.nseindia.com /api/* live functions because those perform the
homepage cookie handshake + browser-UA pattern (classification D) which
Project Alpha's constraints forbid. The handshake would also simply be
blocked (403) from a datacentre IP.
"""
import traceback

print("nselib archives-class probe")
try:
    import nselib
    from nselib import capital_market
    print(f"nselib version: {getattr(nselib, '__version__', 'unknown')}")
except ImportError:
    raise SystemExit("nselib not installed — run: pip install nselib")

print("-" * 78)
print("[1] capital_market.equity_list()  -> EQUITY_L.csv (archives.nseindia.com)")
try:
    df = capital_market.equity_list()
    print(f"  OK: {len(df)} rows; columns={list(df.columns)}")
    print(df.head(3).to_string(max_colwidth=30))
except Exception as e:
    print(f"  FAILED: {type(e).__name__}: {str(e)[:300]}")
    traceback.print_exc(limit=1)

print("-" * 78)
print("[2] capital_market.bhav_copy_with_delivery('10-11-2026')"
      "  -> sec_bhavdata_full_10112026.csv (nsearchives)")
try:
    df = capital_market.bhav_copy_with_delivery("10-11-2026")
    print(f"  OK: {len(df)} rows; columns={list(df.columns)[:14]}")
    if len(df):
        cands = [c for c in df.columns if "SYMBOL" in c.upper()][:1] or [df.columns[0]]
        rel = df[df[cands[0]].astype(str).str.contains("RELIANCE", na=False)] if cands else df.head(3)
        print(rel.head(3).to_string(max_colwidth=22))
except Exception as e:
    print(f"  FAILED: {type(e).__name__}: {str(e)[:300]}")

print("-" * 78)
print("[3] capital_market.index_data? / fno bhavcopy archives functions")
try:
    funcs = [f for f in dir(capital_market) if not f.startswith("_")]
    print(f"  capital_market public functions: {funcs}")
except Exception as e:
    print(f"  FAILED: {e}")

try:
    from nselib import derivatives
    fns = [f for f in dir(derivatives) if not f.startswith("_")]
    print(f"  derivatives public functions: {fns}")
except Exception as e:
    print(f"  derivatives import failed: {e}")

print()
print("PROBE COMPLETE")
