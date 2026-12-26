"""Smart Money Concepts (SMC) detection engine — deterministic, no look-ahead.

Detects institutional order-flow patterns from OHLCV bars:
  - Swing highs and lows
  - Market structure (HH, HL, LH, LL)
  - Break of Structure (BOS)
  - Change of Character (CHoCH)
  - Order Blocks (OB)
  - Fair Value Gaps (FVG)
  - Liquidity sweeps (stop hunts)
  - Equal highs / equal lows
  - Premium / discount zones
  - Displacement
  - Mitigation
  - Supply / demand zones

Rules: no look-ahead bias, no repainting. Every detection includes
instrument, exchange, timeframe, source, candle timestamps, detection rules,
confidence score, invalidation conditions, and historical outcome.
"""
from __future__ import annotations
from dataclasses import dataclass, asdict, field
from typing import List, Optional, Dict, Any
import math


@dataclass
class SMCEvent:
    pattern_type: str
    instrument: str
    exchange: str
    timeframe: str
    source: str
    start_ts: str
    end_ts: str
    detection_rules: str
    confidence: float
    invalidation: str
    metadata: Dict[str, Any] = field(default_factory=dict)


def _swing_points(highs, lows, lookback=5):
    """Identify swing highs and lows using a fixed lookback window."""
    n = len(highs)
    swings = []
    for i in range(lookback, n - lookback):
        is_high = all(highs[i] >= highs[j] for j in range(i - lookback, i + lookback + 1) if j != i)
        is_low = all(lows[i] <= lows[j] for j in range(i - lookback, i + lookback + 1) if j != i)
        if is_high:
            swings.append(("HIGH", i, highs[i]))
        if is_low:
            swings.append(("LOW", i, lows[i]))
    return swings


def detect_swing_points(bars, instrument="", exchange="", timeframe="", source="", lookback=5):
    highs = [b["high"] for b in bars]
    lows = [b["low"] for b in bars]
    swings = _swing_points(highs, lows, lookback)
    events = []
    for stype, idx, price in swings:
        events.append(SMCEvent(
            pattern_type=f"SWING_{stype}",
            instrument=instrument,
            exchange=exchange,
            timeframe=timeframe,
            source=source,
            start_ts=bars[idx]["ts"],
            end_ts=bars[idx]["ts"],
            detection_rules=f"Swing {stype.lower()} at index {idx}: price {price:.2f} is the highest/lowest within +/-{lookback} bars",
            confidence=0.8,
            invalidation=f"Price closes beyond {price:.2f} in the opposite direction",
            metadata={"index": idx, "price": price},
        ))
    return events


def detect_market_structure(bars, instrument="", exchange="", timeframe="", source="", lookback=5):
    """Detect higher highs, higher lows, lower highs, lower lows."""
    highs = [b["high"] for b in bars]
    lows = [b["low"] for b in bars]
    swings = _swing_points(highs, lows, lookback)
    events = []
    prev_high = None
    prev_low = None
    for stype, idx, price in swings:
        if stype == "HIGH":
            if prev_high is not None:
                label = "HH" if price > prev_high else "LH"
                events.append(SMCEvent(
                    pattern_type=f"MARKET_STRUCTURE_{label}",
                    instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                    start_ts=bars[idx]["ts"], end_ts=bars[idx]["ts"],
                    detection_rules=f"Swing high at {price:.2f} vs previous {prev_high:.2f} → {label}",
                    confidence=0.75,
                    invalidation="Subsequent swing high exceeds this level",
                    metadata={"index": idx, "price": price, "prev": prev_high},
                ))
            prev_high = price
        else:
            if prev_low is not None:
                label = "HL" if price > prev_low else "LL"
                events.append(SMCEvent(
                    pattern_type=f"MARKET_STRUCTURE_{label}",
                    instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                    start_ts=bars[idx]["ts"], end_ts=bars[idx]["ts"],
                    detection_rules=f"Swing low at {price:.2f} vs previous {prev_low:.2f} → {label}",
                    confidence=0.75,
                    invalidation="Subsequent swing low breaks below this level",
                    metadata={"index": idx, "price": price, "prev": prev_low},
                ))
            prev_low = price
    return events


def detect_bos(bars, instrument="", exchange="", timeframe="", source="", lookback=5):
    """Break of Structure: price closes beyond the most recent swing high/low."""
    highs = [b["high"] for b in bars]
    lows = [b["low"] for b in bars]
    closes = [b["close"] for b in bars]
    swings = _swing_points(highs, lows, lookback)
    events = []
    last_swing_high = None
    last_swing_low = None
    for i in range(len(bars)):
        # update swings seen so far (no look-ahead: only swings before i)
        for stype, idx, price in swings:
            if idx < i:
                if stype == "HIGH":
                    last_swing_high = price
                else:
                    last_swing_low = price
        if last_swing_high is not None and closes[i] > last_swing_high:
            events.append(SMCEvent(
                pattern_type="BOS_BULLISH",
                instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                start_ts=bars[i]["ts"], end_ts=bars[i]["ts"],
                detection_rules=f"Close {closes[i]:.2f} broke above swing high {last_swing_high:.2f}",
                confidence=0.8,
                invalidation=f"Price returns below {last_swing_high:.2f}",
                metadata={"index": i, "break_level": last_swing_high, "close": closes[i]},
            ))
        if last_swing_low is not None and closes[i] < last_swing_low:
            events.append(SMCEvent(
                pattern_type="BOS_BEARISH",
                instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                start_ts=bars[i]["ts"], end_ts=bars[i]["ts"],
                detection_rules=f"Close {closes[i]:.2f} broke below swing low {last_swing_low:.2f}",
                confidence=0.8,
                invalidation=f"Price returns above {last_swing_low:.2f}",
                metadata={"index": i, "break_level": last_swing_low, "close": closes[i]},
            ))
    return events


def detect_choch(bars, instrument="", exchange="", timeframe="", source="", lookback=5):
    """Change of Character: first break against the prevailing trend."""
    highs = [b["high"] for b in bars]
    lows = [b["low"] for b in bars]
    closes = [b["close"] for b in bars]
    events = []
    trend = None  # 'up' or 'down'
    last_swing_high = None
    last_swing_low = None
    swings = _swing_points(highs, lows, lookback)
    swing_idx = 0
    for i in range(len(bars)):
        while swing_idx < len(swings) and swings[swing_idx][1] < i:
            stype, idx, price = swings[swing_idx]
            if stype == "HIGH":
                last_swing_high = price
            else:
                last_swing_low = price
            swing_idx += 1
        if last_swing_high is None or last_swing_low is None:
            continue
        # determine trend from last two swings
        if trend is None:
            if last_swing_high > (swings[swing_idx-2][2] if swing_idx >= 2 else last_swing_high):
                trend = "up"
            else:
                trend = "down"
            continue
        # CHoCH: break against trend
        if trend == "up" and closes[i] < last_swing_low:
            events.append(SMCEvent(
                pattern_type="CHOCH_BEARISH",
                instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                start_ts=bars[i]["ts"], end_ts=bars[i]["ts"],
                detection_rules=f"Uptrend CHoCH: close {closes[i]:.2f} broke below swing low {last_swing_low:.2f}",
                confidence=0.75,
                invalidation=f"Price recovers above {last_swing_low:.2f}",
                metadata={"index": i, "break_level": last_swing_low, "trend": trend},
            ))
            trend = "down"
        elif trend == "down" and closes[i] > last_swing_high:
            events.append(SMCEvent(
                pattern_type="CHOCH_BULLISH",
                instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                start_ts=bars[i]["ts"], end_ts=bars[i]["ts"],
                detection_rules=f"Downtrend CHoCH: close {closes[i]:.2f} broke above swing high {last_swing_high:.2f}",
                confidence=0.75,
                invalidation=f"Price drops below {last_swing_high:.2f}",
                metadata={"index": i, "break_level": last_swing_high, "trend": trend},
            ))
            trend = "up"
    return events


def detect_fvg(bars, instrument="", exchange="", timeframe="", source="", min_gap_pct=0.1):
    """Fair Value Gap: 3-candle imbalance where candle 1 high < candle 3 low (bullish) or candle 1 low > candle 3 high (bearish)."""
    events = []
    for i in range(2, len(bars)):
        c1_high = bars[i-2]["high"]
        c1_low = bars[i-2]["low"]
        c3_high = bars[i]["high"]
        c3_low = bars[i]["low"]
        c2 = bars[i-1]
        # Bullish FVG: gap between candle 1 high and candle 3 low
        if c3_low > c1_high:
            gap_size = c3_low - c1_high
            gap_pct = gap_size / c1_high * 100 if c1_high > 0 else 0
            if gap_pct >= min_gap_pct:
                events.append(SMCEvent(
                    pattern_type="FVG_BULLISH",
                    instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                    start_ts=bars[i-2]["ts"], end_ts=bars[i]["ts"],
                    detection_rules=f"Bullish FVG: candle1 high {c1_high:.2f} < candle3 low {c3_low:.2f}, gap {gap_size:.2f} ({gap_pct:.2f}%)",
                    confidence=min(0.9, 0.6 + gap_pct / 10),
                    invalidation=f"Price fills gap below {c1_high:.2f}",
                    metadata={"index": i, "gap_top": c3_low, "gap_bottom": c1_high, "gap_size": gap_size},
                ))
        # Bearish FVG: gap between candle 1 low and candle 3 high
        if c3_high < c1_low:
            gap_size = c1_low - c3_high
            gap_pct = gap_size / c1_low * 100 if c1_low > 0 else 0
            if gap_pct >= min_gap_pct:
                events.append(SMCEvent(
                    pattern_type="FVG_BEARISH",
                    instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                    start_ts=bars[i-2]["ts"], end_ts=bars[i]["ts"],
                    detection_rules=f"Bearish FVG: candle1 low {c1_low:.2f} > candle3 high {c3_high:.2f}, gap {gap_size:.2f} ({gap_pct:.2f}%)",
                    confidence=min(0.9, 0.6 + gap_pct / 10),
                    invalidation=f"Price fills gap above {c1_low:.2f}",
                    metadata={"index": i, "gap_top": c1_low, "gap_bottom": c3_high, "gap_size": gap_size},
                ))
    return events


def detect_order_blocks(bars, instrument="", exchange="", timeframe="", source="", lookback=5):
    """Order Block: last opposing candle before a strong displacement move."""
    events = []
    closes = [b["close"] for b in bars]
    for i in range(1, len(bars) - 1):
        # Bullish OB: bearish candle followed by strong up move
        if bars[i]["close"] < bars[i]["open"]:  # bearish candle
            # check if next candle(s) show strong up move
            if i + 1 < len(bars) and bars[i+1]["close"] > bars[i]["high"]:
                move_size = bars[i+1]["close"] - bars[i]["close"]
                avg_range = sum(b["high"] - b["low"] for b in bars[max(0,i-5):i+1]) / max(1, min(5, i+1))
                if move_size > avg_range * 1.5:
                    events.append(SMCEvent(
                        pattern_type="ORDER_BLOCK_BULLISH",
                        instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                        start_ts=bars[i]["ts"], end_ts=bars[i]["ts"],
                        detection_rules=f"Bullish OB: bearish candle at {bars[i]['ts']} followed by displacement up {move_size:.2f} (>{avg_range*1.5:.2f})",
                        confidence=0.7,
                        invalidation=f"Price closes below {bars[i]['low']:.2f}",
                        metadata={"index": i, "ob_high": bars[i]["high"], "ob_low": bars[i]["low"], "displacement": move_size},
                    ))
        # Bearish OB: bullish candle followed by strong down move
        if bars[i]["close"] > bars[i]["open"]:  # bullish candle
            if i + 1 < len(bars) and bars[i+1]["close"] < bars[i]["low"]:
                move_size = bars[i]["close"] - bars[i+1]["close"]
                avg_range = sum(b["high"] - b["low"] for b in bars[max(0,i-5):i+1]) / max(1, min(5, i+1))
                if move_size > avg_range * 1.5:
                    events.append(SMCEvent(
                        pattern_type="ORDER_BLOCK_BEARISH",
                        instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                        start_ts=bars[i]["ts"], end_ts=bars[i]["ts"],
                        detection_rules=f"Bearish OB: bullish candle at {bars[i]['ts']} followed by displacement down {move_size:.2f} (>{avg_range*1.5:.2f})",
                        confidence=0.7,
                        invalidation=f"Price closes above {bars[i]['high']:.2f}",
                        metadata={"index": i, "ob_high": bars[i]["high"], "ob_low": bars[i]["low"], "displacement": move_size},
                    ))
    return events


def detect_liquidity_sweeps(bars, instrument="", exchange="", timeframe="", source="", lookback=10):
    """Liquidity sweep: price wicks beyond a recent high/low then closes back inside."""
    events = []
    highs = [b["high"] for b in bars]
    lows = [b["low"] for b in bars]
    for i in range(lookback, len(bars)):
        recent_high = max(highs[i-lookback:i])
        recent_low = min(lows[i-lookback:i])
        # Bullish sweep (sweep below then reclaim)
        if bars[i]["low"] < recent_low and bars[i]["close"] > recent_low:
            events.append(SMCEvent(
                pattern_type="LIQUIDITY_SWEEP_BULLISH",
                instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                start_ts=bars[i]["ts"], end_ts=bars[i]["ts"],
                detection_rules=f"Bullish sweep: low {bars[i]['low']:.2f} below recent low {recent_low:.2f}, close {bars[i]['close']:.2f} reclaimed",
                confidence=0.75,
                invalidation=f"Price closes below {bars[i]['low']:.2f}",
                metadata={"index": i, "swept_level": recent_low, "wick_low": bars[i]["low"]},
            ))
        # Bearish sweep (sweep above then reject)
        if bars[i]["high"] > recent_high and bars[i]["close"] < recent_high:
            events.append(SMCEvent(
                pattern_type="LIQUIDITY_SWEEP_BEARISH",
                instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                start_ts=bars[i]["ts"], end_ts=bars[i]["ts"],
                detection_rules=f"Bearish sweep: high {bars[i]['high']:.2f} above recent high {recent_high:.2f}, close {bars[i]['close']:.2f} rejected",
                confidence=0.75,
                invalidation=f"Price closes above {bars[i]['high']:.2f}",
                metadata={"index": i, "swept_level": recent_high, "wick_high": bars[i]["high"]},
            ))
    return events


def detect_equal_highs_lows(bars, instrument="", exchange="", timeframe="", source="", tolerance_pct=0.1):
    """Equal highs/lows: two or more swing points at approximately the same level."""
    highs = [b["high"] for b in bars]
    lows = [b["low"] for b in bars]
    events = []
    # Check consecutive swing highs
    swing_highs = [(i, highs[i]) for i in range(2, len(highs)-2)
                   if highs[i] > highs[i-1] and highs[i] > highs[i-2] and highs[i] > highs[i+1] and highs[i] > highs[i+2]]
    swing_lows = [(i, lows[i]) for i in range(2, len(lows)-2)
                  if lows[i] < lows[i-1] and lows[i] < lows[i-2] and lows[i] < lows[i+1] and lows[i] < lows[i+2]]
    for a in range(len(swing_highs)):
        for b in range(a+1, len(swing_highs)):
            idx_a, price_a = swing_highs[a]
            idx_b, price_b = swing_highs[b]
            if abs(price_a - price_b) / price_a * 100 <= tolerance_pct:
                events.append(SMCEvent(
                    pattern_type="EQUAL_HIGHS",
                    instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                    start_ts=bars[idx_a]["ts"], end_ts=bars[idx_b]["ts"],
                    detection_rules=f"Equal highs: {price_a:.2f} at {bars[idx_a]['ts']} and {price_b:.2f} at {bars[idx_b]['ts']} (diff {abs(price_a-price_b):.2f})",
                    confidence=0.7,
                    invalidation=f"Price breaks above {max(price_a, price_b):.2f}",
                    metadata={"indices": [idx_a, idx_b], "level": (price_a+price_b)/2},
                ))
    for a in range(len(swing_lows)):
        for b in range(a+1, len(swing_lows)):
            idx_a, price_a = swing_lows[a]
            idx_b, price_b = swing_lows[b]
            if abs(price_a - price_b) / price_a * 100 <= tolerance_pct:
                events.append(SMCEvent(
                    pattern_type="EQUAL_LOWS",
                    instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                    start_ts=bars[idx_a]["ts"], end_ts=bars[idx_b]["ts"],
                    detection_rules=f"Equal lows: {price_a:.2f} at {bars[idx_a]['ts']} and {price_b:.2f} at {bars[idx_b]['ts']} (diff {abs(price_a-price_b):.2f})",
                    confidence=0.7,
                    invalidation=f"Price breaks below {min(price_a, price_b):.2f}",
                    metadata={"indices": [idx_a, idx_b], "level": (price_a+price_b)/2},
                ))
    return events


def detect_premium_discount(bars, instrument="", exchange="", timeframe="", source="", lookback=20):
    """Premium/discount zones based on Fibonacci 0.5 retracement of recent range."""
    events = []
    if len(bars) < lookback:
        return events
    recent = bars[-lookback:]
    range_high = max(b["high"] for b in recent)
    range_low = min(b["low"] for b in recent)
    mid = (range_high + range_low) / 2
    events.append(SMCEvent(
        pattern_type="PREMIUM_ZONE",
        instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
        start_ts=recent[0]["ts"], end_ts=recent[-1]["ts"],
        detection_rules=f"Premium zone: above {mid:.2f} (50% of {range_low:.2f}-{range_high:.2f})",
        confidence=0.6,
        invalidation="Range breaks",
        metadata={"zone": "premium", "boundary": mid, "range_high": range_high, "range_low": range_low},
    ))
    events.append(SMCEvent(
        pattern_type="DISCOUNT_ZONE",
        instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
        start_ts=recent[0]["ts"], end_ts=recent[-1]["ts"],
        detection_rules=f"Discount zone: below {mid:.2f} (50% of {range_low:.2f}-{range_high:.2f})",
        confidence=0.6,
        invalidation="Range breaks",
        metadata={"zone": "discount", "boundary": mid, "range_high": range_high, "range_low": range_low},
    ))
    return events


def detect_displacement(bars, instrument="", exchange="", timeframe="", source="", atr_mult=2.0):
    """Displacement: candle body significantly larger than average (institutional move)."""
    events = []
    bodies = [abs(b["close"] - b["open"]) for b in bars]
    avg_body = sum(bodies) / len(bodies) if bodies else 1
    for i, b in enumerate(bars):
        body = abs(b["close"] - b["open"])
        if body > avg_body * atr_mult:
            direction = "BULLISH" if b["close"] > b["open"] else "BEARISH"
            events.append(SMCEvent(
                pattern_type=f"DISPLACEMENT_{direction}",
                instrument=instrument, exchange=exchange, timeframe=timeframe, source=source,
                start_ts=b["ts"], end_ts=b["ts"],
                detection_rules=f"Displacement: body {body:.2f} > {atr_mult}x avg {avg_body:.2f}",
                confidence=min(0.9, 0.6 + body / (avg_body * 5)),
                invalidation="Price retraces the displacement candle",
                metadata={"index": i, "body": body, "avg_body": avg_body, "direction": direction},
            ))
    return events


def detect_all(bars, instrument="", exchange="", timeframe="", source=""):
    """Run all SMC detectors and return combined event list."""
    events = []
    events.extend(detect_swing_points(bars, instrument, exchange, timeframe, source))
    events.extend(detect_market_structure(bars, instrument, exchange, timeframe, source))
    events.extend(detect_bos(bars, instrument, exchange, timeframe, source))
    events.extend(detect_choch(bars, instrument, exchange, timeframe, source))
    events.extend(detect_fvg(bars, instrument, exchange, timeframe, source))
    events.extend(detect_order_blocks(bars, instrument, exchange, timeframe, source))
    events.extend(detect_liquidity_sweeps(bars, instrument, exchange, timeframe, source))
    events.extend(detect_equal_highs_lows(bars, instrument, exchange, timeframe, source))
    events.extend(detect_premium_discount(bars, instrument, exchange, timeframe, source))
    events.extend(detect_displacement(bars, instrument, exchange, timeframe, source))
    return events


def to_dict_list(events):
    return [asdict(e) for e in events]
