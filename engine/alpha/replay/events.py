"""Event types, chronological processing, deterministic replay, checkpoints.

Market events and simulated exchange order events are kept strictly separate.
Timestamps and sequence numbers are validated. Duplicate events are detected.
Missing events are reported, never fabricated.
"""
from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass, field, asdict
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Callable, Optional


# ── event type vocabulary ─────────────────────────────────────────────────────
class EventType(str, Enum):
    # market events
    TRADE = "TRADE"
    BID_UPDATE = "BID_UPDATE"
    ASK_UPDATE = "ASK_UPDATE"
    ORDER_BOOK_UPDATE = "ORDER_BOOK_UPDATE"
    # simulated exchange order events
    ORDER_SUBMITTED = "ORDER_SUBMITTED"
    ORDER_ACKNOWLEDGED = "ORDER_ACKNOWLEDGED"
    ORDER_CANCELLED = "ORDER_CANCELLED"
    ORDER_MODIFIED = "ORDER_MODIFIED"
    ORDER_FILLED = "ORDER_FILLED"
    ORDER_PARTIALLY_FILLED = "ORDER_PARTIALLY_FILLED"
    ORDER_REJECTED = "ORDER_REJECTED"
    ORDER_EXPIRED = "ORDER_EXPIRED"


MARKET_EVENTS = {
    EventType.TRADE, EventType.BID_UPDATE, EventType.ASK_UPDATE, EventType.ORDER_BOOK_UPDATE,
}
ORDER_EVENTS = {
    EventType.ORDER_SUBMITTED, EventType.ORDER_ACKNOWLEDGED, EventType.ORDER_CANCELLED,
    EventType.ORDER_MODIFIED, EventType.ORDER_FILLED, EventType.ORDER_PARTIALLY_FILLED,
    EventType.ORDER_REJECTED, EventType.ORDER_EXPIRED,
}


class DataFidelity(str, Enum):
    TRADE_ONLY = "TRADE_ONLY"
    LEVEL_1 = "LEVEL_1"
    LEVEL_2 = "LEVEL_2"
    LEVEL_3 = "LEVEL_3"
    UNKNOWN = "UNKNOWN"


Fidelity = DataFidelity  # alias


@dataclass
class MarketEvent:
    event_type: str
    timestamp: str          # ISO-8601 with timezone
    sequence: int
    symbol: str
    payload: dict = field(default_factory=dict)
    source: str = "UNKNOWN"
    # internal
    _hash: Optional[str] = None

    def __post_init__(self):
        self.event_type = str(self.event_type).upper()
        if self._hash is None:
            self._hash = self._compute_hash()

    def _compute_hash(self) -> str:
        raw = json.dumps({
            "event_type": self.event_type,
            "timestamp": self.timestamp,
            "sequence": self.sequence,
            "symbol": self.symbol,
            "payload": self.payload,
        }, sort_keys=True, default=str)
        return hashlib.sha256(raw.encode()).hexdigest()[:16]

    @property
    def hash(self) -> str:
        return self._hash or ""

    def to_dict(self) -> dict:
        return {
            "event_type": self.event_type,
            "timestamp": self.timestamp,
            "sequence": self.sequence,
            "symbol": self.symbol,
            "payload": self.payload,
            "source": self.source,
            "hash": self.hash,
        }


@dataclass
class OrderEvent:
    event_type: str
    timestamp: str
    sequence: int
    order_id: str
    symbol: str
    payload: dict = field(default_factory=dict)

    def __post_init__(self):
        self.event_type = str(self.event_type).upper()

    def to_dict(self) -> dict:
        return {
            "event_type": self.event_type,
            "timestamp": self.timestamp,
            "sequence": self.sequence,
            "order_id": self.order_id,
            "symbol": self.symbol,
            "payload": self.payload,
        }


class ReplayState(str, Enum):
    IDLE = "IDLE"
    RUNNING = "RUNNING"
    PAUSED = "PAUSED"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"
    FAILED = "FAILED"


@dataclass
class ReplayCheckpoint:
    index: int
    timestamp: str
    sequence: int
    state_snapshot: dict = field(default_factory=dict)
    events_processed: int = 0
    created_at: str = ""

    def to_dict(self) -> dict:
        return asdict(self)


class EventProcessor:
    """Chronological, deterministic event processor with validation."""

    def __init__(self, seed: int = 42):
        self.seed = seed
        self._events: list[MarketEvent] = []
        self._order_events: list[OrderEvent] = []
        self._seen_hashes: set[str] = set()
        self._seen_seqs: set[tuple[str, int]] = set()
        self._duplicates: list[dict] = []
        self._missing: list[dict] = []
        self._out_of_order: list[dict] = []
        self._invalid_ts: list[dict] = []
        self._processed: list[MarketEvent] = []
        self._cursor: int = 0

    # ── ingestion ───────────────────────────────────────────────────────────
    def add_market_event(self, ev: MarketEvent) -> dict:
        """Add a market event. Returns validation result."""
        # timestamp validation
        ts_ok, ts_err = self._validate_timestamp(ev.timestamp)
        if not ts_ok:
            self._invalid_ts.append({"event": ev.to_dict(), "error": ts_err})
            return {"accepted": False, "reason": "INVALID_TIMESTAMP", "detail": ts_err}
        # duplicate detection by hash
        if ev.hash in self._seen_hashes:
            self._duplicates.append({"event": ev.to_dict(), "reason": "DUPLICATE_HASH"})
            return {"accepted": False, "reason": "DUPLICATE_EVENT", "detail": "hash already seen"}
        # duplicate detection by (symbol, sequence)
        key = (ev.symbol, ev.sequence)
        if key in self._seen_seqs:
            self._duplicates.append({"event": ev.to_dict(), "reason": "DUPLICATE_SEQUENCE"})
            return {"accepted": False, "reason": "DUPLICATE_SEQUENCE", "detail": f"seq {ev.sequence} already seen for {ev.symbol}"}
        self._seen_hashes.add(ev.hash)
        self._seen_seqs.add(key)
        self._events.append(ev)
        return {"accepted": True, "hash": ev.hash}

    def add_order_event(self, ev: OrderEvent) -> dict:
        ts_ok, ts_err = self._validate_timestamp(ev.timestamp)
        if not ts_ok:
            return {"accepted": False, "reason": "INVALID_TIMESTAMP", "detail": ts_err}
        self._order_events.append(ev)
        return {"accepted": True}

    def sort_events(self) -> None:
        """Sort market events chronologically by (timestamp, sequence)."""
        self._events.sort(key=lambda e: (e.timestamp, e.sequence))

    def detect_missing_sequences(self, symbol: Optional[str] = None) -> list[dict]:
        """Detect gaps in sequence numbers per symbol."""
        missing = []
        by_sym: dict[str, list[int]] = {}
        for e in self._events:
            if symbol and e.symbol != symbol:
                continue
            by_sym.setdefault(e.symbol, []).append(e.sequence)
        for sym, seqs in by_sym.items():
            seqs_sorted = sorted(set(seqs))
            if not seqs_sorted:
                continue
            for i in range(len(seqs_sorted) - 1):
                gap = seqs_sorted[i + 1] - seqs_sorted[i]
                if gap > 1:
                    for s in range(seqs_sorted[i] + 1, seqs_sorted[i + 1]):
                        missing.append({"symbol": sym, "missing_sequence": s,
                                       "between": [seqs_sorted[i], seqs_sorted[i + 1]]})
        self._missing = missing
        return missing

    def detect_out_of_order(self) -> list[dict]:
        """Detect events that were ingested out of chronological order."""
        ooo = []
        last_ts = None
        for e in sorted(self._events, key=lambda x: (x.timestamp, x.sequence)):
            if last_ts is not None and e.timestamp < last_ts:
                ooo.append({"event": e.to_dict(), "reason": "OUT_OF_ORDER"})
            last_ts = max(last_ts or e.timestamp, e.timestamp)
        self._out_of_order = ooo
        return ooo

    # ── processing ───────────────────────────────────────────────────────────
    def process_next(self) -> Optional[MarketEvent]:
        if self._cursor >= len(self._events):
            return None
        ev = self._events[self._cursor]
        self._cursor += 1
        self._processed.append(ev)
        return ev

    def process_all(self, callback: Optional[Callable[[MarketEvent], None]] = None) -> int:
        count = 0
        while self._cursor < len(self._events):
            ev = self.process_next()
            if ev is None:
                break
            if callback:
                callback(ev)
            count += 1
        return count

    def pause(self) -> None:
        self._paused = True

    def resume(self) -> None:
        self._paused = False

    def cancel(self) -> None:
        self._cancelled = True

    # state flags
    _paused: bool = False
    _cancelled: bool = False

    @property
    def cursor(self) -> int:
        return self._cursor

    @property
    def total_events(self) -> int:
        return len(self._events)

    @property
    def processed_count(self) -> int:
        return len(self._processed)

    @property
    def is_complete(self) -> bool:
        return self._cursor >= len(self._events)

    def get_events(self) -> list[MarketEvent]:
        return list(self._events)

    def get_processed(self) -> list[MarketEvent]:
        return list(self._processed)

    # ── validation helpers ───────────────────────────────────────────────────
    def _validate_timestamp(self, ts: str) -> tuple[bool, str]:
        if not ts:
            return False, "empty timestamp"
        try:
            # accept ISO-8601 with or without timezone
            s = str(ts).replace("Z", "+00:00")
            dt = datetime.fromisoformat(s)
            # ensure not in far future (sanity check: not after 2100)
            if dt.year > 2100 or dt.year < 1990:
                return False, f"timestamp year out of range: {dt.year}"
            return True, ""
        except (ValueError, TypeError) as e:
            return False, f"invalid ISO-8601: {e}"

    def validation_report(self) -> dict:
        return {
            "total_events": len(self._events),
            "order_events": len(self._order_events),
            "processed": len(self._processed),
            "duplicates": len(self._duplicates),
            "duplicate_details": self._duplicates[:20],
            "missing_sequences": len(self._missing),
            "missing_details": self._missing[:20],
            "out_of_order": len(self._out_of_order),
            "invalid_timestamps": len(self._invalid_ts),
            "invalid_timestamp_details": self._invalid_ts[:20],
        }

    def reset(self) -> None:
        self._events.clear()
        self._order_events.clear()
        self._seen_hashes.clear()
        self._seen_seqs.clear()
        self._duplicates.clear()
        self._missing.clear()
        self._out_of_order.clear()
        self._invalid_ts.clear()
        self._processed.clear()
        self._cursor = 0


class ReplaySession:
    """A replay session with pause/resume/cancel and checkpoint support."""

    def __init__(self, session_id: str, seed: int = 42):
        self.session_id = session_id
        self.seed = seed
        self.state = ReplayState.IDLE
        self.processor = EventProcessor(seed=seed)
        self.checkpoints: list[ReplayCheckpoint] = []
        self.started_at: Optional[str] = None
        self.finished_at: Optional[str] = None
        self.error: Optional[str] = None
        self.events_processed: int = 0
        self._cancelled: bool = False
        self._paused: bool = False

    def load_events(self, events: list[dict]) -> dict:
        """Load events from a list of dicts. Returns ingestion summary."""
        accepted = 0
        rejected = 0
        for e in events:
            ev = MarketEvent(
                event_type=e.get("event_type", "TRADE"),
                timestamp=e.get("timestamp", ""),
                sequence=int(e.get("sequence", 0)),
                symbol=e.get("symbol", ""),
                payload=e.get("payload", {}),
                source=e.get("source", "UNKNOWN"),
            )
            r = self.processor.add_market_event(ev)
            if r["accepted"]:
                accepted += 1
            else:
                rejected += 1
        self.processor.sort_events()
        self.processor.detect_missing_sequences()
        self.processor.detect_out_of_order()
        return {"accepted": accepted, "rejected": rejected, "total": len(events)}

    def start(self) -> None:
        self.state = ReplayState.RUNNING
        self.started_at = datetime.now(timezone.utc).isoformat()
        self._cancelled = False
        self._paused = False

    def pause(self) -> None:
        self._paused = True
        self.state = ReplayState.PAUSED

    def resume(self) -> None:
        self._paused = False
        self.state = ReplayState.RUNNING

    def cancel(self) -> None:
        self._cancelled = True
        self.state = ReplayState.CANCELLED

    @property
    def is_paused(self) -> bool:
        return self._paused

    @property
    def is_cancelled(self) -> bool:
        return self._cancelled

    def checkpoint(self, state_snapshot: Optional[dict] = None) -> ReplayCheckpoint:
        cp = ReplayCheckpoint(
            index=self.processor.cursor,
            timestamp=self.processor.get_processed()[-1].timestamp if self.processor.get_processed() else "",
            sequence=self.processor.get_processed()[-1].sequence if self.processor.get_processed() else 0,
            state_snapshot=state_snapshot or {},
            events_processed=self.processor.processed_count,
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        self.checkpoints.append(cp)
        return cp

    def to_dict(self) -> dict:
        return {
            "session_id": self.session_id,
            "state": self.state.value,
            "seed": self.seed,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "error": self.error,
            "events_processed": self.events_processed,
            "total_events": self.processor.total_events,
            "checkpoints": [c.to_dict() for c in self.checkpoints],
            "validation": self.processor.validation_report(),
        }
