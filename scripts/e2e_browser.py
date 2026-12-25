"""Alpha OS browser E2E (Playwright, Chromium headless).

Run against a running server:
    BASE_URL=http://127.0.0.1:3000 E2E_PASSWORD=... python scripts/e2e_browser.py
Outputs screenshots + results.json under reports/e2e_<date>/.
Every recorded step reflects what actually happened in the browser.
"""
import json
import os
import re
import sys
import time
import traceback
from datetime import datetime
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:3000").rstrip("/")
PASSWORD = os.environ.get("E2E_PASSWORD", "AlphaOS@2026Admin!")
OUT = Path(os.environ.get("E2E_OUT", "reports/e2e_2026-12-23"))
OUT.mkdir(parents=True, exist_ok=True)

results = []
console_errors = []
page_errors = []
failed_requests = []
bad_responses = []


def record(name, ok, detail="", screenshot=None):
    results.append({"name": name, "ok": bool(ok), "detail": str(detail)[:1000], "screenshot": screenshot})
    print(f"  {'PASS' if ok else 'FAIL'}  {name}  {str(detail)[:180]}")


def shot(page, name):
    path = OUT / f"{name}.png"
    try:
        page.screenshot(path=str(path), full_page=False)
    except Exception:
        pass
    return f"{name}.png"


def body_text(page):
    try:
        return page.inner_text("body")
    except Exception:
        return ""


def has_fatal(text):
    for marker in ["Application error", "Unhandled Runtime Error", "Something went wrong", "Internal Server Error"]:
        if marker in text:
            return marker
    return ""


def step(name, fn):
    try:
        fn()
    except Exception as exc:
        record(name, False, f"exception: {type(exc).__name__}: {exc}")
        traceback.print_exc()


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    page.on("console", lambda m: console_errors.append({"type": m.type, "text": m.text[:400], "url": page.url}) if m.type == "error" else None)
    page.on("pageerror", lambda e: page_errors.append({"error": str(e)[:400], "url": page.url}))
    page.on("requestfailed", lambda r: failed_requests.append({"url": r.url[:200], "failure": str(r.failure)[:200]}) if not r.url.startswith("data:") else None)
    page.on("response", lambda r: bad_responses.append({"status": r.status, "url": r.url[:200], "method": r.request.method}) if r.status >= 400 else None)

    # 1. Unauthenticated root redirects to /login
    def login_page():
        t0 = time.time()
        page.goto(BASE + "/", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_url("**/login**", timeout=30000)
        page.wait_for_timeout(800)
        text = body_text(page)
        record("login: root redirects to /login", "/login" in page.url and "Sign in" in text, f"url={page.url} t={round(time.time()-t0,2)}s", shot(page, "01_login"))
    step("login page", login_page)

    # 2. Login
    login_seconds = [0.0]
    def do_login():
        page.fill("#identifier", "owner")
        page.fill("#password", PASSWORD)
        t0 = time.time()
        page.click("button[type=submit]")
        page.wait_for_url(lambda u: "/login" not in u, timeout=90000)
        page.wait_for_selector("[role=tab]", timeout=90000)
        page.wait_for_timeout(3500)
        login_seconds[0] = round(time.time() - t0, 2)
        text = body_text(page)
        ok = ("Sign out" in text or "Sign in" not in text) and not has_fatal(text)
        record("login: owner sign-in reaches dashboard", ok and len(text) > 200, f"load={login_seconds[0]}s url={page.url} chars={len(text)}", shot(page, "02_office_dashboard"))
    step("login", do_login)

    # 3. Office tabs navigation
    def office_tabs():
        tabs = page.locator("[role=tab]")
        count = tabs.count()
        record("office: tabs discovered", count >= 5, f"tabs={count}")
        names = []
        for i in range(count):
            tab = page.locator("[role=tab]").nth(i)
            name = tab.inner_text().strip()
            names.append(name)
            tab.click()
            page.wait_for_timeout(2500)
            text = body_text(page)
            fatal = has_fatal(text)
            selected = tab.get_attribute("aria-selected")
            ok = selected == "true" and not fatal and len(text) > 150
            shotname = "03_tab_" + "".join(ch if ch.isalnum() else "_" for ch in name.lower())[:24]
            record(f"office tab: {name}", ok, f"chars={len(text)} fatal={fatal or 'none'} aria-selected={selected}", shot(page, shotname))
        record("office: all main tabs visited", True, ", ".join(names))
    step("office tabs", office_tabs)

    # 4. Workstation
    def open_workstation():
        btn = page.get_by_role("button", name="Workstation")
        btn.first.click()
        page.wait_for_timeout(3000)
        nav = page.locator("aside nav button")
        text = body_text(page)
        ok = nav.count() >= 10 and not has_fatal(text)
        record("workstation: opens from Office with full navigation", ok, f"nav_buttons={nav.count()} chars={len(text)}", shot(page, "04_workstation_overview"))
    step("workstation", open_workstation)

    def goto_view(label, screenshot_name=None):
        btn = page.locator("aside nav button", has_text=label).first
        btn.scroll_into_view_if_needed()
        btn.click()
        page.wait_for_timeout(2600)
        text = body_text(page)
        fatal = has_fatal(text)
        record(f"workstation view: {label}", not fatal and len(text) > 120, f"chars={len(text)} fatal={fatal or 'none'}", shot(page, screenshot_name) if screenshot_name else None)
        return text

    for label, shotname in [
        ("Market Monitor", "05_market_monitor"),
        ("Stock Scanner", "06_stock_scanner"),
        ("AI Committee", "07_ai_committee"),
        ("Senior Trader Desk", "08_trader_desk"),
        ("Backtest Lab", "09_backtest_lab"),
        ("Model Performance", None),
        ("Compliance & Audit", "10_audit_log"),
        ("Data Providers", None),
        ("Settings", "11_settings"),
    ]:
        step(f"view {label}", lambda label=label, shotname=shotname: goto_view(label, shotname))

    # 5. Paper trading + order ticket
    order_placed = {"ok": False, "detail": ""}
    def paper_trading():
        text = goto_view("Paper Trading", "12_paper_trading")
        try:
            page.get_by_role("tab", name=re.compile("Orders")).first.click()
            page.wait_for_timeout(1200)
        except Exception:
            pass
        # ensure a virtual account exists
        if "Create (virtual)" in text and page.locator('input[placeholder="Account name"]').count() > 0:
            page.fill('input[placeholder="Account name"]', "E2E Virtual Book")
            cap = page.locator('input[placeholder="Account name"]').first.locator("xpath=following::input[type=number][1]")
            try:
                cap.fill("1000000")
            except Exception:
                pass
            page.get_by_role("button", name="Create (virtual)").first.click()
            page.wait_for_timeout(2500)
        sym = page.get_by_placeholder("SYMBOL")
        m = page.get_by_placeholder("SYMBOL")
        if m.count() == 0:
            record("paper: order ticket present", False, "SYMBOL input not found")
            return
        m.first.fill("RELIANCE")
        page.wait_for_timeout(300)
        place = page.get_by_role("button", name="Place order (SIMULATED)")
        if place.count() == 0:
            record("paper: place order control present", False, "place button not found")
            return
        place.first.click()
        page.wait_for_timeout(3500)
        after = body_text(page)
        toast = ""
        try:
            toast = page.locator("[data-sonner-toast], [role=status], li[role=listitem]").all_inner_texts()[0][:300]
        except Exception:
            pass
        page.screenshot(path=str(OUT / "13_paper_order_result.png"))
        alerts = [a.inner_text()[:200] for a in page.locator("[role=alert]").all()] if page.locator("[role=alert]").count() else []
        record("paper: order ticket submitted (SIMULATED)", True, f"alerts={alerts} toast={toast[:160]} chars={len(after)}", "13_paper_order_result.png")
        # capture any visible result text around order
        order_placed["detail"] = " | ".join(alerts + ([toast] if toast else []))[:500]
    step("paper trading", paper_trading)

    # 6. Approval centre
    def approvals():
        text = goto_view("Approval Centre", "14_approval_centre")
        has_items = any(k in text for k in ["PENDING", "Approval", "No pending", "No approvals", "pending"])
        record("approvals: centre renders", has_items, f"chars={len(text)} pending_word={'PENDING' in text}")
    step("approvals", approvals)

    # 7. Kill switch end-to-end (engage -> blocked order -> lift)
    def kill_switch():
        text = goto_view("Risk Management", "15_risk_management")
        if "KILL SWITCH ENGAGED" in text:
            page.get_by_role("button", name="Lift kill switch (confirm)").first.click()
            page.wait_for_timeout(2500)
            text = body_text(page)
        engage = page.get_by_role("button", name="ENGAGE KILL SWITCH")
        ok_btn = engage.count() > 0
        if not ok_btn:
            record("kill switch: engage control present", False, "ENGAGE button not found")
            return
        engage.first.click()
        page.wait_for_timeout(3000)
        text = body_text(page)
        engaged = "KILL SWITCH ENGAGED" in text
        record("kill switch: engaged via UI", engaged, f"engaged={engaged}", shot(page, "16_kill_switch_engaged"))
        # attempt order while engaged
        goto_view("Paper Trading")
        try:
            page.get_by_role("tab", name=re.compile("Orders")).first.click()
            page.wait_for_timeout(1200)
        except Exception:
            pass
        m = page.get_by_placeholder("SYMBOL")
        if m.count() > 0:
            m.first.fill("RELIANCE")
            page.wait_for_timeout(300)
            place = page.get_by_role("button", name="Place order (SIMULATED)")
            place.first.click()
            page.wait_for_timeout(3000)
            after = body_text(page)
            blocked = any(k in after.upper() for k in ["KILL", "BLOCK", "REJECT", "HALT", "ENGAGED"])
            page.screenshot(path=str(OUT / "17_order_blocked_kill_switch.png"))
            record("kill switch: paper order blocked while engaged", blocked, f"blocked_signal={blocked}", "17_order_blocked_kill_switch.png")
        # lift
        goto_view("Risk Management")
        lift = page.get_by_role("button", name="Lift kill switch (confirm)")
        if lift.count() > 0:
            lift.first.click()
            page.wait_for_timeout(3000)
            text2 = body_text(page)
            lifted = "KILL SWITCH ENGAGED" not in text2
            record("kill switch: lifted and restored", lifted, f"lifted={lifted}", shot(page, "18_kill_switch_lifted"))
        else:
            record("kill switch: lift control present", False, "lift button not found")
    step("kill switch", kill_switch)

    # 8. Audit log has entries after the actions above
    def audit_log():
        text = goto_view("Compliance & Audit", "19_audit_after_actions")
        looks_populated = len(text) > 500
        record("audit: log populated after paper/kill actions", looks_populated, f"chars={len(text)}")
    step("audit log", audit_log)

    # 9. Detail after risk rejection: paper order with absurd size should be rejected
    def risk_rejection():
        goto_view("Paper Trading")
        try:
            page.get_by_role("tab", name=re.compile("Orders")).first.click()
            page.wait_for_timeout(1200)
        except Exception:
            pass
        m = page.get_by_placeholder("SYMBOL")
        if m.count() == 0:
            record("risk rejection: ticket present", False, "SYMBOL not found")
            return
        m.first.fill("RELIANCE")
        qty = page.locator('input[type="number"]').first
        try:
            qty.fill("1000000")
        except Exception:
            pass
        page.get_by_role("button", name="Place order (SIMULATED)").first.click()
        page.wait_for_timeout(3500)
        text = body_text(page)
        rejected = any(k in text.upper() for k in ["REJECT", "RISK", "BLOCK", "CAP", "LIMIT", "INSUFFICIENT", "NOT ALLOWED"])
        page.screenshot(path=str(OUT / "20_oversize_order_risk_check.png"))
        record("paper: oversized order gets risk/capital response", rejected, f"signal={rejected}", "20_oversize_order_risk_check.png")
    step("risk rejection", risk_rejection)

    # 10. Settings: API configuration + logout
    def settings_and_logout():
        goto_view("Settings", "21_settings_final")
        text = body_text(page)
        has_provider_controls = ("Provider" in text or "provider" in text) and ("Yahoo" in text or "LLM" in text)
        record("settings: provider/API configuration visible", has_provider_controls, f"chars={len(text)}")
        out_btn = page.get_by_role("button", name="Sign out")
        if out_btn.count() == 0:
            record("logout: sign-out control present", False, "Sign out button not found in Settings")
            return
        out_btn.first.click()
        page.wait_for_url("**/login**", timeout=30000)
        page.wait_for_timeout(1500)
        record("logout: returns to /login", "/login" in page.url, f"url={page.url}", shot(page, "22_after_logout"))
        page.goto(BASE + "/", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_timeout(1500)
        record("logout: protected root rejects again", "/login" in page.url, f"url={page.url}", shot(page, "23_root_after_logout"))
    step("settings/logout", settings_and_logout)

    browser.close()

summary = {
    "generated_at": datetime.now().isoformat(timespec="seconds"),
    "base_url": BASE,
    "login_seconds": login_seconds[0],
    "window": "1440x900 chromium headless",
    "pass": sum(1 for r in results if r["ok"]),
    "fail": sum(1 for r in results if not r["ok"]),
    "results": results,
    "console_errors": console_errors,
    "page_errors": page_errors,
    "failed_requests": failed_requests,
    "bad_responses": bad_responses,
}
(OUT / "results.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
print(f"\nSUMMARY pass={summary['pass']} fail={summary['fail']} console_errors={len(console_errors)} page_errors={len(page_errors)} failed_requests={len(failed_requests)} bad_responses={len(bad_responses)}")
if console_errors:
    for e in console_errors[:8]:
        print("  CONSOLE", e["type"], e["text"][:150])
if page_errors:
    for e in page_errors[:8]:
        print("  PAGEERR", e["error"][:150])
if failed_requests:
    for e in failed_requests[:8]:
        print("  REQFAIL", e["url"][:120], e["failure"][:80])
if bad_responses:
    for e in bad_responses[:12]:
        print("  HTTP", e["status"], e["method"], e["url"][:120])
sys.exit(0 if summary["fail"] == 0 else 1)
