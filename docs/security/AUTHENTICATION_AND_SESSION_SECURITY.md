# Alpha OS — Authentication and Session Security

**Date:** 2026-12-25  
**Phase:** 6  
**Status:** VERIFIED against actual implementation

## 1. Authentication System Overview

Alpha OS uses a custom owner-authentication system (not a third-party auth provider). The system is designed for single-owner operation with the following components:

- **Password hashing**: scrypt (Node.js built-in)
- **Session management**: 256-bit opaque tokens, SHA-256 hashed in DB, HMAC-signed cookies
- **Edge proxy**: Stateless session verification via HMAC
- **Rate limiting**: Per-endpoint token buckets
- **Audit logging**: AuthEvent table for security-relevant events

## 2. Password Policy

**File**: `src/lib/auth-core.ts` → `validatePasswordPolicy()`

| Rule | Value |
|---|---|
| Minimum length | 12 characters |
| Maximum length | 128 characters |
| Character classes required | 3 of 4 (lowercase, uppercase, digits, symbols) |
| Repeated characters | Rejected (e.g., "aaaa") |
| Normalization | NFKC (cross-keyboard compatibility) |

## 3. Password Hashing

**File**: `src/lib/auth-core.ts` → `hashPassword()`, `verifyPassword()`

| Property | Value |
|---|---|
| Algorithm | scrypt (Node.js crypto module) |
| N (cost factor) | 32768 (2^15) |
| r (block size) | 8 |
| p (parallelization) | 1 |
| keylen | 64 bytes |
| maxmem | 64 MB |
| Salt | 16 random bytes (unique per hash) |
| Storage format | `scrypt$N$r$p$saltHex$derivedHex` |
| Verification | Constant-time (timingSafeEqual) |
| Rejection on malformed | Returns false (never throws) |

## 4. Session Lifecycle

### 4.1 Token Generation

- `newSessionToken()` → `randomBytes(32).toString("base64url")` (256 bits)
- SHA-256 hash stored in `AuthSession.id` (database cannot be replayed)
- Raw token never persisted

### 4.2 Cookie Signing

- Format: `<token>.<expSeconds>.<hmac>`
- HMAC-SHA256 over `token.expSeconds` with `AUTH_SESSION_SECRET`
- Edge proxy verifies signature + expiry without DB round trip
- Server re-checks DB session for revocation

### 4.3 Expiry

| Property | Value |
|---|---|
| Sliding TTL | 7 days (extended on activity) |
| Absolute cap | 30 days (cannot be extended) |
| Refresh trigger | Within 24h of expiry |
| Cookie maxAge | Sliding (or session-only if not "remember me") |

### 4.4 Revocation

- `authenticateToken()` checks DB session on every protected call
- Logout deletes session from DB; cookie cleared
- Password change invalidates all sessions (via `invalidateAllSessions`)

## 5. Edge Proxy Authentication

**File**: `src/proxy.ts`

- Runs on every route (except Next.js internals and static assets)
- Verifies session cookie HMAC + expiry statelessly
- Strips `x-alpha-dev-bypass` header from incoming requests
- Sets bypass marker only for verified loopback requests
- Returns 401 for unauthenticated API requests
- Redirects unauthenticated page requests to /login

## 6. Rate Limiting

**File**: `src/proxy.ts` → `rateClass()`, `allow()`, `bucketKey()`

- Token bucket algorithm per IP (or shared bucket if not trusting proxy)
- IP trust only when `RATE_LIMIT_TRUST_PROXY=1`
- Separate buckets for auth, recovery, heavy, CEO, order, and API endpoints
- Limits: auth 10/5min, heavy 10/5min, CEO 15/5min, order 60/min, API 300 burst/5s

## 7. CSRF Defence

- **Origin header validation**: Mutating requests with Origin must match Host
- **SameSite=Lax cookies**: Blocks cross-site cookie transmission
- **Rate limiting**: Login and recovery endpoints separately rate-limited
- **Malformed Origin**: Rejected with 403

## 8. Dev Bypass Security

- **Flag**: `AUTH_DEV_BYPASS=1` (only in `NODE_ENV !== "production"`)
- **Loopback check**: Host AND forwarding headers must be loopback
- **Header stripping**: `x-alpha-dev-bypass` stripped from incoming requests
- **Production gate**: `AUTH_DEV_BYPASS` has no effect in production
- **ownerGuard()**: Trusts bypass marker only when `devBypassEnabled()` returns true

## 9. Owner Bootstrap Security

**File**: `src/app/api/auth/setup/route.ts`

| Control | Implementation |
|---|---|
| Setup token | `OWNER_SETUP_TOKEN` env var (≥32 chars) |
| Token comparison | Timing-safe (`timingSafeEqualString`) |
| Concurrent guard | `INSERT INTO OwnerSetupLock ON CONFLICT DO NOTHING` (singleton) |
| Rate limiting | 5 attempts per 15 minutes per IP |
| Password policy | Min 12 chars, 3 of 4 classes, no repeated chars |
| Audit logging | `OWNER_BOOTSTRAPPED`, `SETUP_DENIED`, `SETUP_LOCKED` events |
| Idempotency | Returns 409 `SETUP_LOCKED` after first setup |
| Session secret check | Requires `AUTH_SESSION_SECRET` ≥32 chars before setup |

## 10. Password Recovery

**Files**: `src/lib/auth/recovery-service.ts`, `src/lib/auth/recovery-delivery.ts`, `src/lib/auth/recovery-config.ts`

| Control | Implementation |
|---|---|
| OTP generation | Cryptographically secure random |
| OTP expiry | Strict time-based expiry |
| Attempt limits | Built-in attempt counter |
| Single-use | OTP invalidated after successful verification |
| Resend limits | Rate-limited via `passwordLimiter` |
| Email delivery | SMTP via operator-configured server (optional) |
| Telegram delivery | Optional secondary channel (identity limitations documented) |
| Audit logging | Recovery events logged to AuthEvent |

**Limitation**: Email/Telegram recovery requires operator configuration. Without SMTP/Telegram credentials, recovery is unavailable (not broken, just unconfigured).

## 11. MFA Assessment

| MFA Type | Status | Notes |
|---|---|---|
| TOTP (authenticator app) | NOT IMPLEMENTED | No TOTP library or enrollment flow |
| Email OTP | PARTIAL (recovery only) | Recovery uses OTP but not as second factor for login |
| Telegram OTP | PARTIAL (recovery only) | Secondary channel; identity not verified as strong |

**Assessment**: MFA is not currently implemented as a login second factor. The recovery flow uses OTP but this is not phishing-resistant. For production use with sensitive financial data, TOTP-based MFA should be considered.

## 12. Security Test Evidence

- **Login rate limiting**: 8 attempts per 15 minutes per IP (verified in proxy.ts)
- **Setup rate limiting**: 5 attempts per 15 minutes per IP (verified in setup/route.ts)
- **Password policy**: Enforced server-side (verified in validatePasswordPolicy)
- **Session verification**: HMAC signature + expiry checked at edge + DB (verified in auth.ts, auth-edge.ts)
- **Dev bypass**: Loopback-only + non-production (verified in auth-config.ts)
- **CSRF**: Origin header validation (verified in proxy.ts)
- **Brute-force protection**: AttemptLimiter with bounded map (verified in auth-core.ts)