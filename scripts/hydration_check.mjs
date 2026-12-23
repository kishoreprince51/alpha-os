/**
 * Hydration + UI verification (sandbox test utility).
 *
 * Runs a CLEAN headless Chromium (no extensions can exist there) against a
 * live dev server: loads the office page directly (no login — the password
 * system was removed) and collects every console message / page error.
 * Fails if ANY hydration-related message appears.
 *
 * Prereq: playwright installed OUTSIDE the project (to keep package.json
 * clean):  /tmp/hydration-check/node_modules/playwright
 * Usage:   bun scripts/hydration_check.mjs
 */
import { chromium } from "/tmp/hydration-check/node_modules/playwright/index.mjs";

const BASE = "http://localhost:3000";

const results = [];
function report(name, pass, detail) {
  results.push({ name, pass });
  console.log(`  [${pass ? "PASS" : "FAIL"}] ${name}${detail ? " — " + detail : ""}`);
}

async function main() {
  const exe = "/home/z/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell";
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  const consoleMsgs = [];
  const pageErrors = [];
  page.on("console", (m) => consoleMsgs.push(`[${m.type()}] ${m.text()}`));
  page.on("pageerror", (e) => pageErrors.push(e.message));

  // the office page opens directly — no login page exists anymore
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500); // let hydration fully settle
  report("office page renders in clean browser without login", (await page.locator("text=PROJECT ALPHA OS").count()) > 0);
  await page.screenshot({ path: "/home/z/my-project/download/office-verified.png" });
  await page.waitForTimeout(2500); // office hydration + first data fetches settle

  const hydrationIssues = [...consoleMsgs, ...pageErrors].filter((t) => /hydrat/i.test(t));
  report("no hydration warnings/errors", hydrationIssues.length === 0,
    hydrationIssues.length ? hydrationIssues[0].slice(0, 200) : "0 hydration messages in console");

  const errors = [...consoleMsgs.filter((t) => t.startsWith("[error]")), ...pageErrors];
  report("no page errors during office load", errors.length === 0,
    errors.length ? errors[0].slice(0, 200) : "0 errors");

  await browser.close();

  console.log(`\nHYDRATION/UI SUMMARY: ${results.filter((r) => r.pass).length}/${results.length} passed`);
  process.exit(results.every((r) => r.pass) ? 0 : 1);
}

main().catch((e) => { console.error("FATAL:", e); process.exit(1); });
