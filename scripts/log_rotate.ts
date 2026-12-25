/**
 * LOG ROTATION UTILITY — bounded log storage with rotation policy.
 *
 * Rotates files in a directory (default: logs/) when they exceed a size
 * threshold, keeping a configurable number of archived copies. Archived
 * files are named <name>.<n>.log (or with timestamp). Old archives beyond
 * the retention count are deleted.
 *
 * Usage:
 *   bun run scripts/log_rotate.ts [--dir <path>] [--max-bytes <n>] [--keep <n>] [--dry-run]
 *
 * Defaults: --dir logs --max-bytes 10485760 (10MB) --keep 5
 */
import { existsSync, statSync, readdirSync, renameSync, unlinkSync, mkdirSync } from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
function arg(name: string, def: string): string {
  const i = argv.indexOf(name);
  if (i >= 0 && i + 1 < argv.length) return argv[i + 1];
  return def;
}
const DRY = argv.includes("--dry-run");
const dir = arg("--dir", "logs");
const maxBytes = parseInt(arg("--max-bytes", "10485760"), 10);
const keep = parseInt(arg("--keep", "5"), 10);

const targetDir = path.resolve(dir);
if (!existsSync(targetDir)) {
  console.log(`[log-rotate] directory does not exist: ${targetDir} — nothing to do`);
  process.exit(0);
}

let rotated = 0;
let deleted = 0;
for (const entry of readdirSync(targetDir)) {
  const full = path.join(targetDir, entry);
  let st;
  try { st = statSync(full); } catch { continue; }
  if (!st.isFile()) continue;
  if (st.size < maxBytes) continue;

  // Rotate: entry -> entry.1, shift existing archives
  const base = entry;
  // shift existing numbered archives
  for (let i = keep; i >= 1; i--) {
    const src = path.join(targetDir, `${base}.${i}`);
    const dst = path.join(targetDir, `${base}.${i + 1}`);
    if (existsSync(src)) {
      if (i + 1 > keep) {
        if (!DRY) unlinkSync(src);
        deleted++;
        console.log(`[log-rotate] delete ${base}.${i} (beyond retention)`);
      } else {
        if (!DRY) renameSync(src, dst);
        console.log(`[log-rotate] ${DRY ? "would " : ""}shift ${base}.${i} -> ${base}.${i + 1}`);
      }
    }
  }
  // move current file to .1
  const first = path.join(targetDir, `${base}.1`);
  if (!DRY) renameSync(full, first);
  console.log(`[log-rotate] ${DRY ? "would " : ""}rotate ${entry} (${(st.size / 1024).toFixed(0)} KB) -> ${base}.1`);
  rotated++;
}

console.log(`[log-rotate] done: ${rotated} file(s) rotated, ${deleted} archive(s) deleted${DRY ? " (dry run)" : ""}`);