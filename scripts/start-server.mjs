/**
 * Portable production launcher (replaces `NODE_ENV=production bun … | tee`,
 * which is Unix-only shell syntax and broke on Windows CMD/PowerShell).
 *
 * Runs the Next.js standalone server and mirrors its output to server.log
 * while streaming it to the console. Handles Ctrl+C / SIGTERM cleanly.
 */
import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY = path.join(ROOT, ".next", "standalone", "server.js");

if (!existsSync(ENTRY)) {
  console.error("[start] production build not found (.next/standalone/server.js).");
  console.error("[start] run `bun run build` first.");
  process.exit(1);
}

const bun = process.platform === "win32" ? "bun.exe" : "bun";
const log = createWriteStream(path.join(ROOT, "server.log"), { flags: "a" });

const child = spawn(bun, [ENTRY], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: "production" },
  stdio: ["inherit", "pipe", "pipe"],
});

child.stdout.on("data", (d) => { process.stdout.write(d); log.write(d); });
child.stderr.on("data", (d) => { process.stderr.write(d); log.write(d); });

let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  try { child.kill(signal); } catch { /* already gone */ }
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

child.on("exit", (code) => {
  log.end();
  process.exit(code ?? 0);
});
child.on("error", (e) => {
  console.error("[start] failed to launch the server:", e.message);
  log.end();
  process.exit(1);
});
