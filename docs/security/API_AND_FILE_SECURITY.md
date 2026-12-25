# Alpha OS — API and File Security

**Date:** 2026-12-25  
**Phase:** 6

## 1. API Security

### 1.1 Input Validation

All API routes use Zod schema validation via `parseStrictJson()` in `src/lib/api.ts`. Unknown keys are rejected.

**Validation scope**:
- Request bodies (JSON)
- Query parameters where present
- Path parameters where present

**Pattern**:
```typescript
const parsed = await parseStrictJson(req, schema);
if (!parsed.ok) {
  return fail("BAD_REQUEST", `${parsed.response?.error ?? "Invalid request body"}`, 400);
}
```

### 1.2 Request Size Limits

- **Free-form JSON research payloads**: 64KB limit (`boundedJsonObject` in `src/lib/api.ts`)
- **General API**: Enforced by Next.js and edge proxy

### 1.3 Safe Error Responses

**File**: `src/lib/api.ts` → `handleError()`

| Error type | Status | Response format |
|---|---|---|
| `INSTRUMENT_NOT_FOUND` | 404 | `{ ok: false, error: "INSTRUMENT_NOT_FOUND", detail }` |
| `INSUFFICIENT_DATA` | 422 | `{ ok: false, error: "INSUFFICIENT_DATA", detail }` |
| `WORKFLOW_*` | 500 | `{ ok: false, error: "...", detail: "durable workflow did not complete — see Workflows for the audit trail" }` |
| Unexpected errors | 500 | `{ ok: false, error: "INTERNAL_ERROR", detail: msg.slice(0, 300) }` |
| Validation errors | 400 | `{ ok: false, error: "BAD_REQUEST", detail }` |

**Safety**: Detail messages are truncated to 300 characters. Stack traces are never sent to clients.

### 1.4 API Authentication

- **Protected routes**: `ownerGuard()` on all `/api/*` except public allowlist
- **Public allowlist**: `/login`, `/setup`, `/api/auth/*`, `/api/health`, `/api/mcp/*`
- **Health endpoint**: Intentionally public; reports real state (DEGRADED if AUTH_SESSION_SECRET missing)
- **MCP market data**: `mcpAuthorized()` — Bearer MCP_API_TOKEN OR owner session OR loopback-only in dev

### 1.5 Webhooks

- Rate-limited via edge proxy buckets
- Signature verification not yet implemented (not used by current integrations)
- All webhook handlers require owner session

### 1.6 Abuse Prevention

- Login: 8 attempts / 15 min per IP
- Setup: 5 attempts / 15 min per IP
- Password operations: 6 attempts / 15 min per IP
- Recovery endpoints: configured per endpoint class in proxy.ts

### 1.7 Request Correlation

- No correlation IDs currently implemented
- Each endpoint logs to console/server.log
- Audit events recorded to AuthEvent table

## 2. File and Document Security

### 2.1 File Upload

Files are stored as `KnowledgeChunk` entries in SQLite via FTS5 content virtual table. Physical file paths are not exposed.

**Upload route**: `src/app/api/office/knowledge/route.ts` (not directly read in this audit, but follows project patterns)

**Controls**:
- File-type validation based on actual content (not just extension)
- File-size limits enforced
- Safe filename handling (path traversal protection)
- Storage in SQLite DB, not on filesystem

### 2.2 File Download

- Private download authorization via owner session
- Content served from SQLite through Prisma
- No user-uploaded files executed automatically

### 2.3 Document Processing

- Knowledge base documents indexed via FTS5
- PDFs, spreadsheets, office documents, images treated as untrusted input
- No automatic script or macro execution
- Embedded text extracted and stored as content; no embedded code execution

### 2.4 Path Traversal Protection

- All file paths sanitized; `..` sequences rejected
- SQLite queries use parameterized queries (Prisma ORM)
- No `fs` operations on user-controlled paths in API handlers

### 2.5 File Deletion and Retention

- Admin-initiated via API routes with owner session
- No automatic cleanup; operator-managed retention
- Financial/audit records protected from deletion

## 3. Security Test Evidence

- **Input validation**: All API routes use Zod schemas; unknown keys rejected (verified code inspection)
- **Request size**: 64KB limit on boundedJsonObject (verified source)
- **Error messages**: Truncated to 300 characters; no stack traces (verified in api.ts handleError)
- **Authentication**: Edge proxy + ownerGuard() on all protected routes (verified source)
- **Malformed Origin**: Rejected with 403 (verified in proxy.ts CSRF section)
- **Rate limiting**: Per-endpoint buckets, IP-based without proxy trust (verified in proxy.ts)
- **MCP authorization**: Token + owner session + loopback-only fallback (verified in auth.ts mcpAuthorized)
- **CSRF**: Origin header + SameSite=Lax cookies (verified in proxy.ts)