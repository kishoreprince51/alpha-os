# API Compatibility Report

## 1. Unchanged endpoints

All previously existing endpoints remain available with the same contracts. No endpoint was renamed or removed.

## 2. New endpoints (additive)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/org/hierarchy` | Boss-led organisation tree and validation. |
| GET | `/api/chief/decision` | Chief dashboard, stats, providers, decision history. |
| POST | `/api/chief/decision` | Run a Chief Trading Agent decision. |
| GET | `/api/boss/overview` | Boss dashboard data. |
| POST | `/api/boss/delegate` | Boss delegates a task to a department. |

## 3. Request/response notes

- `POST /api/chief/decision` accepts: `symbol`, `question`, `timeframe`, `provider` (`local-deterministic` | `alpha-llm` | `jev`), `executePaper` (boolean, default false).
- `POST /api/boss/delegate` accepts: `targetId`, `objective`, `symbol`, `priority`.
- All new endpoints reuse the existing `api` helper and auth middleware.

## 4. Backward compatibility

- Existing consumers of `/api/capital/*`, `/api/paper/*`, `/api/decision/*`, `/api/office/*` are unaffected.
- The frontend keeps all previous views; Boss Dashboard and Chief Trading are new tabs.
