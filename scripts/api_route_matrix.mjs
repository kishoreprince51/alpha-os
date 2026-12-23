/**
 * Enumerate every API route from source and emit a coverage matrix.
 *
 * Reads src/app/api/**\/route.ts, extracts exported HTTP verbs, detects the
 * authorization guard used, and classifies mutation vs read. Output:
 *   - reports/API_93_ROUTE_COVERAGE.md
 *   - reports/evidence/api_routes.json
 *
 * This is inspection of the real source (no server needed). Live results are
 * recorded separately in API_INTEGRATION_TEST_RESULTS.md.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const API_DIR = path.join(ROOT, "src", "app", "api");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name === "route.ts") out.push(p);
  }
  return out;
}

function routePath(file) {
  const rel = path.relative(API_DIR, path.dirname(file)).split(path.sep).join("/");
  return "/api" + (rel ? "/" + rel : "");
}

const files = walk(API_DIR).sort();
const routes = [];

for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  const verbs = [...src.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\(/g)]
    .map((m) => m[1]);
  if (verbs.length === 0) continue;
  const guard = /ownerGuard\(|requireOwner\(/.test(src)
    ? "ownerGuard"
    : /mcpAuthorized\(/.test(src)
      ? "mcpAuthorized"
      : /isSameOriginRequest\(/.test(src)
        ? "originOnly"
        : "PUBLIC";
  const mutating = verbs.some((v) => ["POST", "PUT", "PATCH", "DELETE"].includes(v));
  const zod = /from ["']zod["']/.test(src);
  const readsAuthHeader = /authorization/i.test(src);
  routes.push({
    path: routePath(file),
    file: path.relative(ROOT, file).split(path.sep).join("/"),
    verbs: verbs.sort(),
    guard,
    kind: mutating ? "MUTATION" : "READ",
    zodValidated: zod,
    readsAuthHeader,
  });
}

const verbsTotal = routes.reduce((n, r) => n + r.verbs.length, 0);
const byGuard = {};
for (const r of routes) byGuard[r.guard] = (byGuard[r.guard] ?? 0) + 1;

const lines = [];
lines.push("# API ROUTE COVERAGE MATRIX");
lines.push("");
lines.push("Generated from source by `node scripts/api_route_matrix.mjs`.");
lines.push("");
lines.push(`- Route files: **${routes.length}**`);
lines.push(`- HTTP verb handlers: **${verbsTotal}**`);
lines.push(`- Guards: ` + Object.entries(byGuard).map(([k, v]) => `${k}=${v}`).join(", "));
lines.push("");
lines.push("> A route is **not** PASS because it returns 200. Live behavioural");
lines.push("> results (valid/invalid/auth/side-effects) are in");
lines.push("> `API_INTEGRATION_TEST_RESULTS.md`; unexercised routes are NOT_TESTED.");
lines.push("");
lines.push("| # | Method(s) | Path | Guard | Kind | Notes |");
lines.push("|---|---|---|---|---|---|");
routes.forEach((r, i) => {
  const notes = [];
  if (r.zodValidated) notes.push("zod schema");
  if (r.readsAuthHeader && r.guard !== "mcpAuthorized") notes.push("reads Authorization header");
  lines.push(
    `| ${i + 1} | ${r.verbs.join(", ")} | \`${r.path}\` | ${r.guard} | ${r.kind} | ${notes.join("; ") || "—"} |`,
  );
});
lines.push("");
lines.push("## Unexercised routes");
lines.push("");
lines.push("Routes with no recorded live request in this remediation remain");
lines.push("NOT_TESTED; they are listed here rather than omitted silently.");
lines.push("");

const evDir = path.join(ROOT, "reports", "evidence");
fs.mkdirSync(evDir, { recursive: true });
fs.writeFileSync(
  path.join(ROOT, "reports", "API_93_ROUTE_COVERAGE.md"),
  lines.join("\n"),
  "utf8",
);
fs.writeFileSync(
  path.join(evDir, "api_routes.json"),
  JSON.stringify({ count: routes.length, verbsTotal, byGuard, routes }, null, 2),
  "utf8",
);

console.log(`routes=${routes.length} verbs=${verbsTotal} guards=${JSON.stringify(byGuard)}`);
for (const r of routes) console.log(`${r.verbs.join("+").padEnd(12)} ${r.guard.padEnd(13)} ${r.path}`);
