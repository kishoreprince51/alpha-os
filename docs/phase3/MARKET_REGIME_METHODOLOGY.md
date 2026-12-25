# Market Regime Methodology — Alpha OS Phase 3

**Components:** `src/components/alpha/intelligence.tsx` (RegimeMonitor), `src/components/alpha/market-intelligence.tsx`
**API:** `/api/regime`, `/api/market-intelligence`
**Engine:** `regime.classify`, `market.intel`
**Last updated:** December 25, 2026

---

## 1. Regime Classification

### 1.1 Regime Types

| Regime | Description | Strategy Fit |
|---|---|---|
| STRONG_UPTREND | Strong bullish trend with high momentum | Trend-following favored |
| WEAK_UPTREND | Mild bullish trend, low momentum | Cautious trend-following |
| SIDEWAYS | Range-bound, no clear direction | Mean-reversion favored |
| WEAK_DOWNTREND | Mild bearish trend | Cautious shorting |
| STRONG_DOWNTREND | Strong bearish trend | Shorting favored |
| HIGH_VOLATILITY | Elevated volatility regardless of direction | Reduce position sizes |
| LOW_VOLATILITY | Compressed volatility | Potential breakout setup |

### 1.2 Volatility States

| State | VIX Range (approximate) | Description |
|---|---|---|
| LOW | VIX < 12 | Compressed volatility |
| NORMAL | 12 ≤ VIX < 20 | Normal volatility |
| ELEVATED | 20 ≤ VIX < 30 | Elevated volatility |
| HIGH | VIX ≥ 30 | High volatility (crisis) |

---

## 2. Classification Inputs

### 2.1 Primary Inputs

| Input | Source | Description |
|---|---|---|
| NIFTY 50 close | PriceBar store | Benchmark index close |
| NIFTY 60-day return | Calculated | 60-day percentage return |
| EMA separation | Calculated | (EMA20 - EMA50) / EMA50 × 100 |
| India VIX | PriceBar store or external | Volatility index level |
| VIX percentile | Calculated | VIX position in 252-day distribution |

### 2.2 Secondary Inputs (Market Intelligence)

| Input | Source | Description |
|---|---|---|
| Market breadth | Calculated | Advancers/decliners ratio |
| % above 20-SMA | Calculated | Percentage of stocks above 20-day SMA |
| % above long SMA | Calculated | Percentage of stocks above 50/200-day SMA |
| A/D ratio | Calculated | Advance/decline ratio |
| New highs/lows | Calculated | 52-week and 20-day highs/lows count |
| Volume participation | Calculated | Average volume ratio |
| Sector rotation | Calculated | Sector relative strength ranking |

---

## 3. Classification Rules

### 3.1 Trend Classification

```
IF 60d_return > 10% AND EMA_separation > 2%:
    → STRONG_UPTREND
ELIF 60d_return > 3% AND EMA_separation > 0.5%:
    → WEAK_UPTREND
ELIF 60d_return < -10% AND EMA_separation < -2%:
    → STRONG_DOWNTREND
ELIF 60d_return < -3% AND EMA_separation < -0.5%:
    → WEAK_DOWNTREND
ELSE:
    → SIDEWAYS
```

### 3.2 Volatility Override

```
IF VIX_percentile > 90:
    → HIGH_VOLATILITY (overrides trend)
ELIF VIX_percentile < 10:
    → LOW_VOLATILITY (overrides trend)
```

### 3.3 Confidence Score

- **Basis:** Heuristic (not a statistical probability)
- **Range:** 0-100
- **Factors:** Trend strength, volatility level, breadth consistency
- **Interpretation:** Higher confidence = more consistent signals across inputs
- **Disclaimer:** "Heuristic, not a probability" — displayed in UI

---

## 4. Methodology Transparency

### 4.1 Displayed in UI

The Market Intelligence Centre displays:
- Current regime classification
- Volatility state
- Confidence score (with "heuristic, not a probability" disclaimer)
- All input values (NIFTY close, 60d return, VIX, EMA separation)
- Classification reasons (auditable bullet points)
- Methodology inputs list
- Methodology rules list
- Model description
- Confidence basis explanation
- Timestamp of classification
- As-of bar date

### 4.2 Historical Validation

Descriptive (not predictive) historical check:
- **Method:** For each past bar (up to N points), classify regime and measure 5-day forward return
- **Metrics per regime:** Sample count, mean forward return, % positive
- **Disclaimer:** "Descriptive historical check" — not a prediction
- **Minimum data:** Requires sufficient historical bars

---

## 5. Strategy-Family Fit

### 5.1 Regime → Strategy Mapping

| Regime | Favored Strategies | Caution | Avoided |
|---|---|---|---|
| STRONG_UPTREND | Trend-following, Momentum | — | Mean-reversion |
| WEAK_UPTREND | — | Trend-following | Aggressive momentum |
| SIDEWAYS | Mean-reversion, Range | — | Trend-following |
| WEAK_DOWNTREND | — | Shorting | Long positions |
| STRONG_DOWNTREND | Shorting, Hedging | — | Long positions |
| HIGH_VOLATILITY | — | All strategies | Large positions |
| LOW_VOLATILITY | Breakout, Straddle | — | — |

### 5.2 Display

Strategy-family fit is displayed as badges with color coding:
- Green: FAVORED
- Amber: CAUTION
- Red: AVOIDED

---

## 6. Heatmaps

### 6.1 Available Heatmaps

| Heatmap | Component | Data Source | Status |
|---|---|---|---|
| Sector heatmap | MarketIntelligence | Sector metrics | VERIFIED |
| Stock performance heatmap | Market Lab | Stock returns | VERIFIED |
| Index heatmap | Market Lab | Index returns | VERIFIED |
| Sector bubble map | Market Lab | Sector aggregates | VERIFIED |
| Volume activity heatmap | Market Lab (partial) | Volume ratios | PARTIAL |

### 6.2 Heatmap Color Scale

- Green: Positive returns (intensity by magnitude)
- Red: Negative returns (intensity by magnitude)
- Gray: No data or zero change
- Intensity capped at ±18% for readability

---

## 7. Known Limitations

1. Regime classification is heuristic, not ML-based
2. No real-time regime updates (batch classification)
3. VIX data may be delayed or unavailable
4. Historical validation is descriptive, not predictive
5. Strategy-family fit is rule-based, not backtested
6. No regime transition probability modeling
7. Single-index (NIFTY) regime may not represent full market
8. No multi-timeframe regime (daily only)