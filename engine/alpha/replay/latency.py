"""Latency simulation with configurable models and deterministic seeds.

Synthetic latency is labelled SIMULATED. Historical profiles only when valid data.
"""
from __future__ import annotations

import random
import math
from dataclasses import dataclass, field
from typing import Any, Optional


class LatencyModelType(str):
    FIXED = "FIXED"
    UNIFORM = "UNIFORM"
    NORMAL = "NORMAL"
    EXPONENTIAL = "EXPONENTIAL"
    HISTORICAL = "HISTORICAL"


@dataclass
class LatencyRecord:
    market_event_ts: str
    strategy_decision_ts: str
    submission_ts: str
    exchange_arrival_ts: str
    ack_ts: str
    fill_ts: str
    feed_latency_ms: float
    compute_latency_ms: float
    submission_latency_ms: float
    ack_latency_ms: float
    report_latency_ms: float
    total_latency_ms: float
    label: str = "SIMULATED"

    def to_dict(self) -> dict:
        return {
            "market_event_ts": self.market_event_ts,
            "strategy_decision_ts": self.strategy_decision_ts,
            "submission_ts": self.submission_ts,
            "exchange_arrival_ts": self.exchange_arrival_ts,
            "ack_ts": self.ack_ts,
            "fill_ts": self.fill_ts,
            "feed_latency_ms": self.feed_latency_ms,
            "compute_latency_ms": self.compute_latency_ms,
            "submission_latency_ms": self.submission_latency_ms,
            "ack_latency_ms": self.ack_latency_ms,
            "report_latency_ms": self.report_latency_ms,
            "total_latency_ms": self.total_latency_ms,
            "label": self.label,
        }


class LatencyModel:
    """Configurable latency simulator."""

    def __init__(self, config: Optional[dict] = None, seed: int = 42):
        self.config = config or {}
        self.seed = seed
        self.rng = random.Random(seed)
        # latency components in ms
        self.feed_model = self.config.get("feed_model", "FIXED")
        self.feed_fixed_ms = float(self.config.get("feed_fixed_ms", 5.0))
        self.feed_min_ms = float(self.config.get("feed_min_ms", 1.0))
        self.feed_max_ms = float(self.config.get("feed_max_ms", 10.0))
        self.compute_model = self.config.get("compute_model", "FIXED")
        self.compute_fixed_ms = float(self.config.get("compute_fixed_ms", 2.0))
        self.submission_model = self.config.get("submission_model", "FIXED")
        self.submission_fixed_ms = float(self.config.get("submission_fixed_ms", 3.0))
        self.ack_model = self.config.get("ack_model", "FIXED")
        self.ack_fixed_ms = float(self.config.get("ack_fixed_ms", 2.0))
        self.report_model = self.config.get("report_model", "FIXED")
        self.report_fixed_ms = float(self.config.get("report_fixed_ms", 1.0))
        self.historical_profiles: dict[str, list[float]] = self.config.get("historical_profiles", {}) or {}
        self.records: list[LatencyRecord] = []

    def _sample(self, model: str, fixed: float, min_v: float, max_v: float,
                profile_name: Optional[str] = None) -> float:
        if model == "FIXED":
            return fixed
        if model == "UNIFORM":
            return self.rng.uniform(min_v, max_v)
        if model == "NORMAL":
            mean = (min_v + max_v) / 2.0
            sd = (max_v - min_v) / 4.0
            return max(0.0, self.rng.gauss(mean, sd))
        if model == "EXPONENTIAL":
            lam = 1.0 / max(fixed, 1e-6)
            return self.rng.expovariate(lam)
        if model == "HISTORICAL" and profile_name and profile_name in self.historical_profiles:
            prof = self.historical_profiles[profile_name]
            if prof:
                return float(self.rng.choice(prof))
        return fixed

    def simulate(self, market_event_ts: str, base_ts_ms: int = 0) -> LatencyRecord:
        """Simulate a full latency chain from a market event timestamp."""
        feed = self._sample(self.feed_model, self.feed_fixed_ms, self.feed_min_ms, self.feed_max_ms, "feed")
        compute = self._sample(self.compute_model, self.compute_fixed_ms, self.compute_fixed_ms * 0.5, self.compute_fixed_ms * 2, "compute")
        submission = self._sample(self.submission_model, self.submission_fixed_ms, self.submission_fixed_ms * 0.5, self.submission_fixed_ms * 2, "submission")
        ack = self._sample(self.ack_model, self.ack_fixed_ms, self.ack_fixed_ms * 0.5, self.ack_fixed_ms * 2, "ack")
        report = self._sample(self.report_model, self.report_fixed_ms, self.report_fixed_ms * 0.5, self.report_fixed_ms * 2, "report")

        # build timestamps by adding ms
        def add_ms(ts: str, ms: float) -> str:
            try:
                s = ts.replace("Z", "+00:00")
                dt = __import__("datetime").datetime.fromisoformat(s)
                from datetime import timedelta
                dt2 = dt + timedelta(milliseconds=ms)
                return dt2.isoformat()
            except Exception:
                return ts

        decision_ts = add_ms(market_event_ts, feed + compute)
        submission_ts = add_ms(decision_ts, submission)
        arrival_ts = submission_ts  # exchange arrival = submission (simulated)
        ack_ts = add_ms(arrival_ts, ack)
        fill_ts = add_ms(ack_ts, report)

        rec = LatencyRecord(
            market_event_ts=market_event_ts,
            strategy_decision_ts=decision_ts,
            submission_ts=submission_ts,
            exchange_arrival_ts=arrival_ts,
            ack_ts=ack_ts,
            fill_ts=fill_ts,
            feed_latency_ms=round(feed, 2),
            compute_latency_ms=round(compute, 2),
            submission_latency_ms=round(submission, 2),
            ack_latency_ms=round(ack, 2),
            report_latency_ms=round(report, 2),
            total_latency_ms=round(feed + compute + submission + ack + report, 2),
            label="SIMULATED",
        )
        self.records.append(rec)
        return rec

    def stress_test(self, n: int = 100, scenario: str = "normal") -> dict:
        """Run a stress test scenario."""
        saved = self.config.copy() if self.config else {}
        if scenario == "high_latency":
            self.feed_fixed_ms *= 5
            self.submission_fixed_ms *= 5
            self.ack_fixed_ms *= 5
        elif scenario == "volatile":
            self.feed_model = "NORMAL"
            self.submission_model = "NORMAL"
        recs = []
        for i in range(n):
            r = self.simulate(f"2026-01-01T09:15:00+05:30")
            recs.append(r.total_latency_ms)
        # restore
        self.config = saved
        return {
            "scenario": scenario,
            "n": n,
            "mean_ms": round(sum(recs) / len(recs), 2) if recs else 0,
            "min_ms": round(min(recs), 2) if recs else 0,
            "max_ms": round(max(recs), 2) if recs else 0,
            "p95_ms": round(sorted(recs)[int(len(recs) * 0.95)] if recs else 0, 2),
            "label": "SIMULATED",
        }

    def to_dict(self) -> dict:
        return {
            "config": self.config,
            "records_count": len(self.records),
            "records": [r.to_dict() for r in self.records[-50:]],
        }
