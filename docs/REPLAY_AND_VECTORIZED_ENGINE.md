# Native Replay and Vectorized Research Engine

## Overview

Alpha OS includes two native research engines implemented without external dependencies:

1. **Event-Driven Replay Engine** (`engine/alpha/replay/`) — HftBacktest-inspired, native implementation
2. **Vectorized Research Engine** (`engine/alpha/vectorized.py`) — VectorBT-inspired, native implementation
3. **Local Vector Database** (`engine/alpha/vectordb.py`) — semantic retrieval capability

## Data Fidelity Labels

All market data is labelled with one of:
- `TRADE_ONLY` — only trade ticks available
- `LEVEL_1` — best bid/ask
- `LEVEL_2` — multi-level depth
- `LEVEL_3` — individual order tracking
- `UNKNOWN` — fidelity not determined

## Replay Engine

### Modules
- `events.py` — MarketEvent, OrderEvent, EventProcessor, ReplaySession
- `orderbook.py` — OrderBook (L1/L2/L3), snapshots, deltas
- `matching.py` — MatchingEngine, SimulatedOrder (market/limit/stop/stop-limit, IOC/FOK/GTC)
- `queue.py` — QueueModel (order-level, market-by-price, disabled)
- `latency.py` — LatencyModel (fixed/uniform/normal/exponential/historical)
- `slippage.py` — SlippageModel (spread/impact/depth/adverse/delay, uses paper.charges)
- `analytics.py` — ExecutionAnalytics (fill ratio, slippage, latency, etc.)
- `ingestion.py` — validation, normalization, fidelity detection
- `checkpoint.py` — CheckpointManager (save/load/restore)

### CLI Commands
- `replay.validate_dataset`, `replay.ingest`, `replay.detect_fidelity`
- `replay.orderbook.snapshot`, `replay.orderbook.delta`
- `replay.match`, `replay.queue.estimate`
- `replay.latency`, `replay.slippage`, `replay.analytics`
- `replay.event_process`, `replay.checkpoint.save`, `replay.checkpoint.load`

### Key Rules
- Level-3 order tracking ONLY with genuine order-level data
- Never claim exact queue position from Level-2 data
- Never fabricate missing historical order-book events
- All metrics labelled SIMULATED or ESTIMATED

## Vectorized Research Engine

### Functions
- `portfolio_simulate` — multi-symbol portfolio simulation
- `parameter_sweep` — grid search over parameter combinations
- `walk_forward_optimize` — in-sample optimization, out-of-sample evaluation
- `risk_metrics` — Sharpe, Sortino, Calmar, VaR, CVaR
- `compare_strategies` — side-by-side strategy comparison
- `vectorized_sma_signals` — SMA crossover signals
- `vectorized_rsi` — RSI calculation

### CLI Commands
- `vectorized.portfolio`, `vectorized.sweep`, `vectorized.walkforward`
- `vectorized.risk`, `vectorized.compare`, `vectorized.signals`

### Key Rules
- Vectorized results use simplified fills
- Must NOT be presented as execution-realistic
- Use event-driven simulator for execution accuracy

## Local Vector Database

### Features
- Document ingestion with chunking
- TF-IDF embeddings (local, no external service)
- Semantic, keyword, and hybrid search
- Deduplication by document
- Source attribution via metadata
- Persistent JSON storage
- Deletion and re-indexing

### CLI Commands
- `vectordb.ingest`, `vectordb.search`, `vectordb.delete`
- `vectordb.list`, `vectordb.stats`

### Storage
- Default path: `data/vectordb/`
- Index file: `data/vectordb/index.json`
- Local-first, ₹0 operation

## Testing

```bash
# Replay engine tests
cd engine && python -m pytest tests/test_replay_engine.py -q

# SMC look-ahead test
cd engine && python -m pytest tests/test_smc.py -q

# All engine tests
cd engine && python -m pytest tests/ -q
```
