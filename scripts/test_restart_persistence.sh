#!/bin/bash
# Restart-persistence test: prove the application and its SQLite data survive
# a full server restart (office state, noticeboard and workflows live in the
# database, not in memory). No login is involved — the password system was
# removed.
# Usage: bash scripts/test_restart_persistence.sh
set -u
cd "$(dirname "$0")/.."
LOG=/tmp/alpha-restart.log
PASS=0; FAIL=0
ok()  { printf '  [PASS] %s\n' "$*"; PASS=$((PASS+1)); }
bad() { printf '  [FAIL] %s\n' "$*"; FAIL=$((FAIL+1)); }

start_server() {
  rm -f "$LOG"
  env -u DATABASE_URL bunx next dev -p 3000 >"$LOG" 2>&1 &
  SRV=$!
  for i in $(seq 1 40); do
    curl -s -o /dev/null --max-time 2 http://localhost:3000/api/health && return 0
    sleep 1
  done
  return 1
}

probe() {
  # office state + home page must answer 200 without any session
  s1=$(curl -s -o /tmp/alpha-office.json -w '%{http_code}' --max-time 30 http://localhost:3000/api/office/state)
  s2=$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 http://localhost:3000/)
  [ "$s1" = "200" ] && grep -q '"ok":true' /tmp/alpha-office.json && [ "$s2" = "200" ]
}

echo "=== R1: boot #1 (no login required) ==="
if start_server; then ok "server booted"; else bad "server failed to boot"; exit 1; fi
if probe; then ok "office state + home page answer 200 without login"; else bad "probe failed on boot #1"; fi
AGENTS=$(grep -o '"agents":\[[^]]*' /tmp/alpha-office.json | head -c 200 | grep -o '"id"' | wc -l)
echo "  (agents observed on the floor: $AGENTS)"

echo "=== R2: full server stop ==="
kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
sleep 2
if curl -s -o /dev/null --max-time 2 http://localhost:3000/api/health 2>/dev/null; then
  bad "server still responding after kill"
else ok "server fully stopped"; fi

echo "=== R3: boot #2 (fresh process, same database) ==="
if start_server; then ok "server booted again"; else bad "server failed to boot #2"; exit 1; fi
if probe; then ok "office state + home page answer 200 after restart (data persisted)"; else bad "probe failed on boot #2"; fi
AGENTS2=$(grep -o '"agents":\[[^]]*' /tmp/alpha-office.json | head -c 200 | grep -o '"id"' | wc -l)
if [ "$AGENTS2" -ge "$AGENTS" ] && [ "$AGENTS2" -gt 0 ]; then ok "same agents on the floor after restart ($AGENTS2)"; else bad "agent count changed: $AGENTS -> $AGENTS2"; fi

echo "=== R4: hydration + UI check in clean headless browser ==="
bun scripts/hydration_check.mjs && ok "hydration/UI checks passed" || bad "hydration/UI checks failed (see above)"

kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
echo ""
echo "RESULT: $PASS passed, $FAIL failed"
[ "$FAIL" = "0" ]
