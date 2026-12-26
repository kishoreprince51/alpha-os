"""Native event-driven market replay and execution simulation engine.

Inspired by the functionality of HftBacktest but implemented independently
within Alpha OS. Uses existing Alpha OS architecture and dependencies only.

Data fidelity is explicit and honest: TRADE_ONLY, LEVEL_1, LEVEL_2, LEVEL_3,
UNKNOWN. Level-3 functionality is unavailable unless genuine order-level data
is present. Synthetic latency is labelled SIMULATED. Simulated matching is
never presented as actual exchange matching.
"""
from __future__ import annotations

__version__ = "1.0.0"

# Re-export public surface
from alpha.replay.events import (  # noqa: F401
    MarketEvent,
    OrderEvent,
    EventProcessor,
    ReplaySession,
    ReplayState,
    Fidelity,
    DataFidelity,
    EventType,
)
from alpha.replay.orderbook import OrderBook, OrderBookLevel  # noqa: F401
from alpha.replay.matching import MatchingEngine, SimulatedOrder  # noqa: F401
from alpha.replay.queue import QueueModel  # noqa: F401
from alpha.replay.latency import LatencyModel  # noqa: F401
from alpha.replay.slippage import SlippageModel  # noqa: F401
from alpha.replay.analytics import ExecutionAnalytics  # noqa: F401
from alpha.replay.ingestion import ingest_events, validate_dataset  # noqa: F401
from alpha.replay.checkpoint import CheckpointManager  # noqa: F401