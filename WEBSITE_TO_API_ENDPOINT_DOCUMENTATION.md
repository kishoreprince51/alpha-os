# Website-to-API Endpoint Documentation

Date: 2026-12-21.

## Proposed internal endpoints

- `/integrations`
- `/integrations/{platform}/health`
- `/integrations/{platform}/status`
- `/integrations/{platform}/chart`
- `/integrations/{platform}/indicators`
- `/integrations/{platform}/snapshot`
- `/integrations/{platform}/export`

## Common response fields

- Platform identifier.
- Source URL or approved API source.
- Instrument.
- Exchange.
- Timeframe.
- Data timestamp.
- Retrieval timestamp.
- Data freshness.
- Data quality.
- Retrieval method.
- Verification status.
- Error status.

## Rule

Screenshots, visual observations and estimated values must be labelled separately from real market data.
