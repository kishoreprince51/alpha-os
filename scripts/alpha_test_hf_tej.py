#!/usr/bin/env python3
"""Phase 4 research probe: TejHQ HuggingFace dataset (tejhq/indian-markets)
plus the other notable public Indian-market HF datasets found in research.

Checks: dataset metadata (public? gated? last update? licence tags?),
file tree with sizes, and an actual read of a small Parquet file with
PyArrow (schema + sample rows). No authentication token is used anywhere.
"""
import json
import requests

UA = "ProjectAlpha-DataAudit/1.0 (compliance research)"


def get(url, timeout=30):
    r = requests.get(url, headers={"User-Agent": UA}, timeout=timeout)
    return r.status_code, r


def show_dataset_meta(ds_id):
    print("=" * 78)
    print(f"DATASET: {ds_id}")
    code, r = get(f"https://huggingface.co/api/datasets/{ds_id}")
    print(f"  api -> HTTP {code}")
    if code != 200:
        print(f"  body: {r.text[:300]}")
        return None
    d = r.json()
    print(f"  private={d.get('private')}  gated={d.get('gated')}  "
          f"downloads={d.get('downloads')}  likes={d.get('likes')}")
    print(f"  lastModified={d.get('lastModified')}  createdAt={d.get('createdAt')}")
    tags = [t for t in d.get("tags", []) if "license" in t or "size" in t]
    print(f"  licence/size tags: {tags}")
    card = d.get("cardData") or {}
    lic = card.get("license")
    print(f"  cardData.license: {lic}")
    return d


def show_tree(ds_id, path="", limit=14):
    url = (f"https://huggingface.co/api/datasets/{ds_id}/tree/main/{path}"
           if path else f"https://huggingface.co/api/datasets/{ds_id}/tree/main")
    code, r = get(url)
    if code != 200:
        print(f"  tree[{path or '/'}] -> HTTP {code}: {r.text[:200]}")
        return
    entries = r.json()
    print(f"  tree[{path or 'root'}] ({len(entries)} entries, first {min(limit, len(entries))}):")
    for e in entries[:limit]:
        size = e.get("size")
        if size and size > 1024 * 1024:
            size_s = f"{size / 1024 / 1024:.1f}MB"
        elif size:
            size_s = f"{size / 1024:.1f}KB"
        else:
            size_s = "dir"
        print(f"    {e['type']:5} {e['path']:60} {size_s}")


def read_parquet_sample(url, label, max_rows=4):
    print(f"  downloading {label} ...")
    code, r = get(url, timeout=60)
    print(f"  -> HTTP {code}, {len(r.content)} bytes")
    if code != 200:
        return
    try:
        import pyarrow.parquet as pq
        import io
        pf = pq.ParquetFile(io.BytesIO(r.content))
        print(f"  schema: {pf.schema_arrow}")
        print(f"  rows: {pf.metadata.num_rows}, row groups: {pf.metadata.num_row_groups}")
        tbl = pf.read()
        df = tbl.to_pandas()
        print(f"  first {max_rows} rows:")
        print(df.head(max_rows).to_string(max_colwidth=28))
        print(f"  last {max_rows} rows:")
        print(df.tail(max_rows).to_string(max_colwidth=28))
    except Exception as e:
        print(f"  PARQUET READ FAILED: {type(e).__name__}: {e}")


# ---- TejHQ primary target ----
meta = show_dataset_meta("tejhq/indian-markets")
if meta:
    for sub in ["", "symbol_history", "nse", "actions", "prices_adjusted", "delivery", "metrics", "universe"]:
        show_tree("tejhq/indian-markets", sub)
    # datasets-server probes (may fail for partitioned datasets)
    for dsurl in [
        "https://datasets-server.huggingface.co/splits?dataset=tejhq/indian-markets",
        "https://datasets-server.huggingface.co/info?dataset=tejhq/indian-markets",
    ]:
        code, r = get(dsurl)
        print(f"  datasets-server {dsurl.split('?')[0].split('/')[-1]} -> HTTP {code}: {r.text[:220]}")
    # actual data read — small file verified by research (73KB)
    read_parquet_sample(
        "https://huggingface.co/datasets/tejhq/indian-markets/resolve/main/symbol_history/nse.parquet",
        "symbol_history/nse.parquet (symbol mapping)")

# ---- Other discovered datasets (metadata only) ----
for ds in ["vishnun0027/indian-market-historical-ohlcv",
           "xxparthparekhxx/indian-stock-market-minute-data",
           "THULab/indian_markets"]:
    m = show_dataset_meta(ds)
    if m:
        show_tree(ds, "")

print()
print("PROBE COMPLETE")
