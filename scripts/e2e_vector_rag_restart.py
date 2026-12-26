"""Restart-persistence browser E2E for the vector/RAG system.

Run AFTER the server has been restarted (same database):
    BASE_URL=... E2E_PASSWORD=... python scripts/e2e_vector_rag_restart.py
Asserts the previously uploaded document is still indexed, searchable from a
fresh browser session, and its source preview/provenance is intact.
"""
import json
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:3000").rstrip("/")
PASSWORD = os.environ.get("E2E_PASSWORD", "AlphaOS@2026Admin!")
OUT = Path(os.environ.get("E2E_OUT", "reports/e2e_rag"))
state_path = OUT / "rag_state.json"
state = json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else {}
filename = state.get("filename", "drawdown-guard-policy.md")
query = state.get("query", "How should the desk act after big losses?")
doc_id = state.get("docId")
results = []


def record(name, ok, detail=""):
    results.append({"name": name, "ok": bool(ok), "detail": str(detail)[:1000]})
    print(f"  {'PASS' if ok else 'FAIL'}  {name}  {str(detail)[:200]}")


def launch(p):
    kwargs = {"headless": True}
    exe = os.environ.get("E2E_CHROMIUM_EXECUTABLE")
    if exe:
        kwargs["executable_path"] = exe
    args = []
    if os.environ.get("E2E_NO_SANDBOX") == "1" or exe:
        args += ["--no-sandbox", "--disable-dev-shm-usage"]
    if args:
        kwargs["args"] = args
    return p.chromium.launch(**kwargs)


with sync_playwright() as p:
    browser = launch(p)
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000})
    page = ctx.new_page()
    page.goto(BASE + "/login", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_selector("#identifier", timeout=30000)
    page.fill("#identifier", "owner")
    page.fill("#password", PASSWORD)
    page.click("button[type=submit]")
    page.wait_for_url(lambda u: "/login" not in u, timeout=90000)
    page.wait_for_selector("[role=tab][data-workspace]", timeout=90000)
    page.wait_for_timeout(1500)

    # API-level persistence check
    health = page.evaluate("async () => { const r = await fetch('/api/knowledge/health'); return { status: r.status, body: await r.json() }; }")
    hdata = health["body"].get("data") or {}
    record("restart: health ONLINE after server restart", health["status"] == 200 and hdata.get("state") == "ONLINE" and hdata.get("backend") == "sqlite",
           f"state={hdata.get('state')} backend={hdata.get('backend')} vectors={hdata.get('vector', {}).get('pointCount')}")

    search = page.evaluate("""async (q) => {
        const r = await fetch('/api/knowledge/search', { method: 'POST', headers: {'content-type':'application/json'},
            body: JSON.stringify({ q, mode: 'hybrid', topK: 8 }) });
        return { status: r.status, body: await r.json() };
    }""", query)
    sres = ((search["body"].get("data") or {}).get("results") or [])
    hit = next((x for x in sres if "drawdown-guard-policy" in (x.get("title") or "") or x.get("sourceFile") == filename), None)
    record("restart: persisted document found by new browser session", search["status"] == 200 and hit is not None,
           f"results={[x.get('title') for x in sres][:4]}")
    record("restart: citation/provenance intact after restart", bool(hit) and hit.get("pageNo") == 1 and "chunk#" in (hit.get("citation") or "") and hit.get("sourceFile") == filename,
           f"citation={hit.get('citation') if hit else None}")

    # UI-level check: open Knowledge Center -> Search -> same query
    page.locator('[role="tab"][data-workspace="aioffice"]').first.click()
    page.wait_for_timeout(1000)
    page.locator('aside nav button[data-view="knowledge"]').first.scroll_into_view_if_needed()
    page.locator('aside nav button[data-view="knowledge"]').first.click()
    page.wait_for_timeout(2000)
    page.get_by_role("button", name="Search", exact=True).first.click()
    page.wait_for_timeout(800)
    page.fill('input[placeholder="Ask a natural-language question…"]', query)
    page.get_by_role("button", name="Search", exact=True).last.click()
    found_ui = False
    for _ in range(25):
        page.wait_for_timeout(800)
        t = page.inner_text("body")
        if "drawdown-guard-policy" in t and "chunk#" in t:
            found_ui = True
            break
    page.screenshot(path=str(OUT / "06_restart_search.png"), full_page=True)
    record("restart: UI search returns persisted document", found_ui, f"query={query}")

    browser.close()

summary = {"generated_at": __import__("datetime").datetime.now().isoformat(timespec="seconds"), "pass": sum(1 for r in results if r["ok"]), "fail": sum(1 for r in results if not r["ok"]), "results": results}
(OUT / "results_restart.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
print(f"\nSUMMARY pass={summary['pass']} fail={summary['fail']}")
sys.exit(0 if summary["fail"] == 0 else 1)
