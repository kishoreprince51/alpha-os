"""Alpha Strategy Intelligence — ML learning engine for Alpha OS.

Research layer only. It learns from historical market outcomes and strategy
performance; it never places orders, never changes risk limits and never
promotes a model. Every result is evidence for the owner-approval flow.

Modules:
  features      point-in-time research feature store
  validation    chronological / purged walk-forward splits
  models        baseline + optional model benchmark
  meta_labeling strategy meta-labelling (volatility-aware barriers)
  regime        market-regime detection
  registry      model-registry entry schema and drift helpers
"""
from __future__ import annotations

__all__ = [
    "features", "validation", "models", "meta_labeling", "regime", "registry",
]
__version__ = "1.0.0"
