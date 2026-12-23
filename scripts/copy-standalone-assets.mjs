/**
 * Copy the static and public assets into the Next.js standalone output.
 *
 * Replaces `cp -R .next/static .next/standalone/.next/ && cp -R public …`
 * from the npm build script, which only works in POSIX shells and broke
 * `bun run build` on Windows (AOS-04). Uses node:fs only.
 *
 * Fails with a non-zero exit code when an expected source asset folder or the
 * standalone output is missing, so a broken production build is never treated
 * as successful.
 */
import { cpSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const STANDALONE = path.join(ROOT, ".next", "standalone");
const STATIC = path.join(ROOT, ".next", "static");
const PUBLIC = path.join(ROOT, "public");

function fail(message) {
  console.error(`[copy-assets] ${message}`);
  process.exit(1);
}

if (!existsSync(path.join(STANDALONE, "server.js"))) {
  fail("standalone output missing — did `next build` write .next/standalone? (check output: 'standalone' in next.config.ts)");
}
if (!existsSync(STATIC)) fail(".next/static missing — nothing to copy");

mkdirSync(path.join(STANDALONE, ".next"), { recursive: true });
cpSync(STATIC, path.join(STANDALONE, ".next", "static"), { recursive: true });
console.log("[copy-assets] copied .next/static -> .next/standalone/.next/static");

if (existsSync(PUBLIC)) {
  cpSync(PUBLIC, path.join(STANDALONE, "public"), { recursive: true });
  console.log("[copy-assets] copied public -> .next/standalone/public");
} else {
  console.log("[copy-assets] no public/ directory — skipped");
}
