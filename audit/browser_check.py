import asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright

BASE = "http://127.0.0.1:3000"
OUT = Path("audit_logs/browser.json")
results = {"console_errors": [], "page_errors": [], "failed_requests": [], "pages": []}

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda m: results["console_errors"].append(m.text[:200]) if m.type == "error" else None)
        page.on("pageerror", lambda e: results["page_errors"].append(str(e)[:200]))
        page.on("requestfailed", lambda r: results["failed_requests"].append(f"{r.url[:120]} {r.failure}"))
        for path in ["/", "/login", "/api/health"]:
            try:
                resp = await page.goto(BASE + path, wait_until="domcontentloaded", timeout=60000)
                await page.wait_for_timeout(1500)
                body_len = len((await page.inner_text("body")) or "")
                results["pages"].append({"path": path, "status": resp.status if resp else None, "title": await page.title(), "bodyChars": body_len})
            except Exception as e:
                results["pages"].append({"path": path, "error": str(e)[:200]})
        await browser.close()
    OUT.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=1)[:3000])

asyncio.run(main())
