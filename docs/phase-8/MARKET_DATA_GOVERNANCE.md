# Market Data Governance — Alpha OS

**Date:** December 25, 2026

## Overview

Continuous monitoring of market-data reliability and quality. Detects stale prices, invalid OHLC values, duplicate bars, data gaps, missing source labels, future timestamps, and OHLC inconsistencies.

## API

- `GET /api/ops/market-data-quality` — Run all quality checks

## Checks Implemented

1. **Stale prices** — Instruments with data older than 7 days
2. **Invalid OHLC values** — Negative prices or volumes
3. **Duplicate bars** — Duplicate (instrument, timestamp) pairs
4. **Data gaps** — Instruments with fewer than 10 bars
5. **Source labeling** — Bars missing source labels
6. **Future timestamps** — Bars with future dates
7. **OHLC consistency** — High >= Low, High >= Open/Close, Low <= Open/Close

## Data Status Labels

- LIVE_AUTHORIZED — Verified live data from authorized source
- DELAYED — Delayed but authorized data
- HISTORICAL — Historical data
- SIMULATED — Simulated/mock data (never labeled as live)
- UNKNOWN — Status cannot be determined

## Source Governance

- Provider, data type, permitted usage documented
- License/terms reference maintained
- Retrieval mechanism documented
- Limitations and update frequency tracked
- ₹0 mandatory cost objective maintained

## Remaining Work

- Source registry API not yet implemented
- Corporate-action adjustments not yet supported
- Rate-limit monitoring not yet implemented