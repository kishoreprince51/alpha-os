#!/usr/bin/env bash
# ============================================================
# End-to-end test of the NEW start.ps1 launch command:
#     node node_modules/next/dist/bin/next dev --webpack -p <port>
#
# Runs against an ISOLATED hardlinked copy of the project with its own
# .env and a REAL COPY of db/custom.db, so the live preview server
# (port 3000), the real database and the real .env are never touched.
# Integrity of the originals is verified by md5 before/after.
#
# Also runs the preserved DB healthcheck exactly as start.ps1 does:
#     bun run scripts/db_healthcheck.ts
# ============================================================
set -u
SRC=/home/z/my-project
T=/tmp/alpha-launch-test
PORT=3100
LOG=/tmp/alpha-launch-test-dev.log

echo "===== A. preserved DB healthcheck (as start.ps1 runs it) ====="
cd "$SRC" || exit 1
bun run scripts/db_healthcheck.ts
HC=$?
echo "healthcheck exit code: $HC"

echo
echo "===== B. integrity snapshot of originals ====="
# NOTE: a live preview server runs on :3000 with the autonomous office
# scheduler, which WRITES to the real db/custom.db continuously. Detect that
# live writer first: if the md5 drifts with no test running, the original
# db md5 is not a valid integrity signal and is excluded from the verdict.
echo "sampling original db md5 twice (10s apart) to detect the live writer..."
DB1=$(md5sum "$SRC/db/custom.db" | cut -d' ' -f1); sleep 10
DB2=$(md5sum "$SRC/db/custom.db" | cut -d' ' -f1)
LIVE_WRITER=0
if [ "$DB1" != "$DB2" ]; then LIVE_WRITER=1; fi
echo "live writer on original db detected: $LIVE_WRITER (md5 $DB1 -> $DB2)"
ENVSUM_BEFORE=$(md5sum "$SRC/.env" | cut -d' ' -f1)
echo ".env md5: $ENVSUM_BEFORE"
cp "$SRC/.env" /tmp/alpha-env-original.bak

echo
echo "===== C. prepare isolated copy (hardlinks, same filesystem) ====="
rm -rf "$T" "$LOG"
cp -al "$SRC" "$T" || { echo "FATAL: cp -al failed"; exit 1; }

# Break hardlinks / isolate everything the test server could WRITE so the
# originals can never be modified through the copy:
rm -rf "$T/.next"                                        # fresh webpack build in the copy
rm -f  "$T/.env" && cp "$SRC/.env" "$T/.env"             # .env: independent file
rm -f  "$T/db/custom.db" && cp "$SRC/db/custom.db" "$T/db/custom.db"   # db: real copy
rm -f  "$T/dev.log" "$T/server.log"

# Point the copy's DATABASE_URL at the copied database (keep other vars):
sed -i "s|^DATABASE_URL=.*|DATABASE_URL=file:$T/db/custom.db|" "$T/.env"
echo "copy .env now: $(cat "$T/.env")"
COPYDB_BEFORE=$(md5sum "$T/db/custom.db" | cut -d' ' -f1)
echo "copy db md5 before launch: $COPYDB_BEFORE"

echo
echo "===== D. launch: node node_modules/next/dist/bin/next dev --webpack -p $PORT ====="
cd "$T" || exit 1
setsid node "$T/node_modules/next/dist/bin/next" dev --webpack -p "$PORT" > "$LOG" 2>&1 &
PID=$!
echo "launched, session pid=$PID"

code=000
ok=0
i=0
while [ $i -lt 90 ]; do
  i=$((i+1))
  sleep 2
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 "http://localhost:$PORT/" || true)
  if [ "$code" = "200" ]; then ok=1; break; fi
  if ! kill -0 "$PID" 2>/dev/null; then echo "!! server process died early"; break; fi
done
echo "home page HTTP code: $code  (after ~$((i*2))s)"

if [ "$ok" = "1" ]; then
  echo
  echo "===== E. server-side API checks (node runtime + prisma + db) ====="
  echo "-- GET /api/health --"
  curl -s --max-time 15 "http://localhost:$PORT/api/health" | head -c 400; echo
  echo "-- GET /api/office/state --"
  curl -s --max-time 25 "http://localhost:$PORT/api/office/state" | head -c 400; echo
  echo "-- GET /api/instruments --"
  curl -s --max-time 25 "http://localhost:$PORT/api/instruments" | head -c 300; echo
fi

echo
echo "===== F. stop the test server (whole process group) ====="
kill -- -"$PID" 2>/dev/null
sleep 2
kill -9 -- -"$PID" 2>/dev/null
sleep 1
PORT3100=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$PORT/" || true)
PORT3000=$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 "http://localhost:3000/" || true)
echo "port $PORT after kill: $PORT3100 (expect 000 = free)"
echo "port 3000 preview still alive: $PORT3000 (expect 200 = untouched)"

echo
echo "===== G. integrity ====="
ENVSUM_AFTER=$(md5sum "$SRC/.env" | cut -d' ' -f1)
COPYDB_AFTER=$(md5sum "$T/db/custom.db" | cut -d' ' -f1)
DB_OK=1
if [ "$LIVE_WRITER" = "1" ]; then
  echo "original db/custom.db: md5 drifts due to the :3000 preview server's own"
  echo "  scheduler (detected before launch) - not attributable to this test;"
  echo "  isolation is proven by the copy-db + copy-.env below."
else
  DBSUM_AFTER=$(md5sum "$SRC/db/custom.db" | cut -d' ' -f1)
  if [ "$DB1" = "$DBSUM_AFTER" ]; then
    echo "original db/custom.db: UNCHANGED"
  else
    echo "original db/custom.db: *** CHANGED *** ($DB1 -> $DBSUM_AFTER)"
    DB_OK=0
  fi
fi
echo "test-server db (copy): $COPYDB_BEFORE -> $COPYDB_AFTER"
echo "  (any test-server writes land HERE, never on the original)"
if [ "$ENVSUM_BEFORE" = "$ENVSUM_AFTER" ]; then
  echo "original .env: UNCHANGED"
else
  echo "original .env: *** CHANGED ***"
  DB_OK=0
fi

echo
echo "===== H. test-server log (tail) ====="
tail -n 20 "$LOG"

echo
if [ "$ok" = "1" ] && [ "$DB_OK" = "1" ] && [ "$ENVSUM_BEFORE" = "$ENVSUM_AFTER" ] && [ "$PORT3000" = "200" ]; then
  echo "RESULT: LAUNCH TEST PASSED"
  exit 0
else
  echo "RESULT: LAUNCH TEST FAILED"
  exit 1
fi
