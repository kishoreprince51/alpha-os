/**
 * One-off codemod: insert a route-level owner authorization check at the top of
 * every exported handler in the protected API surface.
 *
 *   export async function PUT(req: Request) {
 *     const __authDenied = await ownerGuard();
 *     if (__authDenied) return __authDenied;
 *     try { ... }
 *
 * Idempotent: files that already import ownerGuard are skipped. The proxy is
 * the blanket gate; these checks add DB-backed revocation/expiry enforcement
 * (and keep working when AUTH_SESSION_SECRET is not configured).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const FILES = [
  "src/app/api/risk/route.ts",
  "src/app/api/risk/config/route.ts",
  "src/app/api/risk/kill/route.ts",
  "src/app/api/risk/evaluate/route.ts",
  "src/app/api/paper/accounts/route.ts",
  "src/app/api/paper/portfolio/route.ts",
  "src/app/api/paper/orders/route.ts",
  "src/app/api/paper/orders/process/route.ts",
  "src/app/api/paper/positions/route.ts",
  "src/app/api/paper/journal/route.ts",
  "src/app/api/paper/forensics/route.ts",
  "src/app/api/paper/risk-monitor/route.ts",
  "src/app/api/settings/route.ts",
  "src/app/api/providers/route.ts",
  "src/app/api/telegram/route.ts",
  "src/app/api/ceo/chat/route.ts",
  "src/app/api/ceo/messages/route.ts",
  "src/app/api/committee/route.ts",
  "src/app/api/committee/run/route.ts",
  "src/app/api/committee/[id]/route.ts",
  "src/app/api/recommendations/route.ts",
  "src/app/api/recommendations/[id]/approve/route.ts",
  "src/app/api/recommendations/[id]/reject/route.ts",
  "src/app/api/approvals/route.ts",
  "src/app/api/scheduler/route.ts",
  "src/app/api/workflows/route.ts",
  "src/app/api/workflows/[id]/route.ts",
  "src/app/api/workflows/[id]/retry/route.ts",
  "src/app/api/workflows/reconcile/route.ts",
  "src/app/api/workflows/test-sleep/route.ts",
  "src/app/api/ledger/route.ts",
  "src/app/api/budget/route.ts",
  "src/app/api/audit/route.ts",
  "src/app/api/skills/route.ts",
  "src/app/api/office/state/route.ts",
  "src/app/api/office/assignments/route.ts",
  "src/app/api/office/finance/route.ts",
  "src/app/api/office/knowledge/route.ts",
  "src/app/api/office/reports/route.ts",
  "src/app/api/office/agent/[id]/route.ts",
  "src/app/api/office/stream/route.ts",
  "src/app/api/market-data/connections/route.ts",
  "src/app/api/market-data/sources/route.ts",
  "src/app/api/market-data/discovery/route.ts",
  "src/app/api/backtest/route.ts",
  "src/app/api/strategies/route.ts",
  "src/app/api/scan/route.ts",
  "src/app/api/models/route.ts",
  "src/app/api/departments/route.ts",
  "src/app/api/fno/route.ts",
  "src/app/api/kronos/route.ts",
  "src/app/api/regime/route.ts",
  "src/app/api/leaderboard/route.ts",
  "src/app/api/noticeboard/route.ts",
  "src/app/api/instruments/route.ts",
  "src/app/api/instruments/[symbol]/route.ts",
];

const HANDLER_RE = /export async function (GET|POST|PUT|PATCH|DELETE)\s*\([^)]*\)\s*\{/g;
const GUARD = `\n  const __authDenied = await ownerGuard();\n  if (__authDenied) return __authDenied;`;

let filesChanged = 0;
let handlersGuarded = 0;
const skipped = [];

for (const rel of FILES) {
  const file = path.join(ROOT, rel);
  if (!existsSync(file)) { skipped.push(`MISSING ${rel}`); continue; }
  const src = readFileSync(file, "utf8");
  if (src.includes("ownerGuard")) { skipped.push(`ALREADY ${rel}`); continue; }

  let count = 0;
  const out = src.replace(HANDLER_RE, (m) => { count++; return m + GUARD; });
  if (!count) { skipped.push(`NO_HANDLER ${rel}`); continue; }

  writeFileSync(file, `import { ownerGuard } from "@/lib/auth";\n${out}`);
  filesChanged++;
  handlersGuarded += count;
}

console.log(`[codemod] files changed: ${filesChanged}, handlers guarded: ${handlersGuarded}`);
if (skipped.length) console.log("[codemod] skipped:\n  " + skipped.join("\n  "));
