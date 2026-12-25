# Alpha OS — Security Architecture

**Date:** 2026-12-25  
**Phase:** 6

## 1. Architecture Overview

Alpha OS uses a defence-in-depth security model with two layers of authentication enforcement:

1. **Edge proxy** (`src/proxy.ts`) — stateless HMAC session verification on every request; rate limiting; CSRF defence via Origin header; public path allowlist.
2. **Route-level guard** (`src/lib/auth.ts` → `ownerGuard()`) — database session re-check on every protected API route; revocation and sliding expiry enforced.

Even if the edge proxy stands down (e.g., when `AUTH_SESSION_SECRET` is missing), protected APIs still enforce database sessions via `ownerGuard()`.

## 2. Authentication Flow

```
Browser Request
    │
    ▼
Edge Proxy (src/proxy.ts)
    │
    ├─ Rate limiting (per-endpoint buckets)
    ├─ CSRF check (Origin header validation for mutations)
    ├─ Public path? → Allow with anonymous auth
    ├─ Dev bypass? (loopback only, non-production) → Set bypass marker
    ├─ Secret missing in production? → 503 AUTH_NOT_CONFIGURED
    ├─ Secret missing in dev? → Stand down (health reports DEGRADED)
    ├─ Valid session cookie? → Continue with session auth
    └─ No session → 401 (API) or redirect to /login
    │
    ▼
Route Handler (src/app/api/*/route.ts)
    │
    ├─ ownerGuard() → re-checks DB session (revocation, expiry, absolute cap)
    ├─ parseStrictJson() → Zod schema validation (unknown keys rejected)
    └─ Business logic
```

## 3. Password Storage

- **Algorithm**: scrypt (Node.js built-in, no dependency)
- **Parameters**: N=32768, r=8, p=1, keylen=64 (OWASP interactive workload)
- **Salt**: 16 random bytes (unique per password)
- **Storage**: `scrypt$N$r$p$saltHex$derivedHex`
- **Verification**: Constant-time comparison via `timingSafeEqual`
- **Normalization**: NFKC normalization before hashing (cross-keyboard compatibility)

## 4. Session Management

- **Token**: 256-bit opaque value (`randomBytes(32)`)
- **Storage**: SHA-256 hash persisted in `AuthSession.id` (database cannot replay)
- **Cookie signing**: `token.expSeconds.hmac` (HMAC-SHA256 over `token.expSeconds`)
- **Sliding expiry**: 7 days (extended on activity)
- **Absolute cap**: 30 days (cannot be extended)
- **Refresh**: Cookie refreshed when within 24h of expiry
- **Revocation**: Database session check on every protected call
- **Cookie attributes**: HttpOnly, SameSite=Lax, Secure in production, path=/

## 5. Rate Limiting

| Endpoint class | Capacity | Refill | Scope |
|---|---|---|---|
| Auth (login/setup/password) | 10 | 10/5min | per IP (or shared if not trusting proxy) |
| Recovery | 10 | 10/5min | per IP |
| Recovery webhook | 30 | 0.5/s | per IP |
| Heavy (committee/run, scan) | 10 | 10/5min | per IP |
| CEO chat | 15 | 15/5min | per IP |
| Order/paper/execution | 60 | 1/s | per IP |
| API (default) | 300 | 5/s | per IP |

**IP trust**: Forwarding headers (`X-Forwarded-For`, `X-Real-IP`) are only trusted when `RATE_LIMIT_TRUST_PROXY=1` is set. Otherwise, all clients share one bucket per class (stricter but cannot be spoofed).

## 6. CSRF Defence

- **Origin header validation**: Mutating requests (POST/PUT/PATCH/DELETE) with an Origin header must match the Host header.
- **SameSite=Lax cookies**: Blocks cross-site cookie transmission.
- **Rate limiting**: Login and recovery endpoints separately rate-limited.
- **Auditing**: Authentication events logged to `AuthEvent` table.

## 7. Security Headers

Configured in `next.config.ts` for all routes:

| Header | Value | Purpose |
|---|---|---|
| `X-Frame-Options` | `DENY` | Prevents clickjacking |
| `X-Content-Type-Options` | `nosniff` | Prevents MIME sniffing |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Limits referrer information |
| `X-DNS-Prefetch-Control` | `off` | Prevents DNS prefetching |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` | Restricts browser features |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` | Enforces HTTPS |

## 8. Dev Bypass Security

- **Flag**: `AUTH_DEV_BYPASS=1` (only in `NODE_ENV !== "production"`)
- **Loopback check**: Host AND forwarding headers must be loopback
- **Header stripping**: `x-alpha-dev-bypass` is stripped from incoming requests before re-adding
- **Edge enforcement**: Only set when `isLoopbackRequest()` returns true
- **Production gate**: `AUTH_DEV_BYPASS` has no effect in production

## 9. Credential Storage

- **Secrets**: All in environment variables (`.env`, not committed)
- **No frontend exposure**: Only `NEXT_PUBLIC_*` vars exposed to browser
- **No plaintext in logs**: Console statements redact sensitive values by convention
- **No secrets in API responses**: Credentials never returned after creation
- **MCP API token**: Optional; Bearer auth or owner session; loopback-only without token

## 10. Agent Security

- **Identity**: Each agent has a distinct role, name, title, department
- **Tool permissions**: 17 tools across 14 categories; per-agent allowlists
- **Input validation**: Zod schemas on all tool arguments
- **Audit logging**: Tool invocations logged with actor, action, result, timestamp
- **No self-grant**: Agents cannot modify their own permissions
- **Prompt injection protection**: Retrieved documents treated as untrusted; permissions enforced outside model

## 11. Trading Safety

- **Live trading**: `LIVE_TRADING_ENABLED=false` (default); `ENABLE_LIVE_ORDER_EXECUTION=false` (default)
- **Paper trading**: Default operational mode
- **Risk gateway**: Server-side enforcement; frontend flags cannot authorize execution
- **Capital limits**: Server-side enforcement; no race condition bypass
- **Audit trail**: All financial operations logged to AuditLog

## 12. Security Limitations

1. **No Content Security Policy (CSP)**: Not configured; would require careful tuning for Next.js + external integrations. Low priority given app architecture.
2. **No automated alerting**: Security events logged but no email/Telegram alerts. Manual monitoring sufficient for single-owner deployment.
3. **Log redaction by convention**: No automated redaction middleware; relies on developer discipline.
4. **No log rotation**: `server.log` is append-only; manual cleanup required.
5. **Single-instance only**: No distributed locking; multi-instance deployment could cause duplicate scheduler execution.