"""Fetch every QuantDinger public catalog page + detail page into a disk cache.

Run: python scripts/qd_catalog_fetch.py
Output: data/qd_catalog_cache/*.html + data/qd_catalog_cache/index.json
"""
from __future__ import annotations

import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "qd_catalog_cache"

try:
    import requests
except Exception:
    print("requests not installed", file=sys.stderr)
    raise

BASE = "https://www.quantdinger.com"


UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")

def fetch(url: str, dest: Path, retries: int = 4, timeout: int = 20) -> bool:
    if dest.exists() and dest.stat().st_size > 500:
        return True
    dest.parent.mkdir(parents=True, exist_ok=True)
    last = None
    for attempt in range(retries):
        try:
            # Respectful pacing: one request at a time per worker, small delay.
            time.sleep(0.5)
            r = requests.get(url, timeout=timeout, headers={
                "User-Agent": UA, "Accept": "text/html,application/xhtml+xml"})
            if r.status_code == 200 and len(r.content) > 500:
                dest.write_bytes(r.content)
                return True
            last = f"HTTP {r.status_code}"
            if r.status_code == 403:
                time.sleep(4.0 * (attempt + 1))
                continue
        except Exception as e:
            last = str(e)
        time.sleep(0.8 * (attempt + 1))
    print(f"FAIL {url}: {last}", file=sys.stderr)
    return False


LISTING_RE = re.compile(
    r'<a\s+class="listing"\s+href="([^"]+)"[^>]*>\s*<span\s+class="number">(\d+)</span>\s*'
    r'<div>\s*<h2>(.*?)</h2>\s*<p>(.*?)</p>\s*</div>\s*<span\s+class="kind">(.*?)</span>',
    re.S,
)


def clean(s: str) -> str:
    s = re.sub(r"<[^>]+>", "", s or "")
    return re.sub(r"\s+", " ", s).strip()


def fetch_section(kind: str, start_url: str) -> list[dict]:
    """Discover page count, fetch all listing pages, then all detail pages."""
    index_html = CACHE / f"{kind}-page-1.html"
    fetch(start_url, index_html)
    html = index_html.read_text(encoding="utf-8", errors="ignore")
    pages = {int(x) for x in re.findall(r"page-(\d+)\.html", html)}
    max_page = max(pages) if pages else 1
    entries: list[dict] = []
    seen = set()
    for page in range(1, max_page + 1):
        url = start_url if page == 1 else f"{BASE}/{kind}/page-{page}.html"
        dest = CACHE / f"{kind}-page-{page}.html"
        if not fetch(url, dest):
            continue
        h = dest.read_text(encoding="utf-8", errors="ignore")
        for m in LISTING_RE.finditer(h):
            href, num, name, desc, cat = m.groups()
            slug = href.split("/")[-1]
            if slug in seen:
                continue
            seen.add(slug)
            entries.append({
                "catalog_id": num,
                "slug": slug.replace(".html", ""),
                "detail_url": f"{BASE}/{kind}/{href}",
                "name": clean(name),
                "description": clean(desc),
                "category": clean(cat),
                "listing_page": page,
            })
    return entries


def fetch_details(kind: str, entries: list[dict]) -> None:
    def one(e: dict) -> tuple[str, bool]:
        dest = CACHE / f"{kind}-detail-{e['catalog_id']}-{e['slug']}.html"
        return e["slug"], fetch(e["detail_url"], dest)
    with ThreadPoolExecutor(max_workers=3) as pool:
        futs = [pool.submit(one, e) for e in entries]
        done = 0
        for f in as_completed(futs):
            slug, ok = f.result()
            done += 1
            if done % 100 == 0:
                print(f"  {kind}: {done}/{len(entries)} detail pages")


def main() -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    out = {}
    for kind, start in (("strategies", f"{BASE}/strategies/index.html"),
                        ("indicators", f"{BASE}/indicators/index.html")):
        print(f"fetching {kind} listing pages...")
        entries = fetch_section(kind, start)
        print(f"  {kind}: {len(entries)} unique entries")
        fetch_details(kind, entries)
        out[kind] = entries
    (CACHE / "index.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    print("saved", CACHE / "index.json")


if __name__ == "__main__":
    main()
