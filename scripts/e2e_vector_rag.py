"""Vector/RAG browser E2E (Playwright, Chromium headless).

Runs against a running Alpha OS server with the owner already bootstrapped:
    BASE_URL=http://127.0.0.1:3000 E2E_PASSWORD=... python scripts/e2e_vector_rag.py

Journeys asserted (real status, persisted records, actual results — never just
"request submitted"):
  1. Upload a document (Markdown) with collection/department/access scope.
  2. Verify successful extraction (format + pages reported).
  3. Verify completed indexing (document + chunks + vector records via API).
  4. Search using different wording from the source (hybrid semantic+keyword).
  5. Open the returned source document.
  6. Verify page/chunk provenance in preview + citation.
  7. Ask the CEO Agent a question requiring that document.
  8. Verify the agent uses retrieved evidence (citation / retrieved excerpt).
  9. Test unauthorized access (agent permission + unauthenticated API).
 10. Persistence across restart is verified by e2e_vector_rag_restart.py.
"""
import json
import os
import sys
import time
import traceback
from datetime import datetime
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:3000").rstrip("/")
PASSWORD = os.environ.get("E2E_PASSWORD", "AlphaOS@2026Admin!")
OUT = Path(os.environ.get("E2E_OUT", "reports/e2e_rag"))
OUT.mkdir(parents=True, exist_ok=True)

results = []
console_errors = []
page_errors = []

SOURCE_TEXT = (
    "# Drawdown Guard Policy\n\n"
    "When daily losses exceed one percent of capital, the desk must stop opening new trades "
    "and review exposure with the risk officer. The incident is documented in the trading journal "
    "with position sizes, stop loss levels and the reason for each exit.\n\n"
    "The policy applies to every paper and live strategy and cannot be overridden by trading agents.\n"
)
FILENAME = "drawdown-guard-policy.md"
QUERY = "How should the desk act after big losses?"


def record(name, ok, detail=""):
    results.append({"name": name, "ok": bool(ok), "detail": str(detail)[:1200]})
    print(f"  {'PASS' if ok else 'FAIL'}  {name}  {str(detail)[:200]}")


def step(name, fn):
    try:
        fn()
    except Exception as exc:
        record(name, False, f"exception: {type(exc).__name__}: {exc}")
        traceback.print_exc()


def shot(page, name):
    try:
        page.screenshot(path=str(OUT / f"{name}.png"), full_page=True)
    except Exception:
        pass


def body(page):
    try:
        return page.inner_text("body")
    except Exception:
        return ""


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
    page.on("console", lambda m: console_errors.append({"text": m.text[:300], "url": page.url}) if m.type == "error" else None)
    page.on("pageerror", lambda e: page_errors.append({"error": str(e)[:300], "url": page.url}))

    # ── Login ──
    def login():
        page.goto(BASE + "/login", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_selector("#identifier", timeout=30000)
        page.fill("#identifier", "owner")
        page.fill("#password", PASSWORD)
        page.click("button[type=submit]")
        page.wait_for_url(lambda u: "/login" not in u, timeout=90000)
        page.wait_for_selector("[role=tab][data-workspace]", timeout=90000)
        page.wait_for_timeout(2000)
        record("login: owner reaches shell", "/login" not in page.url, page.url)
    step("login", login)

    # ── Open Knowledge Center ──
    def open_knowledge():
        page.locator('[role="tab"][data-workspace="aioffice"]').first.click()
        page.wait_for_timeout(1200)
        page.locator('aside nav button[data-view="knowledge"]').first.scroll_into_view_if_needed()
        page.locator('aside nav button[data-view="knowledge"]').first.click()
        page.wait_for_timeout(2500)
        text = body(page)
        record("knowledge center opens", "Knowledge Center" in text and "Vector RAG" in text, f"chars={len(text)}")
        record("health dashboard renders", "Vector Database" in text and "Embedding Model" in text, f"chars={len(text)}")
    step("open knowledge", open_knowledge)

    # ── Vector health (truthful statuses) ──
    def health_check():
        text = ""
        for _ in range(25):
            page.wait_for_timeout(800)
            text = body(page)
            if "SQLITE" in text.upper() and "local-hash-v1" in text:
                break
        shot(page, "01_health")
        record("vector backend shows SQLITE ONLINE", "SQLITE" in text.upper() and "ONLINE" in text.upper(), "backend SQLITE and status ONLINE shown in Vector Health")
        record("embedding provider shows local model", "local-hash-v1" in text and "LOCAL" in text.upper(), "local-hash-v1 present" if "local-hash-v1" in text else text[:300])
        h = page.evaluate("async () => { const r = await fetch('/api/knowledge/health'); return { status: r.status, body: await r.json() }; }")
        ok = h["status"] == 200 and h["body"].get("ok") is True and h["body"]["data"].get("backend") == "sqlite" and h["body"]["data"].get("state") == "ONLINE"
        record("health API confirms ONLINE + sqlite backend", ok, json.dumps(h["body"].get("data", {}).get("vector", {}))[:220])
    step("health", health_check)

    # ── Upload document ──
    doc_id = [None]
    def upload_document():
        src = OUT / FILENAME
        src.write_text(SOURCE_TEXT, encoding="utf-8")
        page.locator('button:has-text("Upload Knowledge")').first.click()
        page.wait_for_timeout(1200)
        selects = page.locator("select")
        # Collection / Department / Access scope
        selects.nth(0).select_option("RISK_PORTFOLIO")
        selects.nth(1).select_option("RISK_MGMT")
        selects.nth(2).select_option("OFFICE")
        page.set_input_files('input[type="file"]', str(src))
        # Wait for the result card with status STORED or DUPLICATE
        upload_ok = False
        for _ in range(60):
            page.wait_for_timeout(1000)
            t = body(page)
            if ("format markdown" in t or "STORED" in t or "DUPLICATE" in t) and "Upload Jobs" in t and FILENAME in t:
                if "format markdown" in t or "STORED" in t:
                    upload_ok = True
                    break
        text = body(page)
        shot(page, "02_upload")
        record("upload: document extracted and indexed", upload_ok and ("format markdown" in text or "STORED" in text), text[:0] or "upload result shown")
        record("upload: extraction reports format + pages", "format markdown" in text and "pages 1" in text, "format markdown / pages 1")
        record("upload: indexing reports chunks/vectors", "chunks" in text and "vectors" in text, "chunks and vectors shown")
        # Persisted records via API
        data = page.evaluate("""async (name) => {
            const r = await fetch('/api/knowledge/documents?limit=100');
            const j = await r.json();
            return (j.data?.documents || []).find(d => d.sourceFile === name || (d.title || '').includes('drawdown-guard-policy')) || null;
        }""", FILENAME)
        if data:
            doc_id[0] = data["id"]
            detail = page.evaluate("""async (id) => {
                const r = await fetch('/api/knowledge/documents?id=' + encodeURIComponent(id));
                const j = await r.json();
                return j.data?.document || null;
            }""", data["id"])
            record("indexing: persisted document INDEXED", data.get("indexStatus") == "INDEXED" and data.get("keywordIndexed") is True,
                   f"status={data.get('indexStatus')} keyword={data.get('keywordIndexed')} model={data.get('embeddingModel')} dim={data.get('embeddingDim')}")
            record("indexing: local embedding model metadata stored", data.get("embeddingModel") == "local-hash-v1" and data.get("embeddingDim") == 384,
                   f"{data.get('embeddingModel')}/{data.get('embeddingDim')}")
            chunks = (detail or {}).get("chunks") or []
            record("indexing: chunks persisted with page + hash provenance", len(chunks) >= 1 and chunks[0].get("pageNo") == 1 and len(str(chunks[0].get("contentHash", ""))) == 64,
                   f"chunks={len(chunks)} page={chunks[0].get('pageNo') if chunks else None}")
            record("indexing: source file + department + access scope stored",
                   data.get("sourceFile") == FILENAME and data.get("department") == "RISK_MGMT" and data.get("accessScope") == "OFFICE",
                   f"{data.get('sourceFile')}/{data.get('department')}/{data.get('accessScope')}")
        else:
            record("indexing: persisted document found via API", False, "document not found in /api/knowledge/documents")
    step("upload", upload_document)

    # ── Semantic/hybrid search with different wording ──
    def search_journey():
        page.get_by_role("button", name="Search", exact=True).first.click()  # tab (not header command palette)
        page.wait_for_timeout(800)
        page.fill('input[placeholder="Ask a natural-language question…"]', QUERY)
        page.get_by_role("button", name="Search", exact=True).last.click()
        found = False
        for _ in range(30):
            page.wait_for_timeout(800)
            t = body(page)
            if "drawdown-guard-policy" in t and "chunk#" in t:
                found = True
                break
        shot(page, "03_search")
        text = body(page)
        record("search: different-wording query finds document", found, f"query={QUERY}")
        record("search: citation includes document, page and chunk", "drawdown-guard-policy" in text and "p.1" in text and "chunk#" in text,
               "citation present" if found else "not found")
        record("search: hybrid meta shows semantic + keyword used", "semantic: true" in text and "keyword: true" in text,
               text[:0] or "meta shown")
        # ── Open source document + provenance preview ──
        opened = False
        buttons = page.locator('button:has-text("Open source")')
        total_buttons = buttons.count()
        for i in range(min(total_buttons, 8)):
            try:
                buttons.nth(i).click()
                for _ in range(15):
                    page.wait_for_timeout(300)
                    if "Source preview" in body(page):
                        break
                t = body(page)
                if "Source preview" in t and "drawdown-guard-policy" in t:
                    opened = True
                    break
            except Exception:
                continue
        preview_text = body(page)
        shot(page, "04_source_preview")
        record("source: preview opens returned document", opened and "Source preview" in preview_text, f"buttons={total_buttons}")
        record("source: preview shows page/chunk provenance + hash", "chunk#0" in preview_text and "page 1" in preview_text and "hash" in preview_text,
               "chunk#0/page 1/hash" if "chunk#0" in preview_text else preview_text[:200])
        close = page.locator('button:has-text("Close")')
        if close.count():
            close.first.click()
    step("search", search_journey)

    # ── CEO agent uses retrieved evidence ──
    def ceo_journey():
        question = "What does our drawdown guard policy say to do when daily losses exceed one percent?"
        res = page.evaluate("""async (q) => {
            const r = await fetch('/api/ceo/chat', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ question: q }) });
            return { status: r.status, body: await r.json() };
        }""", question)
        data = res["body"].get("data") or {}
        answer = str(data.get("answer") or "")
        citations = data.get("citations") or []
        ok = res["status"] == 200 and res["body"].get("ok") is True and len(answer) > 0
        record("CEO: question answered with HTTP 200", ok, f"status={res['status']} mode={data.get('mode')}")
        used_evidence = ("Relevant indexed document" in answer and "drawdown-guard-policy" in answer) or any(
            "drawdown-guard-policy" in json.dumps(c) or c.get("kind") == "knowledge_base" for c in citations
        )
        record("CEO: answer uses retrieved knowledge base evidence", used_evidence,
               f"answer={answer[:220]} citations={json.dumps(citations)[:200]}")
        # Retrieval audit log has a CEO entry
        logs = page.evaluate("""async () => {
            const r = await fetch('/api/knowledge/retrieval-activity?limit=20');
            const j = await r.json();
            return (j.data?.rows || []).map(x => ({ agentRole: x.agentRole, query: x.query, citations: x.citationsJson }));
        }""")
        ceo_log = next((x for x in logs if x["agentRole"] == "CEO" and "drawdown" in str(x["query"]).lower()), None)
        record("CEO: retrieval audit log records CEO query + citations", ceo_log is not None and ceo_log.get("citations") not in (None, "", "[]"),
               f"logs={len(logs)} ceo={bool(ceo_log)}")
        shot(page, "05_ceo_chat")
    step("ceo", ceo_journey)

    # ── Unauthorized access ──
    def unauthorized():
        # 1) Agent without collection permission cannot retrieve the RISK_PORTFOLIO document.
        deny = page.evaluate("""async () => {
            const r = await fetch('/api/knowledge/agent', { method: 'POST', headers: {'content-type':'application/json'},
                body: JSON.stringify({ agentRole: 'INDICATOR_AGENT', query: 'drawdown guard policy daily losses stop trading', topK: 5 }) });
            return { status: r.status, body: await r.json() };
        }""")
        d = (deny["body"].get("data") or {})
        doc_ids = [x.get("documentId") for x in (d.get("results") or [])]
        record("security: collection permission blocks INDICATOR_AGENT", deny["status"] == 200 and doc_id[0] not in doc_ids,
               f"status={deny['status']} results={len(doc_ids)} warnings={d.get('warnings')}")

        # 2) Upload an OWNER-scope document via API, then confirm a trading agent cannot read it.
        owner_doc = page.evaluate("""async () => {
            const r = await fetch('/api/knowledge/ingest', { method: 'POST', headers: {'content-type':'application/json'},
                body: JSON.stringify({ collection: 'STRATEGY_RESEARCH', title: 'owner-secret-e2e-note',
                    content: 'Owner secret note about private family capital allocation and private trust structure.',
                    accessScope: 'OWNER', department: 'EXEC', sourceType: 'INTERNAL' }) });
            return { status: r.status, body: await r.json() };
        }""")
        created = owner_doc["body"].get("data") or {}
        record("security: owner-only document ingested", owner_doc["status"] == 200 and created.get("status") in ("STORED", "DUPLICATE"),
               f"status={created.get('status')} id={created.get('documentId')}")
        agent_try = page.evaluate("""async () => {
            const r = await fetch('/api/knowledge/agent', { method: 'POST', headers: {'content-type':'application/json'},
                body: JSON.stringify({ agentRole: 'TRADING_AGENT', query: 'private family capital allocation private trust structure', topK: 10 }) });
            return { status: r.status, body: await r.json() };
        }""")
        ad = agent_try["body"].get("data") or {}
        leaked = any("owner-secret-e2e-note" in (x.get("title") or "") for x in (ad.get("results") or []))
        record("security: trading agent cannot read OWNER-scope document", agent_try["status"] == 200 and not leaked,
               f"results={len(ad.get('results') or [])} warnings={ad.get('warnings')}")
        owner_try = page.evaluate("""async () => {
            const r = await fetch('/api/knowledge/search', { method: 'POST', headers: {'content-type':'application/json'},
                body: JSON.stringify({ q: 'private family capital allocation private trust structure', topK: 10, mode: 'keyword' }) });
            return { status: r.status, body: await r.json() };
        }""")
        owner_results = ((owner_try["body"].get("data") or {}).get("results") or [])
        record("security: owner view can retrieve OWNER-scope document", owner_try["status"] == 200 and any("owner-secret-e2e-note" in (x.get("title") or "") for x in owner_results),
               f"results={len(owner_results)}")

        # 3) Unauthenticated API call is rejected (no session cookie).
        anon_ctx = browser.new_context()
        anon_page = anon_ctx.new_page()
        resp = anon_page.request.get(BASE + "/api/knowledge/health")
        record("security: unauthenticated knowledge API rejected", resp.status in (401, 403), f"status={resp.status}")
        anon_ctx.close()
    step("unauthorized", unauthorized)

    # ── Persist state for the restart test ──
    try:
        (OUT / "rag_state.json").write_text(json.dumps({
            "docId": doc_id[0], "filename": FILENAME, "query": QUERY, "generatedAt": datetime.now().isoformat(timespec="seconds"),
        }, indent=2), encoding="utf-8")
    except Exception:
        pass

    browser.close()

summary = {
    "generated_at": datetime.now().isoformat(timespec="seconds"),
    "base_url": BASE,
    "pass": sum(1 for r in results if r["ok"]),
    "fail": sum(1 for r in results if not r["ok"]),
    "results": results,
    "console_errors": console_errors,
    "page_errors": page_errors,
}
(OUT / "results.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
print(f"\nSUMMARY pass={summary['pass']} fail={summary['fail']} console_errors={len(console_errors)} page_errors={len(page_errors)}")
for e in console_errors[:8]:
    print("  CONSOLE", e["text"][:150])
for e in page_errors[:8]:
    print("  PAGEERR", e["error"][:150])
sys.exit(0 if summary["fail"] == 0 else 1)
