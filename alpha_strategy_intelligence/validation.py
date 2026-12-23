"""Chronological, purged validation splits.

Never shuffles. Supports expanding and rolling walk-forward with an embargo
(purge gap) between train and test so overlapping label horizons cannot leak.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Iterator

import numpy as np


def _ts(v: Any) -> float:
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return 0.0


def purged_walk_forward(times: list[Any], n_folds: int = 5, embargo: float = 0.0,
                        mode: str = "expanding", window: int | None = None
                        ) -> Iterator[tuple[np.ndarray, np.ndarray]]:
    """Yield (train_idx, test_idx) arrays.

    times    chronological timestamps (sorted or sortable)
    embargo  seconds between last train timestamp and first test timestamp
    mode     'expanding' (all past) or 'rolling' (last `window` rows)
    """
    n = len(times)
    if n < 3:
        return
    t = np.asarray([_ts(x) for x in times], dtype=float)
    order = np.argsort(t, kind="stable")
    # Fold boundaries on the chronology, never random.
    size = max(1, n // (n_folds + 1))
    for k in range(1, n_folds + 1):
        cut_i = min(n, size * (k + 1))
        if cut_i >= n:
            break
        cut_t = t[order[cut_i]]
        train_mask = t < (cut_t - embargo)
        test_mask = (t >= cut_t) & (np.arange(n) < cut_i + size)
        train_idx = order[train_mask[order]]
        test_idx = order[test_mask[order]] if False else np.asarray(
            [i for i in order[cut_i:min(n, cut_i + size)]], dtype=int)
        if len(train_idx) < 5 or len(test_idx) < 1:
            continue
        if mode == "rolling" and window:
            train_idx = train_idx[-window:]
        yield train_idx, test_idx


def holdout_split(times: list[Any], train_frac: float = 0.7) -> tuple[np.ndarray, np.ndarray]:
    """Single chronological holdout with no shuffle."""
    n = len(times)
    t = np.asarray([_ts(x) for x in times])
    order = np.argsort(t, kind="stable")
    k = max(1, int(n * train_frac))
    return order[:k], order[k:]
