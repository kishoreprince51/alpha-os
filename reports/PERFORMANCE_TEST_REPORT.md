# Performance Test Report

**Date:** 2026-12-22

## Measurements

- Engine health call: ~11.6s (Python startup + imports).
- Dev server ready: 3.2–4.6s.
- Production build: ~7.6 min total (compile 2.2–5.4 min + finalize + asset copy).
- DB migration fresh: 97.8s; rerun: 5.4s.
- DB healthcheck: <1s.
- Engine paper+risk tests: 95 in 0.97s.

## Not measured

- API response latency under load.
- Concurrent paper orders.
- Memory/CPU profiling.
- Dashboard load time.

These require load-testing tooling not present; marked NOT VERIFIED.