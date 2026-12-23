# WINDOWS SETUP — Running the Project Alpha office on Windows 10/11

Two supported paths: the helper scripts (easiest) or manual steps. The office
is identical to the Linux deployment — an autonomous scheduler starts with the
server and the CEO begins working within ~90 seconds.

## Prerequisites

- **Node.js 20+** (or Bun 1.1+) — https://nodejs.org
- **Python 3.11 / 3.12** (checked at startup; numpy/pandas/scikit-learn
  install automatically) — https://python.org, "Add to PATH" checked
- **Git** (to clone) — https://git-scm.com

## Option A — helper scripts (recommended)

```powershell
git clone <your-repo> project-alpha
cd project-alpha
.\scripts\windows\install_windows.bat     # installs deps, engine libs, DB, seed
.\scripts\windows\start_windows.bat       # starts the dev server + office
```

Then open **http://localhost:3000**. First boot:

1. The office UI loads (landing page = The Office).
2. Within ~45–90 s the CEO runs the day's briefing (check the Noticeboard).
3. `Ask CEO` (top bar) opens the CEO chat.

To stop: `Ctrl+C` in the terminal.

## Option B — manual

```powershell
cd project-alpha
npm install                        # or: bun install
python -m pip install -r engine\requirements.txt
npx prisma generate
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script
                                   # (or simply run scripts/db_migrate.ts — the
                                   #  safe runner that backs up first and
                                   #  PRESERVES the knowledge_fts* tables;
                                   #  never run bare `prisma db push`: it
                                   #  wants to DROP the FTS5 tables)
npm run seed                       # instruments, bars, events, agent profiles
node scripts\migrate_office.js     # v2: Kronos specialist + office singletons
node scripts\migrate_alpha3.js    # v3: 19 departments, skills registry, budget (run once)
npm run dev
```

(With Bun: `bun install`, `bun run scripts/db_migrate.ts`, `bun run seed`,
`bun run scripts/migrate_office.ts`, `bun run scripts/migrate_alpha3.ts`,
`bun run dev`.)

## Sign in (owner account)

The app enforces **single-owner authentication**. On first run open http://localhost:3000/login and create the owner password — there is **no default password**. Sessions last 7 days idle (30-day hard cap) and are revoked on logout or password change. If `AUTH_SESSION_SECRET` is missing, `install_windows.bat` / `start.ps1` generate it automatically; restart the app once after that so the edge gate is fully active. `AUTH_DEV_BYPASS=1` may skip the login for local development only (never in production, loopback only).

## Owner password recovery (optional)

Email and Telegram recovery are disabled until configured; there is no default
recovery destination. Follow [OWNER_RECOVERY.md](OWNER_RECOVERY.md) to configure
SMTP (including Gmail App Passwords) and/or a dedicated Telegram bot. Then sign
in, open **Settings → Recovery Methods**, verify the email address and/or pair
the private Telegram chat, and test SMTP. Keep all tokens and SMTP credentials
in the root `.env` file, never in the browser or source control. Telegram pairing
requires a publicly reachable HTTPS app URL; localhost alone cannot receive
Telegram webhooks.

The database update is additive. Use the included safe migration runner:

```powershell
bun run scripts\db_migrate.ts
```

It creates a verified backup before applying schema changes and checks SQLite
integrity and guarded data counts afterward. Do not delete or recreate
`db\custom.db` to enable recovery.

## Verifying the install

| Check | Expected |
|---|---|
| `curl http://localhost:3000/api/health` (or open in browser) | `"status":"UP"` with engine + provider info |
| Office → Noticeboard tab | CEO morning briefing appears within ~2 min of first boot |
| Top bar | IST clock ticking, market phase chip, DATA = MOCK · LABELLED |
| Company → Department HQ | 19 departments, 51 employees, every department has a manager |
| SKILLS & AI → Skills Centre | 15 initial GitHub repos + 10 integrated baseline skills |
| EXECUTION → Daily Budget | ₹5,000 deployable / ₹100 max daily loss / 2 positions (test values) |
| `npm run test:api` | all API checks green |
| `cd engine && python -m pytest tests/ -q` | all engine tests green |

## Automation flags

| Env var | Effect |
|---|---|
| `ALPHA_AUTONOMY=off` | disable the autonomous scheduler (manual/diagnostic mode) |
| `ENGINE_PYTHON` | **full path to the Python that has the engine libs** — important when the server is started from an environment with a different PATH (services, Task Scheduler, clean shells). Example: `ENGINE_PYTHON=C:\\Python312\\python.exe`. If unset, `python3` is resolved from the server's PATH. |
| `ENGINE_MODE=http` + `ENGINE_PORT` | use the FastAPI engine transport instead of stdio |
| `DATABASE_URL` | point at another SQLite file (or Postgres in production) |

> Symptom of a wrong `ENGINE_PYTHON`: `/api/health` reports `ENGINE_SPAWN_FAILED`
> (`ModuleNotFoundError: No module named 'pandas'`) while `python engine/cli.py
> health` works in your own terminal. Fix by pinning `ENGINE_PYTHON` in `.env`
> to the interpreter that has numpy/pandas/scikit-learn installed, then restart.

## LLM providers (NVIDIA NIM / Z.ai / Ollama / none)

The committee LLM is selected in the app: **Settings tab → Committee LLM
provider → Save** (the choice persists in the database). All providers are
server-side only; API keys never reach the browser.

**NVIDIA NIM (Nemotron)** — OpenAI-compatible endpoint:

1. Create a key at https://build.nvidia.com (free credits are offered).
2. Add to `.env` (project root — the same file as `DATABASE_URL`):
   ```ini
   NVIDIA_API_KEY=nvapi-XXXXXXXXXXXXXXXXXXXXXXXXXXXX
   # optional overrides (these are the defaults):
   NVIDIA_MODEL=nvidia/nemotron-3-ultra-550b-a55b
   NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
   NVIDIA_TIMEOUT_MS=60000
   NVIDIA_MAX_RETRIES=2
   ```
3. Restart the server (`Ctrl+C`, then `.\start.ps1`).
4. In the app: Settings → select **NVIDIA NIM — Nemotron** → **Test connection**
   (real probe; reports honest success/failure) → **Save settings**.

Security rules: never put `NVIDIA_API_KEY` in `NEXT_PUBLIC_*` variables, never
commit it (`.env` is gitignored), never paste it into chats or the CEO chat.

Reliability (built in): per-request timeout (`NVIDIA_TIMEOUT_MS`), bounded
retries for 429 / 5xx / network / timeout only (401/403/404 are configuration
errors and are never retried), a 10-minute circuit breaker after 3 consecutive
failures, and honest fallback to deterministic templates (every message is
labelled LLM or TEMPLATE — a fallback is never presented as an LLM answer).

**Ollama (offline)** — install from https://ollama.com, `ollama pull llama3.1`,
set `OLLAMA_URL` (default `http://127.0.0.1:11434`), select Ollama in Settings.
**Z.ai GLM** — default, no configuration needed in this deployment.
**none** — disables the LLM; the committee runs on deterministic templates.

## Optional: real Kronos-mini forecasts

The office runs an honestly-labelled statistical forecast backend by default.
To run the actual Kronos-mini model:

```powershell
python -m pip install torch transformers
python services\kronos_service.py --symbol ^NSEI --horizon 5
```

First call downloads model weights (needs internet + disk). The office
automatically switches to `KRONOS_MINI` and keeps labelling which backend
produced every forecast.

## Optional: Telegram

Office → **Telegram** tab → follow the 3-step connect guide (BotFather token +
chat id). See TELEGRAM_SETUP.md. The token stays server-side.

## Common Windows issues

- **`python` not found** → use `py` or reinstall Python with "Add to PATH".
- **Scripts blocked** → `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`
  then re-run the `.bat` files.
- **Port 3000 busy** → `set PORT=3001 && npm run dev` (or edit package.json).
- **Engine spawn fails** → ensure `python --version` works in the same
  terminal; the server spawns `python3`/`ENGINE_PYTHON`. If the server runs
  with a minimal PATH (services, schedulers), set `ENGINE_PYTHON` to the full
  python path in `.env` — see the table above.
- **Fresh database wanted** → delete `db\custom.db`, re-run push + seed +
  migrate_office.

## Production run (optional)

```powershell
npm run build
npm start        # serves the standalone build; scheduler auto-starts
```

Firewall prompt: allow Node.js on private networks when opening to other
devices on your LAN.
