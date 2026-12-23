import os, time, json, shutil
from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
PASSWORD = "TestPass123!strong"
OUT = "e2e_screenshots"
os.makedirs(OUT, exist_ok=True)

console_errors = []
console_warnings = []
network_failures = []

with sync_playwright() as p:
    user_data = os.path.join(os.environ["TEMP"], "pw_profile_kc")
    if os.path.exists(user_data):
        shutil.rmtree(user_data, ignore_errors=True)
    os.makedirs(user_data, exist_ok=True)

    context = p.chromium.launch_persistent_context(
        user_data_dir=user_data,
        headless=True,
        viewport={"width": 1440, "height": 900},
    )
    page = context.new_page()

    page.on("console", lambda msg: (console_errors.append(msg.text) if msg.type == "error" else (console_warnings.append(msg.text) if msg.type == "warning" else None)))
    page.on("pageerror", lambda err: console_errors.append(f"PAGEERROR: {err}"))
    page.on("requestfailed", lambda req: network_failures.append(f"{req.method} {req.url} - {req.failure}"))

    # Login
    page.goto(BASE + "/login", wait_until="networkidle", timeout=60000)
    page.wait_for_timeout(2000)
    page.screenshot(path=os.path.join(OUT, "01_login.png"), full_page=True)
    page.fill("#password", PASSWORD)
    page.click('button[type="submit"]')
    page.wait_for_url("**/", timeout=60000)
    page.wait_for_load_state("networkidle", timeout=60000)
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT, "02_after_login.png"), full_page=True)

    # Go to KC test route
    page.goto(BASE + "/kc-test", wait_until="networkidle", timeout=60000)
    page.wait_for_timeout(3000)
    page.screenshot(path=os.path.join(OUT, "03_kc_default.png"), full_page=True)

    # KC tabs
    kc_tabs = ["Collections","Book Catalog","Documents","Search","Ingestion Jobs","Retrieval Activity","Communication Intel","Trading RAG","Upload Knowledge","Storage","Permissions"]
    idx = 4
    for t in kc_tabs:
        try:
            page.click(f'button:has-text("{t}")', timeout=10000)
            page.wait_for_load_state("networkidle", timeout=15000)
            time.sleep(1.5)
            safe = t.replace(" ", "_").lower()
            page.screenshot(path=os.path.join(OUT, f"{idx:02d}_kc_{safe}.png"), full_page=True)
            print("OK tab:", t)
        except Exception as e:
            print("FAIL tab:", t, repr(e))
        idx += 1

    # Ingest Sample
    try:
        page.click('button:has-text("Collections")', timeout=10000)
        time.sleep(1)
        page.click('button:has-text("Ingest Sample")', timeout=10000)
        time.sleep(4)
        page.screenshot(path=os.path.join(OUT, f"{idx:02d}_ingest_sample.png"), full_page=True)
        print("OK ingest sample")
        idx += 1
    except Exception as e:
        print("FAIL ingest sample:", repr(e))

    # Search
    try:
        page.click('button:has-text("Search")', timeout=10000)
        time.sleep(1)
        page.fill('input[placeholder="Search knowledge…"]', "risk management")
        page.click('button:has-text("Search")', timeout=10000)
        time.sleep(4)
        page.screenshot(path=os.path.join(OUT, f"{idx:02d}_search.png"), full_page=True)
        print("OK search")
        idx += 1
    except Exception as e:
        print("FAIL search:", repr(e))

    # Upload
    try:
        page.click('button:has-text("Upload Knowledge")', timeout=10000)
        time.sleep(1)
        testfile = os.path.join(OUT, "test_upload.txt")
        with open(testfile, "w") as f:
            f.write("Knowledge Center upload test content. Risk management notes.")
        page.set_input_files('input[type="file"]', testfile)
        time.sleep(6)
        page.screenshot(path=os.path.join(OUT, f"{idx:02d}_upload.png"), full_page=True)
        print("OK upload")
        idx += 1
    except Exception as e:
        print("FAIL upload:", repr(e))

    # Refresh
    try:
        page.click('button:has-text("Refresh")', timeout=10000)
        time.sleep(2)
        print("OK refresh")
    except Exception as e:
        print("FAIL refresh:", repr(e))

    page.screenshot(path=os.path.join(OUT, "99_final.png"), full_page=True)

    with open(os.path.join(OUT, "console_errors.json"), "w") as f:
        json.dump({"errors": console_errors, "warnings": console_warnings, "network_failures": network_failures}, f, indent=2)

    print("ERRORS:", len(console_errors))
    print("WARNINGS:", len(console_warnings))
    print("NETWORK FAILURES:", len(network_failures))
    for e in console_errors[:40]:
        print("  ERR:", e)
    for n in network_failures[:40]:
        print("  NET:", n)

    context.close()
print("DONE")
