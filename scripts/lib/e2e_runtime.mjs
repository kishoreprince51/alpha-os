/**
 * Portable E2E runtime helpers (Windows / macOS / Linux).
 *
 * Replaces the previous Linux-only assumptions in the E2E harnesses:
 *   - hard-coded "/home/z/my-project"        -> projectRoot() discovery
 *   - hard-coded "/tmp/..."                  -> os.tmpdir() based makeTempDir()
 *   - `lsof -ti :port | xargs kill -9`       -> killPort() (netstat+taskkill on Windows)
 *   - `cp -al` / `rm -rf` / `mkdir -p`       -> fs.cpSync / fs.rmSync + node_modules junction
 *   - `process.kill(-pid)`                   -> stopTree() (taskkill /T on Windows)
 *   - shell `grep` on .env.example           -> readFlagLines()
 *
 * Every function is dependency-free and uses Node core APIs only.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Locate the project root by walking up until package.json + prisma/ are found. */
export function projectRoot(startDir = path.dirname(fileURLToPath(import.meta.url))) {
  if (process.env.ALPHA_PROJECT_ROOT) {
    const p = path.resolve(process.env.ALPHA_PROJECT_ROOT);
    if (!fs.existsSync(path.join(p, "package.json"))) {
      throw new Error(`ALPHA_PROJECT_ROOT does not contain package.json: ${p}`);
    }
    return p;
  }
  let dir = path.resolve(startDir);
  for (;;) {
    if (fs.existsSync(path.join(dir, "package.json")) && fs.existsSync(path.join(dir, "prisma"))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error("could not locate project root (no package.json + prisma/ above " + startDir + ")");
    }
    dir = parent;
  }
}

/** A fresh, isolated temp directory for one E2E run. Honours ALPHA_E2E_TMP. */
export function makeTempDir(name) {
  const base = process.env.ALPHA_E2E_TMP || os.tmpdir();
  const dir = path.join(base, `${name}-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Convert a native path into a Prisma `file:` URL (forward slashes). */
export function toDbUrl(absPath) {
  return `file:${absPath.replace(/\\/g, "/")}`;
}

/**
 * Copy the project into `dest` WITHOUT node_modules/.next, then link
 * node_modules back so installs are not duplicated. The link is a Windows
 * junction (no admin needed) or a POSIX directory symlink.
 */
export function copyProject(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const skip = new Set(["node_modules", ".next", ".git"]);
  for (const entry of fs.readdirSync(src)) {
    if (skip.has(entry)) continue;
    fs.cpSync(path.join(src, entry), path.join(dest, entry), {
      recursive: true,
      force: true,
      dereference: false,
    });
  }
  const srcNm = path.join(src, "node_modules");
  if (fs.existsSync(srcNm)) {
    const destNm = path.join(dest, "node_modules");
    try {
      fs.symlinkSync(srcNm, destNm, process.platform === "win32" ? "junction" : "dir");
    } catch {
      // Last resort: real copy (slow but correct).
      fs.cpSync(srcNm, destNm, { recursive: true, force: true, dereference: false });
    }
  }
}

/** Kill whatever is listening on a TCP port, portably. */
export function killPort(port) {
  try {
    if (process.platform === "win32") {
      let out = "";
      try {
        out = execFileSync("netstat", ["-ano", "-p", "tcp"], { encoding: "utf8" });
      } catch {
        return;
      }
      const pids = new Set();
      const re = new RegExp(`:${port}\\s+\\S+\\s+LISTENING\\s+(\\d+)`, "i");
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(re);
        if (m && m[1] !== "0") pids.add(m[1]);
      }
      for (const pid of pids) {
        try {
          execFileSync("taskkill", ["/PID", pid, "/F", "/T"], { stdio: "ignore" });
        } catch {
          /* already gone */
        }
      }
    } else {
      let killed = false;
      try {
        const out = execFileSync("lsof", ["-ti", `:${port}`], { encoding: "utf8" });
        for (const pid of out.split(/\s+/).filter(Boolean)) {
          try {
            process.kill(Number(pid), "SIGKILL");
            killed = true;
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* lsof missing */
      }
      if (!killed) {
        try {
          execFileSync("fuser", ["-k", `${port}/tcp`], { stdio: "ignore" });
        } catch {
          /* fuser missing too */
        }
      }
    }
  } catch {
    /* never fatal */
  }
}

/** Terminate a child process and its descendants on any platform. */
export function stopTree(child) {
  if (!child || child.pid == null || child.exitCode !== null) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(child.pid), "/F", "/T"], { stdio: "ignore" });
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      /* already dead */
    }
  }
}

/** Run a command in a directory with extra env (no shell, portable). */
export function runIn(cwd, argv, extraEnv = {}, timeout = 600_000) {
  const [cmd, ...args] = argv;
  return execFileSync(cmd, args, {
    cwd,
    stdio: "inherit",
    timeout,
    env: { ...process.env, ...extraEnv },
  });
}

/** Read lines of a text file matching a regex (portable replacement for grep). */
export function readFlagLines(file, re) {
  if (!fs.existsSync(file)) return "";
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((l) => re.test(l))
    .join("\n");
}

/** Wait until an HTTP health endpoint answers, or throw with the captured log. */
export async function waitForHealth(baseUrl, getLog, timeoutMs = 240_000) {
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > timeoutMs) {
      throw new Error(`server did not come up within ${timeoutMs}ms\n${String(getLog()).slice(-2000)}`);
    }
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 5000);
      const res = await fetch(`${baseUrl}/api/health`, { signal: ac.signal });
      clearTimeout(timer);
      if (res.ok) return Date.now() - t0;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}
