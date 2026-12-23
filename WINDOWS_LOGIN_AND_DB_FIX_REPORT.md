# Technical Audit Report — Login Repair, Database Fix & Windows Startup

**Project:** Project Alpha OS (Next.js 16 App Router + React 19 + Prisma 6 / SQLite + Bun)
**Scope:** Owner-password recovery, Windows SQLite "Error code 14", React hydration warning, Next.js dev indicator, project-directory mismatch, one-command Windows startup.
**Date:** 2026-11-11
**Status:** All fixes implemented and verified on a Linux sandbox that mirrors the user-like environment (`.env`-driven configuration, relative database URL, spaces in the project path). Items that can only be confirmed on the user's actual Windows machine are explicitly marked **UNVERIFIED (needs Windows)** in §6.

---

## 1. Root causes (with evidence)

### RC1 — Windows SQLite failure: `Error code 14: Unable to open the database file`

The shipped `.env` contained a **machine-specific absolute Linux path**:

```
DATABASE_URL=file:/home/z/my-project/db/custom.db
```

On Windows this resolves to `<current-drive>:\home\z\my-project\db\custom.db`. That folder
does not exist, SQLite cannot create missing directories, and every query — starting with
`db.owner.findUnique()` in `/api/auth/status` — failed with SQLite error code 14
(`SQLITE_CANTOPEN`). The login page therefore never received a status response and stayed
on "Connecting…" forever (the page only leaves that state after `/api/auth/status`
answers; on HTTP 500 it silently keeps waiting).

Verified experimentally during this audit (Prisma 6.11/6.19):
- relative `file:` URLs are resolved **against the schema directory (`prisma/`)** by BOTH
  the Prisma CLI and the runtime client, independent of the process CWD;
- `file:../db/custom.db` therefore always targets `<project>/db/custom.db` on Linux,
  Windows and macOS;
- paths containing spaces (like `C:\...\New folder\yui`) work correctly with the
  relative URL (full app verified, see §6 T14);
- the injected-environment variable on the development sandbox masked this during
  earlier sessions, which is why the Linux side never showed the fault.

### RC2 — Unknown owner password

The database `db/custom.db` (8.3 MB, 34 tables, 43 instruments, 27,800 price bars)
already contained an `Owner` row (`id="singleton"`, 9 past logins) whose scrypt hash
was set in an earlier session; the plaintext was never recorded anywhere the user can
access. There is **no default password** anywhere in the codebase, no username (the
model is single-owner, password-only), and no HTTP endpoint to reset a password — by
design. The first-boot bootstrap-token path was irrelevant because the owner already
existed, and the DB error in RC1 blocked even the status check.

### RC3 — Hydration warning (`chrome-extension://lgblnfidahcdcjddiepkckckcfdhpknnjh/...`)

Two separate findings:

1. **The reported warning was extension-caused, not app-caused.** The cited URL is a
   content script of an installed browser extension. The app's own theme
   initialization (`localStorage.getItem('alpha-theme')` in an inline `<head>` script,
   with `suppressHydrationWarning` already present on `<html>`) is the standard
   hydration-safe pattern. In a clean headless Chromium (no extensions possible) the
   login page and the office page hydrate with **zero** hydration messages (§6 T12).
2. **Two genuine app-side bugs were found and fixed while proving (1):**
   - `WallClock` in `src/components/office/scene.tsx` parsed a formatted time string
     back into a `Date` (`new Date(now.toLocaleTimeString(...))`). Chromium treats
     that as an invalid date → `getHours()` = NaN → SVG `rotate(NaN)` console errors
     and frozen clock hands.
   - The same component rendered **live time in its initial state**, so after the NaN
     fix it produced a real server/client attribute mismatch ("A tree hydrated but
     some attributes … didn't match. This won't be patched up."). Fixed by rendering
     the clock only after mount (SSR now emits a deterministic 12:00 face).

### RC4 — Missing dependency: `@radix-ui/react-dialog` (discovered by the test matrix)

`src/components/ui/sheet.tsx` imports `@radix-ui/react-dialog`, but the package was
absent from `package.json`, `bun.lock` and `node_modules`. Any route compiling the
office UI (`/` → `office-app` → `employee-panel` → `sheet.tsx`) returned HTTP 500 with
"Module not found", and the error page then also appeared for unrelated routes. The
user would have hit this immediately after a successful login. Fixed with
`bun add @radix-ui/react-dialog` (v1.3.1, now recorded in `package.json` + `bun.lock`).

### RC5 — Fragile `node_modules` after folder copies (discovered during Windows simulation)

The user maintains multiple copies of the project (`FINAL`, `yui`). Copying a project
folder does not reliably preserve bun's `node_modules` layout (symlinked store), which
can leave a structurally broken install that still passes a naive "does node_modules
exist" check. Mitigations: `setup.ps1` now always runs the idempotent `bun install`
(repairs, ~1 s when in sync), and `start.ps1` sanity-checks key entries
(`node_modules/next/package.json`, `node_modules/.bin/next`) instead of mere existence.

### RC6 — `npm run dev` is not Windows-safe

The shared `dev` script pipes through `tee` (`next dev -p 3000 2>&1 | tee dev.log`),
a Unix tool. On Windows `cmd.exe` this either fails outright or breaks the pipe.
`start.ps1` starts the server directly (`bunx next dev -p 3000`), and a cross-platform
`dev:win` script (`next dev -p 3000`) was added to `package.json`. The original `dev`
script is unchanged for Linux.

---

## 2. Fixes implemented

| # | File | Change |
|---|---|---|
| 1 | `src/lib/db.ts` | Portable SQLite URL handling: defaults a missing `DATABASE_URL` to `file:../db/custom.db`; creates the target directory for relative URLs when the project root is detectable; converts a broken absolute URL into an actionable error message (names the exact fix) instead of cryptic "Error code 14". Prisma query-log flood reduced to `['error','warn']` (the old setting buried real errors in a 700 KB dev.log). |
| 2 | `.env` | `DATABASE_URL=file:../db/custom.db` (portable), generated 64-hex `AUTH_SECRET`, `ALPHA_LOCAL_DEV=1`, engine/autonomy defaults. **Also untracked from git** (it had been committed previously — see §5). |
| 3 | `.env.example` | Same portable URL with an explanatory comment; documents `ALPHA_LOCAL_DEV`. |
| 4 | `scripts/reset-owner-password.ts` | NEW — local-dev owner credential tool. Generates a strong random password (16 chars from a 32-char unambiguous alphabet, 80 bits), applies it through the app's own `hashPassword`/`verifyPassword` (`src/lib/auth.ts`), **updates only `passwordHash`** for an existing owner (login history, audit trail and all data preserved) or creates the owner when absent, re-verifies the hash before declaring success, writes the credential into the managed block of `Goto.md`, and records `AuthEvent` + `AuditLog` entries. Modes: default (generate), `--password`, `--from-goto`, `--verify`. Guards: refuses when `NODE_ENV=production`; refuses unless `ALPHA_LOCAL_DEV=1`; **no HTTP endpoint exists** — CLI access on the machine only. |
| 5 | `scripts/db_healthcheck.ts` | NEW — connectivity + owner status probe used by the PS scripts (also usable manually). |
| 6 | `src/app/layout.tsx` | `suppressHydrationWarning` added to `<body>` (scoped, documented) to silence extension-injected direct children; genuine mismatches in the rendered tree remain reported. Theme script unchanged (already correct). |
| 7 | `src/components/office/scene.tsx` | `WallClock` fixed: `Intl.DateTimeFormat.formatToParts` (no NaN), time rendered only after mount (SSR deterministic). |
| 8 | `Goto.md` | NEW — complete Windows PowerShell 5.1 startup & login guide; contains the live owner password; gitignored. |
| 9 | `setup.ps1` | NEW — one-time setup: toolchain checks, `.env` create/repair (with backup), always-idempotent `bun install`, Prisma client, **database backup before schema push**, non-destructive `prisma db push` (never `--accept-data-loss`), owner bootstrap (only when absent) or `-ResetOwner`, idempotent office migration, seeding on fresh databases (Python-gated), summary with credentials. |
| 10 | `start.ps1` | NEW — daily launcher: self-locating root, Bun/env/dependencies/Prisma/port checks, automatic `DATABASE_URL` repair (with `.env` backup), DB health + owner status, prints login URL + password, starts `next dev` on port 3000 in the foreground. |
| 11 | `.gitignore` | Added `Goto.md`, `.env.bak*` (`.env`, `/db/`, `*.db` were already listed). |
| 12 | `package.json` | Added cross-platform `dev:win` script. |
| 13 | Git index | `git rm --cached .env db/custom.db` — both had been **tracked** despite the ignore rules; the files remain on disk. Future commits no longer carry the session secret / database. |
| 14 | `scripts/test_auth_matrix.sh`, `scripts/test_restart_persistence.sh`, `scripts/hydration_check.mjs` | NEW — the verification harness behind §6. |

**Explicitly unchanged** (per the brief): the authentication architecture (scrypt
hashing, bootstrap-token flow, session HMAC cookies, middleware gate, rate limits),
the Alpha/Office features, the Python engine, and all existing data. `ALPHA_DEV_PASSWORD`
still works as before; the new tool supersedes it for local use.

---

## 3. The password recovery design (security notes)

- The owner password is stored **only** as a scrypt hash (`salt$hash`, 64-byte key) —
  it cannot be extracted from the database, by anyone, ever.
- Reset is possible only with **direct command-line access** to the machine plus the
  explicit `ALPHA_LOCAL_DEV=1` opt-in in `.env`. There is no unauthenticated
  (or any) HTTP reset endpoint; production deployments (`NODE_ENV=production`) are
  refused outright.
- The generated password exists in exactly two places: the local terminal output and
  the gitignored `Goto.md`. No credentials are hardcoded in source, and nothing was
  committed to git (`.env` and `Goto.md` are both ignored; the previously tracked
  `.env`/`db` were untracked).
- The reset does **not** run automatically on any restart; `start.ps1` never touches
  credentials, and `setup.ps1` only creates an owner when the database has none.
- A backup of `.env` is written before any automated repair; a database backup is
  written before any schema operation; `--accept-data-loss` is never passed.

---

## 4. Next.js development indicator (the "N" button)

The floating button bottom-left is **Next.js dev tools**, part of `next dev` — not
application functionality, and it never appears in production builds. "Issues" counts
problems the dev server itself detects while compiling (build/bundler errors surfaced
to the dev server). Current state of this project: the dev indicator should show
**0 issues** — the module-not-found error (RC4) is fixed and a full
`bunx tsc --noEmit` passes with **0 TypeScript errors**. Caveat documented for
completeness: `next.config.ts` sets `typescript.ignoreBuildErrors: true`, so pure
type errors would be muted from the build anyway (pre-existing setting, left
untouched; recommend enabling it once the codebase is clean — it already is).
The indicator was left enabled (default) so genuine dev-time issues stay visible;
it can be hidden per-session from its Preferences pane without affecting the
terminal output, where errors always print.

---

## 5. Project-directory mismatch (FINAL vs yui)

`C:\Users\maste\Downloads\PP\New folder\FINAL` and `...\New folder\yui` are two
independent copies of the same project — each with its own `.env`, `db\custom.db`
and therefore its own valid password. The reported stack traces came from `yui`
(that is where the server ran). Since the user's disk is not reachable from this
environment, the resolution is procedural and encoded in the deliverables:

- `start.ps1`/`setup.ps1` resolve their own root (`$PSScriptRoot`), so whichever
  copy contains these files is self-consistent — including its database.
- `Goto.md` §6 instructs: pick ONE working copy, delete/archive the other, never run
  both at once (port 3000), and prefer copying the WHOLE project folder so `Goto.md`
  and its matching `db\custom.db` stay together.
- The relative `DATABASE_URL` removes the machine/folder-name dependency entirely.

---

## 6. Test results

Environment: Linux sandbox, bun 1.3.14, Node 24.22.2, Python 3.12.16, Prisma 6.19,
Next.js 16 dev server started with a **user-like environment** (no injected
`DATABASE_URL`; configuration sourced from `.env` exactly like the Windows machine).

### Verified

| # | Test | Result |
|---|---|---|
| T1 | `bun install` (idempotent, no reinstall) | PASS — "Checked 509 installs across 525 packages (no changes) [96 ms]" |
| T2 | `bun install` from scratch in a space-containing path | PASS — 456 packages in 3.0 s |
| T3 | `bunx prisma generate` | PASS |
| T4 | `bunx prisma db push` on the existing database (no `--accept-data-loss`) | PASS — schema in sync; owner + 43 instruments + 27,800 bars intact afterwards |
| T5 | Existing database backed up before schema work | PASS (mechanism implemented + exercised: `db/backups/custom-<ts>.db`) |
| T6 | Owner password reset on the **existing** owner with unknown password | PASS — hash rotated, `loginCount`/history/data preserved, `AuthEvent` + `AuditLog` written |
| T7 | Reset tool guards | PASS — refused with `NODE_ENV=production`; refused without `ALPHA_LOCAL_DEV=1` |
| T8 | `--verify` mode (no writes) | PASS — `ownerExists=true passwordMatches=true` |
| T9 | `/api/auth/status` (user's original HTTP 500) | PASS — HTTP 200 `{"ownerExists":true,...}` |
| T10 | Login with the documented password via the normal API | PASS — HTTP 200 `{"ok":true,"data":{"login":"ok"}}` + session cookie |
| T11 | Wrong password rejected / unauthenticated `/` redirects to `/login` | PASS — HTTP 401 `BAD_CREDENTIALS`; 307 redirect |
| T12 | **Hydration in a clean, extension-free headless Chromium** | PASS — 0 hydration messages, 0 page errors on `/login` AND the office after real UI login; screenshots `download/login-verified.png`, `download/office-verified.png` (1280×720, verified non-blank, Terminal-Luxe palette) |
| T13 | Restart persistence | PASS — full server stop → fresh boot → same password logs in again (2 consecutive boots tested) |
| T14 | Full app from `…\New folder\yui` (spaces) with relative `.env` URL | PASS — Ready in 1.2 s, status 200, login 200 |
| T15 | Real UI login in a browser (type password → "Enter the office") | PASS — lands on `/` (office) |
| T16 | Dev server on port 3000 | PASS (multiple boots during testing) |
| T17 | No bootstrap token issued when owner exists | PASS |
| T18 | `bunx tsc --noEmit` (whole project) | PASS — 0 errors |
| T19 | No DB errors in server logs during all runs | PASS |

### Unverified (requires the user's Windows machine — executed and observed here only as desk-checked PowerShell)

| # | Item | Note |
|---|---|---|
| U1 | `setup.ps1` / `start.ps1` execution under Windows PowerShell 5.1 | Written strictly for PS 5.1 (no PS7 syntax), ASCII-only, `Get-NetTCPConnection` with netstat fallback; **not executable in this Linux sandbox** (no pwsh available). Desk-checked line by line. |
| U2 | Bun/Node/Python installs on Windows | Covered by Goto.md §2 with install commands. |
| U3 | The user's specific `yui`/`FINAL` folder contents | Not reachable from here; procedure documented (§5, Goto.md §6). |

---

## 7. How to use the deliverables (Windows)

```powershell
cd "C:\Users\maste\Downloads\PP\New folder\<your-copy>"
.\setup.ps1                 # once (repairs .env, backs up DB, verifies owner)
.\start.ps1                 # daily — prints URL + password, starts the server
# log in at http://localhost:3000/login with the password from Goto.md §1
```

If the shipped `db\custom.db` came with this update, the password printed in
`Goto.md` works immediately. If you keep an older database, run
`.\setup.ps1 -ResetOwner` once — it generates a new password and updates `Goto.md`.

## 8. Deliverables

- Fixed authentication & owner bootstrap — `scripts/reset-owner-password.ts`, `scripts/db_healthcheck.ts`
- Fixed Windows SQLite configuration — `src/lib/db.ts`, `.env`, `.env.example`
- Fixed hydration (app-side portion) — `src/app/layout.tsx`, `src/components/office/scene.tsx`
- `Goto.md` (with the real generated password) — project root, gitignored
- `start.ps1`, `setup.ps1` — project root
- Updated `.gitignore`; untracked `.env` + `db/custom.db` from the git index
- This report: `WINDOWS_LOGIN_AND_DB_FIX_REPORT.md`
- Verification evidence: `download/login-verified.png`, `download/office-verified.png`
- Test harness (re-runnable): `scripts/test_auth_matrix.sh`, `scripts/test_restart_persistence.sh`, `scripts/hydration_check.mjs`
