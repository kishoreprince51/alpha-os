"""Browser-based UI verification for Project Alpha OS (QA audit).
Loads the real dev server, captures console/page errors, hydration errors,
network failures, and screenshots of the key screens.
"""
import asyncio
import json
import sys
from pathlib import Path

from playwright.async_api import async_playwright

OUT = Path("/home/z/my-project/download/alpha-os-qa-audit/screens")
OUT.mkdir(parents=True, exist_ok=True)
BASE = "http://localhost:3000"

results = {"console_errors": [], "page_errors": [], "failed_requests": [], "hydration": [], "pages": []}


async def main() -> int:
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})

        page.on("console", lambda m: results["hydration"].append(m.text) if "hydration" in m.text.lower() else None)
        page.on("console", lambda m: results["console_errors"].append(m.text[:300]) if m.type == "error" else None)
        page.on("pageerror", lambda e: results["page_errors"].append(str(e)[:300]))
        page.on("requestfailed", lambda r: results["failed_requests"].append(f"{r.url[:120]} {r.failure}"))

        # 1. root office page
        resp = await page.goto(BASE, wait_until="networkidle", timeout=90_000)
        await page.wait_for_timeout(4000)
        title = await page.title()
        body_text_len = len((await page.inner_text("body")) or "")
        results["pages"].append({"url": "/", "status": resp.status if resp else None, "title": title, "bodyChars": body_text_len})
        await page.screenshot(path=str(OUT / "01-office-root.png"), full_page=False)

        # 2. click through visible nav/tab buttons (max 8) and screenshot interesting ones
        clicked = []
        buttons = await page.locator("button, [role=tab], a").all()
        candidates = []
        for b in buttons:
            try:
                txt = (await b.inner_text() or "").strip()
                if txt and len(txt) < 28 and await b.is_visible():
                    candidates.append((txt, b))
            except Exception:
                continue
        seen = set()
        for txt, b in candidates[:40]:
            key = txt.lower()
            if key in seen:
                continue
            seen.add(key)
            try:
                await b.click(timeout=4000)
                await page.wait_for_timeout(2200)
                clicked.append(txt)
                if len(clicked) in (1, 3, 5, 7):
                    await page.screenshot(path=str(OUT / f"02-view-{len(clicked)}-{txt.replace(' ', '_').replace('/', '-')[:24].lower()}.png"), full_page=False)
            except Exception:
                continue
            if len(clicked) >= 8:
                break
        results["clicked"] = clicked

        # 3. horizontal overflow check
        overflow = await page.evaluate(
            "() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2"
        )
        results["horizontal_overflow"] = overflow

        await browser.close()

    print(json.dumps(results, indent=1)[:4000])
    errs = len(results["console_errors"]) + len(results["page_errors"])
    return 0 if errs == 0 and not results["horizontal_overflow"] else 1


sys.exit(asyncio.run(main()))
