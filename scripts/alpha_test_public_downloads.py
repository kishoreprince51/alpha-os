#!/usr/bin/env python3
"""Phase 3/5 research probe: official public download facilities
(NSE archives, BSE downloads, AMFI, RBI) + TejHQ keyless REST status.

Rules: single attempt per URL, honest User-Agent (no browser spoofing,
no cookie handshakes, no retries), 20s timeout, stream + first-bytes
inspection only (no bulk downloads). If a server blocks an honest client,
that is recorded as the result — we do NOT work around it.
"""
import time
import requests

UA = "ProjectAlpha-DataAudit/1.0 (compliance research; single polite request)"

URLS = [
    # --- NSE official download facilities (nsearchives / archives) ---
    ("NSE UDiFF CM bhavcopy 2026-11-09 (latest completed session)",
     "https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_20261109_F_0000.csv.zip"),
    ("NSE UDiFF CM bhavcopy 2026-11-11 (same-day availability check)",
     "https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_20261111_F_0000.csv.zip"),
    ("NSE legacy CM bhavcopy 2024-01-02 (historical depth check)",
     "https://archives.nseindia.com/content/historical/EQUITIES/2024/JAN/cm02012024bhav.csv.zip"),
    ("NSE sec_bhavdata_full (bhavcopy+delivery) 2026-11-09",
     "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_09112026.csv"),
    ("NSE indices close-all 2026-11-09",
     "https://nsearchives.nseindia.com/content/indices/ind_close_all_09112026.csv"),
    ("NSE F&O UDiFF bhavcopy 2026-11-09",
     "https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_20261109_F_0000.csv.zip"),
    ("NSE EQUITY_L security master",
     "https://archives.nseindia.com/content/equities/EQUITY_L.csv"),
    ("NSE MTO delivery data 2026-11-09",
     "https://archives.nseindia.com/archives/equities/mto/MTO_09112026.DAT"),
    ("NSE F&O participant OI 2026-11-09",
     "https://nsearchives.nseindia.com/content/nsccl/fao_participant_oi_09112026.csv"),
    # --- BSE official download facility ---
    ("BSE UDiFF CM bhavcopy 2026-11-09",
     "https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_20261109_F_0000.CSV"),
    ("BSE legacy bhavcopy zip 2026-11-09",
     "https://www.bseindia.com/download/BhavCopy/Equity/EQ_ISINCODE_091126.zip"),
    # --- Public agency data ---
    ("AMFI NAVAll (daily NAV file)",
     "https://www.amfiindia.com/spages/NAVAll.txt"),
    ("RBI website reachability",
     "https://www.rbi.org.in/"),
    # --- TejHQ keyless REST (verified by research; re-verified here) ---
    ("TejHQ /v1/status (keyless)",
     "https://api.tejhq.dev/v1/status"),
    ("TejHQ /v1/ohlcv/nse/RELIANCE 2026-11-01..10 (keyless)",
     "https://api.tejhq.dev/v1/ohlcv/nse/RELIANCE?from=2026-11-01&to=2026-11-10"),
]


def probe(label, url):
    print("-" * 78)
    print(f"[{label}]\n  GET {url}")
    t0 = time.time()
    try:
        r = requests.get(url, headers={"User-Agent": UA, "Accept": "*/*"},
                         timeout=20, stream=True)
        dt = time.time() - t0
        clen = r.headers.get("Content-Length", "?")
        ctype = r.headers.get("Content-Type", "?")
        print(f"  -> HTTP {r.status_code}  ({dt:.2f}s)  type={ctype}  length={clen}")
        if r.status_code == 200:
            chunk = next(r.iter_content(chunk_size=2048), b"")
            text = chunk.decode("utf-8", "replace")[:400].replace("\n", "\\n").replace("\r", "")
            print(f"  first bytes: {text}")
            if "json" in (ctype or ""):
                try:
                    print(f"  json: {json_summarize(r, chunk)}")
                except Exception:
                    pass
        else:
            text = (r.content or b"")[:200].decode("utf-8", "replace")
            if text.strip():
                print(f"  body: {text}")
        r.close()
    except Exception as e:
        print(f"  -> FAILED: {type(e).__name__}: {e}")
    time.sleep(1.5)


def json_summarize(r, first):
    body = first + b"".join(c for c in r.iter_content(chunk_size=65536) if c)
    import json as _j
    d = _j.loads(body)
    s = _j.dumps(d)
    return s[:700]


for label, url in URLS:
    probe(label, url)
print()
print("PROBE COMPLETE")
