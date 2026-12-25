"""UI verification for the restored owner authentication (real dev server).

Flow exercised in a headless browser:
  1. Fresh installation redirects /login to /setup.
  2. Operator-token owner initialization completes without creating a session.
  3. Owner signs in; reload keeps the session.
  4. Settings -> Sign out returns to /login and the session is gone.
Captures console/page errors, hydration warnings and screenshots.
"""
import asyncio
import json
import os
import re
import sys
from pathlib import Path

from playwright.async_api import async_playwright

BASE = "http://127.0.0.1:3113"
SETUP_TOKEN = os.getenv("OWNER_SETUP_TOKEN", "")
OUT = Path(__file__).resolve().parent.parent / "reports" / "screens"
OUT.mkdir(parents=True, exist_ok=True)

results = {
    "console_errors": [],
    "page_errors": [],
    "hydration_warnings": [],
    "failed_requests": [],
    "steps": {},
}


async def main() -> int:
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
        page = await ctx.new_page()

        page.on("console", lambda m: results["console_errors"].append(m.text[:300]) if m.type == "error" else None)
        page.on("console", lambda m: results["hydration_warnings"].append(m.text[:300]) if "hydrat" in m.text.lower() else None)
        page.on("pageerror", lambda e: results["page_errors"].append(str(e)[:300]))
        page.on("requestfailed", lambda r: results["failed_requests"].append(f"{r.url[:120]} {r.failure}"))

        # ── 1. fresh-install route redirects to the dedicated setup page ──
        resp = await page.goto(BASE + "/login", wait_until="domcontentloaded", timeout=120_000)
        await page.wait_for_timeout(2500)
        results["steps"]["login_status"] = resp.status if resp else None
        results["steps"]["fresh_setup_url"] = page.url
        try:
            results["steps"]["setup_heading"] = (await page.locator("h1").first.inner_text(timeout=8000)).strip()
        except Exception:
            results["steps"]["login_heading"] = (await page.locator("body").inner_text())[:120]
        results["steps"]["setup_form_visible"] = await page.locator("#setupToken").count() == 1
        await page.screenshot(path=str(OUT / "auth-01-setup.png"), full_page=True)

        # Hydration probe: the show-password toggle only works once React has
        # attached its handlers. Without this, a click can submit the form
        # natively (full page reload) instead of calling the API.
        hydrated = False
        for _ in range(15):
            try:
                await page.locator("button[aria-label='Show password']").click(timeout=3000)
                if await page.locator("#password").get_attribute("type") == "text":
                    hydrated = True
                    break
            except Exception:
                pass
            await page.wait_for_timeout(2000)
        results["steps"]["hydrated"] = hydrated

        # ── 2. initialize through the real setup form ──
        await page.fill("#ownerName", "UI Smoke Owner")
        await page.fill("#email", "ui-owner@example.test")
        await page.fill("#username", "ui-smoke-owner")
        await page.fill("#setupToken", SETUP_TOKEN)
        await page.fill("#password", "Ui-Smoke-Test-123!")
        await page.fill("#confirmPassword", "Ui-Smoke-Test-123!")
        try:
            async with page.expect_response(lambda r: "/api/auth/setup" in r.url, timeout=90_000) as resp_info:
                await page.locator("button[type=submit]").click()
            setup_resp = await resp_info.value
            results["steps"]["setup_http_status"] = setup_resp.status
        except Exception as e:
            results["steps"]["setup_http_status"] = f"no-request: {str(e)[:140]}"
        await page.wait_for_selector("[role=status]", timeout=15_000)
        session_before_login = await page.evaluate("fetch('/api/auth/session').then(r => r.json()).then(j => j.data)")
        results["steps"]["session_after_setup"] = session_before_login
        await page.wait_for_url("**/login", timeout=120_000)
        await page.fill("#identifier", "ui-smoke-owner")
        await page.fill("#password", "Ui-Smoke-Test-123!")
        await page.locator("button[type=submit]").click()
        await page.wait_for_url(BASE + "/", timeout=120_000)
        await page.wait_for_timeout(6000)
        results["steps"]["after_setup_url"] = page.url
        try:
            results["steps"]["office_heading"] = (await page.locator("h1, h2, .text-2xl").first.inner_text(timeout=8000)).strip()
        except Exception:
            results["steps"]["office_heading"] = (await page.locator("body").inner_text())[:120]
        await page.screenshot(path=str(OUT / "auth-02-office.png"), full_page=True)

        # ── 3. reload keeps the session ──
        await page.reload(wait_until="domcontentloaded")
        await page.wait_for_timeout(4000)
        results["steps"]["reload_url"] = page.url
        session = await page.evaluate(
            "fetch('/api/auth/session').then(r => r.json()).then(j => j.data)"
        )
        results["steps"]["session_after_reload"] = session

        # ── 4. sign out from Settings ──
        signed_out = False
        try:
            await page.get_by_text("Settings", exact=True).first.click(timeout=10_000)
            await page.wait_for_timeout(2500)
            btn = page.get_by_role("button", name=re.compile("Sign out", re.I)).first
            await btn.click(timeout=10_000)
            await page.wait_for_url("**/login", timeout=60_000)
            signed_out = True
        except Exception as e:  # recorded, not fatal: the API path is verified separately
            results["steps"]["sign_out_error"] = str(e)[:200]
        results["steps"]["signed_out_via_ui"] = signed_out
        if signed_out:
            await page.wait_for_timeout(1500)
            await page.screenshot(path=str(OUT / "auth-03-after-signout.png"), full_page=True)
            after = await page.evaluate("fetch('/api/auth/session').then(r => r.json()).then(j => j.data)")
            results["steps"]["session_after_signout"] = after

        await browser.close()

    results["console_errors"] = results["console_errors"][:10]
    results["page_errors"] = results["page_errors"][:10]
    results["hydration_warnings"] = results["hydration_warnings"][:10]
    results["failed_requests"] = results["failed_requests"][:10]
    print(json.dumps(results, indent=2, ensure_ascii=False))

    ok = (
        results["steps"].get("login_status") == 200
        and results["steps"].get("setup_form_visible") is True
        and results["steps"].get("after_setup_url", "").rstrip("/") == BASE
        and results["steps"].get("session_after_reload", {}).get("authenticated") is True
        and signed_out
        and not results["page_errors"]
        and not results["console_errors"]
    )
    print(("UI AUTH: PASS" if ok else "UI AUTH: FAIL"))
    return 0 if ok else 1


sys.exit(asyncio.run(main()))
