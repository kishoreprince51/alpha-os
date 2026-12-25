#!/usr/bin/env bash
# Live E2E auth test for Project Alpha OS.
# Boots a real Next.js dev server on a throwaway database and exercises the
# proxy gate + auth endpoints + route-level guards over HTTP.
set -u
cd "$(dirname "$0")/.."

PORT="${PORT:-3111}"
BASE="http://127.0.0.1:$PORT"
DB="file:../db/test-auth-e2e.db"
LOG="/tmp/alpha-auth-e2e-server.log"
PASS=0
FAIL=0
say() { printf '%s\n' "$*"; }
check() { # name expected actual
  local name="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    PASS=$((PASS + 1)); say "PASS  $name (got $actual)"
  else
    FAIL=$((FAIL + 1)); say "FAIL  $name — expected $expected, got $actual"
  fi
}

say "=== 1. fresh E2E database ==="
rm -f db/test-auth-e2e.db db/test-auth-e2e.db-wal db/test-auth-e2e.db-shm
bun run scripts/db_migrate.ts --db "$DB" >/tmp/alpha-e2e-migrate.log 2>&1 \
  || { say "migration failed"; tail -5 /tmp/alpha-e2e-migrate.log; exit 1; }
say "migrated (test DB only — real db untouched)"

say ""
say "=== 2. boot dev server on :$PORT ==="
rm -f "$LOG"
DATABASE_URL="$DB" AUTH_SESSION_SECRET="e2e-only-session-secret-0123456789abcdef0123456789" \
OWNER_SETUP_TOKEN="e2e-only-setup-token-0123456789abcdef0123456789" ALPHA_AUTONOMY=off \
  setsid node node_modules/next/dist/bin/next dev --webpack -p "$PORT" >"$LOG" 2>&1 &
PID=$!
cleanup() { kill -TERM -"$PID" 2>/dev/null || kill -TERM "$PID" 2>/dev/null; }
trap cleanup EXIT

UP=0
for _ in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/api/health" 2>/dev/null || true)
  if [ "$code" = "200" ]; then UP=1; break; fi
  sleep 3
done
if [ "$UP" != "1" ]; then
  say "SERVER DID NOT COME UP — last log lines:"; tail -50 "$LOG"; exit 1
fi
say "server UP (cold webpack compile finished)"

JAR=$(mktemp); JAR2=$(mktemp); JAR3=$(mktemp)
OWNER_JSON='{"setupToken":"e2e-only-setup-token-0123456789abcdef0123456789","ownerName":"Smoke Test Owner","email":"owner@example.test","username":"smokeowner","password":"Smoke-Test-Pass-123!","confirmPassword":"Smoke-Test-Pass-123!","recoveryMethod":"EMAIL"}'
LOGIN_JSON='{"identifier":"smokeowner","password":"Smoke-Test-Pass-123!","rememberMe":true}'

say ""
say "=== 3. unauthenticated access is refused ==="
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 "$BASE/")
check "GET / without session → 307 redirect" "307" "$code"
loc=$(curl -s -o /dev/null -w '%{redirect_url}' --max-time 120 "$BASE/")
case "$loc" in *"/login"*) PASS=$((PASS+1)); say "PASS  redirect target is /login ($loc)";; *) FAIL=$((FAIL+1)); say "FAIL  redirect target: $loc";; esac

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "$BASE/api/risk")
check "GET /api/risk without session → 401" "401" "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "$BASE/api/health")
check "GET /api/health is public → 200" "200" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 "$BASE/setup")
check "GET /setup on fresh install → 200" "200" "$code"

body=$(curl -s --max-time 60 "$BASE/api/auth/session")
say "    session: $body"
case "$body" in *'"setupRequired":true'*) PASS=$((PASS+1)); say "PASS  no owner yet (setup mode)";; *) FAIL=$((FAIL+1)); say "FAIL  setupRequired not true";; esac

say ""
say "=== 4. first-time owner setup ==="
HDRS=$(mktemp)
code=$(curl -s -D "$HDRS" -o /tmp/alpha-setup.json -c "$JAR" -w '%{http_code}' --max-time 120 \
  -X POST -H 'content-type: application/json' --data "$OWNER_JSON" "$BASE/api/auth/setup")
check "POST /api/auth/setup → 201" "201" "$code"
if grep -qi 'set-cookie: alpha_session=' "$HDRS"; then FAIL=$((FAIL+1)); say "FAIL  setup unexpectedly authenticated owner"; else PASS=$((PASS+1)); say "PASS  setup requires a separate sign-in"; fi

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 \
  -X POST -H 'content-type: application/json' --data "$OWNER_JSON" "$BASE/api/auth/setup")
check "second owner setup request → 409" "409" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 "$BASE/setup")
check "GET /setup after initialization redirects away" "307" "$code"

say ""
say "=== 5. owner sign-in and authenticated access ==="
HDRS=$(mktemp)
code=$(curl -s -D "$HDRS" -o /dev/null -c "$JAR" -w '%{http_code}' --max-time 120 \
  -X POST -H 'content-type: application/json' --data "$LOGIN_JSON" "$BASE/api/auth/login")
check "username sign-in → 200" "200" "$code"
if grep -qi 'set-cookie: alpha_session=' "$HDRS"; then PASS=$((PASS+1)); say "PASS  session cookie issued"; else FAIL=$((FAIL+1)); say "FAIL  no alpha_session cookie"; fi
if grep -qi 'set-cookie:.*httponly' "$HDRS"; then PASS=$((PASS+1)); say "PASS  cookie is HttpOnly"; else FAIL=$((FAIL+1)); say "FAIL  cookie missing HttpOnly"; fi
if grep -qi 'set-cookie:.*samesite=lax' "$HDRS"; then PASS=$((PASS+1)); say "PASS  cookie is SameSite=Lax"; else FAIL=$((FAIL+1)); say "FAIL  cookie missing SameSite"; fi
body=$(curl -s -b "$JAR" --max-time 60 "$BASE/api/auth/session")
say "    session: $body"
case "$body" in *'"authenticated":true'*) PASS=$((PASS+1)); say "PASS  session reports authenticated";; *) FAIL=$((FAIL+1)); say "FAIL  not authenticated";; esac
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -b "$JAR" "$BASE/")
check "GET / with session → 200" "200" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -b "$JAR" "$BASE/api/risk")
check "GET /api/risk with session → 200" "200" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -b "$JAR" "$BASE/api/settings")
check "GET /api/settings with session → 200" "200" "$code"
loc=$(curl -s -o /dev/null -w '%{redirect_url}' --max-time 120 -b "$JAR" "$BASE/login")
case "$loc" in *"//127.0.0.1:$PORT/"*) PASS=$((PASS+1)); say "PASS  authenticated /login redirects to / ($loc)";; *) FAIL=$((FAIL+1)); say "FAIL  /login redirect: $loc";; esac

say ""
say "=== 6. login + logout + revocation ==="
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -X POST -H 'content-type: application/json' \
  --data '{"identifier":"smokeowner","password":"Wrong-Password-1!","rememberMe":false}' "$BASE/api/auth/login")
check "wrong password → 401" "401" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -c "$JAR2" -X POST -H 'content-type: application/json' \
  --data "$LOGIN_JSON" "$BASE/api/auth/login")
check "correct password → 200" "200" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 -b "$JAR2" "$BASE/api/auth/session")
check "second session authenticated" "200" "$code"

# Browser-style same-origin mutation (Origin header present, matching Host).
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -c "$JAR3" -X POST \
  -H "Origin: http://127.0.0.1:$PORT" -H 'content-type: application/json' \
  --data "$LOGIN_JSON" "$BASE/api/auth/login")
check "same-origin browser-style POST → 200 (CSRF check uses Host)" "200" "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -b "$JAR" -X POST "$BASE/api/auth/logout")
check "logout → 200" "200" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -b "$JAR" "$BASE/api/risk")
check "revoked session → 401 (DB check wins over still-valid signature)" "401" "$code"

say ""
say "=== 7. CSRF + MCP access control ==="
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 -X POST -H 'Origin: http://evil.example' \
  -H 'content-type: application/json' --data '{}' "$BASE/api/auth/login")
check "cross-origin mutation → 403" "403" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 -H 'x-forwarded-for: 8.8.8.8' "$BASE/api/mcp/market-data")
check "MCP with remote forwarding header (no token) → 401" "401" "$code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "$BASE/api/mcp/market-data")
check "MCP local request (no token configured) → 200" "200" "$code"

say ""
say "=== 8. health reports real auth state ==="
body=$(curl -s --max-time 60 "$BASE/api/health")
case "$body" in *'"auth"'*) PASS=$((PASS+1)); say "PASS  health exposes auth component";; *) FAIL=$((FAIL+1)); say "FAIL  no auth component in health";; esac
case "$body" in *'"configured":true'*) PASS=$((PASS+1)); say "PASS  AUTH_SESSION_SECRET configured";; *) FAIL=$((FAIL+1)); say "FAIL  secret not reported configured";; esac

say ""
say "=== server log: auth-related lines ==="
grep -iE "auth|login|proxy" "$LOG" | tail -12 || true

say ""
say "════════════════════════════════════════════"
say "  E2E AUTH: $PASS passed, $FAIL failed"
say "════════════════════════════════════════════"
rm -f "$JAR" "$JAR2" "$JAR3" "$HDRS"
[ "$FAIL" = "0" ]
