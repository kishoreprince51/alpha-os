"""Alpha Indicator Intelligence — catalog and validation for chart indicators.

Chart-only indicators are kept separate from executable strategies. A visual
marker is never treated as an order. This package validates numerical behavior
and output alignment; it does not run strategies or place orders.
"""
from __future__ import annotations

__all__ = ["catalog", "validate"]
__version__ = "1.0.0"
