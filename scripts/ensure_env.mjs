/**
 * Portable .env bootstrap (Node, works on Windows/Linux/macOS).
 *
 * - Creates a minimal .env when none exists (portable DATABASE_URL, detected
 *   Python command, live trading hard-disabled).
 * - Adds MISSING keys to an existing .env (AUTH_SESSION_SECRET, live-trading
 *   flags, engine mode). Existing values are NEVER overwritten, so user secrets
 *   stay exactly as they are.
 * - Prints key NAMES only — never a value.
 *
 * Used by install_windows.bat, setup.ps1 and start.ps1 so the owner session
 * signing key exists before the first request.
 */
import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENV_PATH = path.join(ROOT, ".env");

function keysIn(text) {
  const keys = new Set();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m) keys.add(m[1]);
  }
  return keys;
}

const required = [
  ["DATABASE_URL", "file:../db/custom.db"],
  // AOS-02/AOS-03: the installer passes ALPHA_ENGINE_PYTHON so the engine runs
  // from the project virtual environment, never from global site-packages.
  ["ENGINE_PYTHON", process.env.ALPHA_ENGINE_PYTHON?.trim() || (process.platform === "win32" ? "python" : "python3")],
  ["ENGINE_MODE", "cli"],
  ["ALPHA_AUTONOMY", "on"],
  ["LIVE_TRADING_ENABLED", "false"],
  ["ENABLE_LIVE_ORDER_EXECUTION", "false"],
  ["AUTH_SESSION_SECRET", randomBytes(48).toString("base64url")],
];

/**
 * Point ENGINE_PYTHON at the project virtual environment when the installer
 * provides one. Only a generic global value ("python"/"python3"/"py") is
 * replaced; an explicit custom path is left alone.
 */
function pointEngineAtVenv(text) {
  const venv = process.env.ALPHA_ENGINE_PYTHON?.trim();
  if (!venv) return { text, changed: false };
  let changed = false;
  const out = text
    .split(/\r?\n/)
    .map((line) => {
      const m = line.match(/^\s*ENGINE_PYTHON\s*=\s*(.*)$/);
      if (!m) return line;
      const current = m[1].trim().replace(/^["']|["']$/g, "");
      if (!["", "python", "python3", "py"].includes(current)) return line;
      if (current === venv) return line;
      changed = true;
      return `ENGINE_PYTHON=${venv}`;
    })
    .join("\n");
  return { text: out, changed };
}

if (!existsSync(ENV_PATH)) {
  const header = [
    "# Project Alpha OS — local environment (gitignored, never commit)",
    "# Created by scripts/ensure_env.mjs. See .env.example for every variable.",
    "",
  ].join("\n");
  const body = required.map(([k, v]) => `${k}=${v}`).join("\n");
  writeFileSync(ENV_PATH, `${header}${body}\n`);
  console.log("[env] created .env with: " + required.map(([k]) => k).join(", "));
  process.exit(0);
}

const text = readFileSync(ENV_PATH, "utf8");
const venvPatch = pointEngineAtVenv(text);
if (venvPatch.changed) {
  writeFileSync(ENV_PATH, venvPatch.text);
  console.log("[env] ENGINE_PYTHON now points at the project virtual environment");
}
const present = keysIn(venvPatch.text);
const missing = required.filter(([k]) => !present.has(k));
if (!missing.length) {
  console.log("[env] .env already has every required key (nothing else changed)");
  process.exit(0);
}
const block = missing.map(([k, v]) => `${k}=${v}`).join("\n");
appendFileSync(ENV_PATH, `\n# added by scripts/ensure_env.mjs (missing keys only)\n${block}\n`);
console.log("[env] added missing key(s): " + missing.map(([k]) => k).join(", "));
