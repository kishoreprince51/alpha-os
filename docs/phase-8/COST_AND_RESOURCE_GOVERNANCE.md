# Cost and Resource Governance — Alpha OS

**Date:** December 25, 2026

## Overview

Resource monitoring API tracking CPU, memory, disk, database size, log storage, AI usage, and external API usage.

## API

- `GET /api/ops/cost` — Returns resource metrics

## Metrics Tracked

- Heap used/total (MB)
- RSS (MB)
- Database file size (MB)
- Database record counts (paper trades, audit logs, knowledge chunks, price bars, agent tasks)
- Log storage (MB)
- Process uptime (seconds)
- AI provider cost (unknown — local Ollama)
- External API cost (unknown — free sources)

## Cost Policy

- No mandatory paid AI API
- No mandatory paid market data API
- No automatic paid service activation
- No hidden recurring subscription
- No unapproved cloud deployment
- Local Ollama preferred
- Unknown costs reported as unknown, not zero

## Remaining Work

- Historical usage tracking not implemented
- Resource trends not tracked
- Configurable warning thresholds not implemented
- Capacity forecasting not implemented
- Network usage not measured