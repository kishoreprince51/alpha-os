#!/usr/bin/env python3
"""Follow-up: remaining public-source probes (BSE legacy, AMFI, RBI, TejHQ)."""
import time
import requests

UA = "ProjectAlpha-DataAudit/1.0 (compliance research; single polite request)"
URLS = [
    ("BSE legacy bhavcopy zip 2026-11-09",
     "https://www.bseindia.com/download/BhavCopy/Equity/EQ_ISINCODE_091126.zip"),
    ("AMFI NAVAll (daily NAV file)",
     "https://www.amfiindia.com/spages/NAVAll.txt"),
    ("RBI website reachability",
     "https://www.rbi.org.in/"),
    ("TejHQ /v1/status (keyless)",
     "https://api.tejhq.dev/v1/status"),
    ("TejHQ /v1/ohlcv/nse/RELIANCE 2026-11-01..11 (keyless)",
     "https://api.tejhq.dev/v1/ohlcv/nse/RELIANCE?from=2026-11-01&to=2026-11-11"),
    ("HuggingFace dataset page reachability (tejhq/indian-markets)",
     "https://huggingface.co/api/datasets/tejhq/indian-markets"),
]

for label, url in URLS:
    print("-" * 78)
    print(f"[{label}]\n  GET {url}")
    try:
        r = requests.get(url, headers={"User-Agent": UA, "Accept": "*/*"},
                         timeout=20, stream=True)
        print(f"  -> HTTP {r.status_code}  type={r.headers.get('Content-Type','?')}  "
              f"length={r.headers.get('Content-Length','?')}")
        if r.status_code == 200:
            chunk = next(r.iter_content(chunk_size=4096), b"")
            text = chunk.decode("utf-8", "replace")
            print(f"  first bytes: {text[:500]}")
        else:
            print(f"  body: {(r.content or b'')[:200].decode('utf-8','replace')}")
        r.close()
    except Exception as e:
        print(f"  -> FAILED: {type(e).__name__}: {e}")
    time.sleep(1.5)
print("DONE")
