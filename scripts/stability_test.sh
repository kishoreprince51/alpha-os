#!/usr/bin/env bash
# Stability soak: N seconds of periodic requests against the webpack dev
# server, sampling next-server RSS. Prints a CSV and a summary.
set -u
DURATION=${1:-320}
BASE=http://localhost:3100
OUT=/tmp/stability.csv
echo "t,status_office,status_root,status_health,rss_kb" > "$OUT"
START=$(date +%s)
PID=$(pgrep -f 'next-server' | head -1)
echo "soak start $(date -u +%H:%M:%S) next-server pid=$PID duration=${DURATION}s"
while (( $(date +%s) - START < DURATION )); do
  T=$(( $(date +%s) - START ))
  s1=$(curl -s -o /dev/null -w "%{http_code}" --max-time 60 "$BASE/api/office/state")
  s2=$(curl -s -o /dev/null -w "%{http_code}" --max-time 60 "$BASE/")
  s3=$(curl -s -o /dev/null -w "%{http_code}" --max-time 60 "$BASE/api/health")
  rss=$(ps -o rss= -p "$PID" 2>/dev/null | tr -d ' ')
  echo "$T,$s1,$s2,$s3,${rss:-NA}" >> "$OUT"
  echo "t=${T}s office=$s1 root=$s2 health=$s3 rss=${rss:-NA}KB"
  sleep 20
done
echo "--- summary ---"
awk -F, 'NR>1 {
  n++; if ($2==200) o++; if ($3==200) r++; if ($4==200) a++;
  if (NR==2) first=$5; last=$5;
  if ($5>max) max=$5;
} END {
  printf "samples=%d office200=%d root200=%d health200=%d\n", n, o, r, a;
  printf "rss_kb first=%s last=%s max=%s growth_kb=%s\n", first, last, max, (last-first);
}' "$OUT"
