# Indicator Validation Report — QuantDinger Indicators

Audit date: 2026-12-18.

## Actual checks run in this audit

- Source files parsed: 444.
- Python syntax (`ast.parse`) valid: 444 / 444.
- Chart-only verification (no order/submit/buy/sell calls in source): 444 / 444.
- Named outputs extracted from catalog detail/source: 444 / 444.
- Inputs extracted: 444 / 444.
- Indicators calculated in Alpha OS: 0 (QD set). Validated on Indian data: 0. Chart-rendered: 0. Agent-accessible: 0.
- Test status for all indicators: `NOT_TESTED`.

## Per-indicator validation state

| ID | Indicator | Category | Syntax check | Chart-only | Alpha OS test | Presence |
|---|---|---|---|---|---|---|
| 001 | Adaptive SuperTrend | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 002 | Pivot Break Monitor | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 003 | Directional Strength | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 004 | Wave Oscillator | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 005 | Zero-Lag Regression Average | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 006 | High-Low Trend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 007 | Forecast Oscillator | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 008 | Trend Magic | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 009 | Trend Regularity Average | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 010 | Pivot Support Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 011 | Sentiment Balance | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 012 | Scalping Momentum | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 013 | Laguerre Momentum | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 014 | Adaptive Convergence | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 015 | Bull Bear Power | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 016 | Alpha Trend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 017 | CCI SuperTrend | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 018 | Follow Line | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 019 | Donchian Trend Ribbon | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 020 | Bollinger Stochastic Extreme | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 021 | CCI Stochastic | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 022 | Envelope RSI Signals | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 023 | Half Trend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 024 | Mavilim Weighted Trend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 025 | Inverse Fisher Combo | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 026 | Converging Average | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 027 | Trailing Reverse | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 028 | Normalized QQE | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 029 | QQE | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 030 | Candlestick Reversal | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 031 | CBC Flip | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 032 | Double MACD | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 033 | Follow Line Classic | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 034 | OTT Bands | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 035 | Parabolic SAR | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 036 | Signal Moving Average | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 037 | ST0P | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 038 | Schaff Trend Cycle | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 039 | Stochastic Momentum Index | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 040 | Ichimoku Oscillator | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 041 | Ideal Bands Trend | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 042 | MACD Divergence | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 043 | SAR EMA MACD | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 044 | MA Ribbon Bar | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 045 | Moving Average Ribbon | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 046 | Optimized Trend Oscillator | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 047 | Optimized Trend Tracker | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 048 | Pivot SuperTrend | Structure & levels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 049 | RSI T3 PMax | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 050 | Profit Maximizer | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 051 | Rank Correlation Trio | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 052 | Trader Pressure Index | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 053 | Stochastic Optimized Trend Tracker | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 054 | SuperTrend Channels | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 055 | Wick-Aware SuperTrend | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 056 | Swing Signals | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 057 | Tillson T3 | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 058 | Trend Following Averages | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 059 | Squeeze Pro | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 060 | Turtle Trade Channels | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 061 | Twin Range Filter | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 062 | Weis Wave Volume | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 063 | Bollinger Awesome | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 064 | Exhaustion Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 065 | QQE MOD | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 066 | EMA Clouds | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 067 | Volume Flow | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 068 | RS Support and Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 069 | Cyclic RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 070 | Volume Divergence | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 071 | Volume-Supported Regression Trend | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 072 | Volume-Accelerated Energy Ratio | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 073 | MACD ReLoaded | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 074 | OBV MACD | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 075 | RSI Supply and Demand | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 076 | Double EMA Pullback | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 077 | ATR Stop Loss Finder | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 078 | Multi-Length RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 079 | SuperTrend Oscillator | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 080 | Reversal | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 081 | Consolidation Zones Live | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 082 | Extrapolated Pivot Connector | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 083 | Triangular Momentum Divergence | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 084 | Zero-Lag MA Trend Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 085 | Ladder ATR SuperTrend | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 086 | Trend Type Regime | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 087 | Trendlines with Breaks | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 088 | RSI Divergences | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 089 | Range Detector | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 090 | Dynamic Support and Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 091 | Market Trend Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 092 | Evasive SuperTrend | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 093 | Range Breakout | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 094 | Trend Impulse Channels | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 095 | Pivot Trailing Extremes | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 096 | Hull Butterfly Oscillator | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 097 | Liquidity Grabs | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 098 | LOWESS Gaussian Trend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 099 | Neighbor-Smooth Trend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 100 | Colored TMA Signals | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 101 | Chaikin-Fisher Reversal | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 102 | ML Momentum Index | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 103 | Two-Pole Oscillator | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 104 | Open-Close Cross NRP | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 105 | AI Trend Navigator | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 106 | Volume Heatmap Divergence | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 107 | Nadaraya Bollinger Bands | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 108 | Implied Fair Value Gap | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 109 | Dated Horizontal Ray | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 110 | Position Size Planner | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 111 | Horns Pattern | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 112 | ATR Risk Bands | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 113 | EMA Trade Plan | Risk & planning | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 114 | Fisher RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 115 | EMA Target Map | Risk & planning | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 116 | Kalman Trend Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 117 | Market Structure Trailing Stop | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 118 | Zig Zag Channels | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 119 | MACD Support Resistance | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 120 | MTF Support Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 121 | Cup Finder | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 122 | Pivot Structure Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 123 | Momentum ZigZag | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 124 | Multi Divergence Counter | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 125 | kNN Market Classifier | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 126 | Regression Oscillator | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 127 | Cipher A Signals | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 128 | SwingArm Fibonacci Trail | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 129 | Reversal Phases | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 130 | Grid Bot Simulator | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 131 | FVG Positioning Average | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 132 | Z-Score Range Breakout | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 133 | Trend Lines | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 134 | Order Flow Strength | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 135 | Institutional Sweep | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 136 | Volume-Trend Order Blocks | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 137 | Liquidity Spectrum | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 138 | Extreme Trend Reversal | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 139 | Auto Fib Retracement | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 140 | High-Volume Support Resistance | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 141 | Fibonacci Price Action | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 142 | Fibonacci Trend | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 143 | Real-Time Fibonacci Ranges | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 144 | Order Block Finder | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 145 | Higher-Timeframe Fibonacci Levels | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 146 | Deviation Trend Profile | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 147 | Liquidation Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 148 | Experimental Order Blocks | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 149 | Volumatic VIDYA | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 150 | Consolidation Range Signals | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 151 | Order Block Detector | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 152 | Market Structure with Inducements and Sweeps | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 153 | Volume Order Blocks | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 154 | Trading ABC | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 155 | Volume Sentiment Breakout Channels | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 156 | Support Resistance with Candle Patterns | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 157 | Liquidity Grab Zones | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 158 | Liquidity Thermal Map | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 159 | Reversal Trap Probability Bands | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 160 | Fractal FVG Order Blocks | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 161 | Trend Direction Helper | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 162 | Auto Structure Fibonacci | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 163 | Comprehensive Trading Toolkit | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 164 | Trend Pressure | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 165 | Double Order Block Confirmation | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 166 | Percent Reversal ZigZag | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 167 | Strong Contrarian Zones | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 168 | Pivot Consolidation Zone | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 169 | Buy/Sell Volume Totals | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 170 | Buying and Selling Volume | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 171 | First Red / Green Day | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 172 | Delta Volume Candles | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 173 | Laguerre RSI v4 | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 174 | Machine Learning Moving Average | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 175 | Volume Delta | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 176 | Volume Suite | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 177 | Volume SuperTrend AI | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 178 | EMA Pullback with MTF SuperTrend | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 179 | Three-Way Bollinger Trend | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 180 | Three Candle War | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 181 | Adaptive Hull Moving Average | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 182 | Swing Trailing System | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 183 | Adaptive Decycler Supertrend | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 184 | Adaptive Ehlers Percentile | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 185 | Adaptive MACD | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 186 | Adaptive Pivot Trend Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 187 | Adaptive Trend Flow | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 188 | Average Daily Range Percent | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 189 | ADX and DI | Other studies | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 190 | ADX Directional Regime | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 191 | AI Moving Average Expo | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 192 | AI Trend Navigator | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 193 | Algo Market Structure | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 194 | AlphaTrend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 195 | Angle Attack Follow Line | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 196 | Apex Algo Engine | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 197 | Aroon Trend Trail | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 198 | ATR Bands | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 199 | ATR Fibonacci Trend Envelopes | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 200 | ATR Percentile Bands | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 201 | ATR Stop Loss Finder | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 202 | ATR Trailing Stoploss | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 203 | Auto Fib Retracement Alerts | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 204 | Auto Structure Fibonacci | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 205 | Auto Trend Channels | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 206 | Auto Trend Lines Signals Supertrend | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 207 | Auto Wolfe Waves | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 208 | Best SuperTrend CCI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 209 | Best S/R Candlestick Patterns | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 210 | AutoTrail | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 211 | MTF Multi-MA | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 212 | SuperScript | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 213 | Banker Fund Flow | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 214 | Bollinger Breakout Oscillator | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 215 | Boom Hunter Pro | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 216 | Breakout Volume Delta | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 217 | Trader XO Macro Trend Scanner | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 218 | Bull Bear Power Trend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 219 | Bull Market Support Band | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 220 | Buy Sell Signal | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 221 | Buy/Sell Volume Totals for Period | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 222 | Adaptive Market Intelligence Engine | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 223 | Buying Selling Volume | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 224 | Candle Range | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 225 | Candlestick Reversal System | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 226 | Candlestick Structure | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 227 | CBC Flip | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 228 | First Red / Green Day | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 229 | CCI Stochastic | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 230 | CDC ActionZone | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 231 | Chaikin Fisher Divergence | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 232 | CISD Delivery State | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 233 | Ultimate MACD MTF | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 234 | Ultimate MA MTF | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 235 | Colored TMA Trend Signals | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 236 | Coppock Curve Multi Filter | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 237 | Cumulative Delta Volume | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 238 | CVD Candles | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 239 | Delta Reaction Zones | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 240 | Different RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 241 | Directional Kernel Filter | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 242 | Dual-Phase Reversal | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 243 | Dynamic Grid | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 244 | Dynamic Supply and Demand | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 245 | Easy Entry / Exit Trend Colors | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 246 | EMA 9/21 Target Price | Risk & planning | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 247 | Envelope RSI Buy / Sell | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 248 | EWMAC Trend Signals | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 249 | Fair Value Bands | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 250 | Fibonacci Entry Bands | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 251 | Fibonacci Levels MTF | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 252 | Fibonacci Ranges Real-Time | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 253 | Fibonacci S/R Trendline | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 254 | Fibonacci Time-Price Zones | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 255 | Fisher Williams %R Divergence | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 256 | FVG Instantaneous Mitigation | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 257 | Gaussian Channel | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 258 | Heikin Ashi RSI Oscillator | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 259 | High-Low Optimized Trend Tracker | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 260 | Higher Timeframe High-Low | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 261 | HTF Candle Profile | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 262 | HTF Reversal Divergences | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 263 | Hull Suite | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 264 | HyperTrend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 265 | Impulse Retention Map | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 266 | Internal Candle Strength | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 267 | Intraday Buy Sell | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 268 | Intraday Volume Swings | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 269 | ITG Scalper | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 270 | Exhaustion Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 271 | Leviathan Liquidity Sniper | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 272 | StochSlow Tiered Cross | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 273 | Linear Regression Candles | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 274 | Linear Regression Channel | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 275 | Linear Regression Plus | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 276 | Liquidity Sweep Filter | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 277 | Logarithmic Regression Channel Trend | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 278 | Logistic Oscillator Suite | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 279 | MA Sabres | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 280 | MACD Price Forecasting | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 281 | MACD Divergences | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 282 | MACD RSI Overlay | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 283 | Machine Learning Adaptive SuperTrend | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 284 | kNN Market Classifier | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 285 | Logistic Regression Classifier | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 286 | Machine Learning Momentum Index | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 287 | ML Price Target Prediction | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 288 | Machine Learning RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 289 | MAD Adaptive Trend Score | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 290 | Madrid MA Ribbon Bar | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 291 | Market Shift Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 292 | Market Structure Breakers | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 293 | Market Structure Confluence | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 294 | Market Structure Trailing Stop | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 295 | Market Structure Incremental Trailing Stop | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 296 | Market Structure Trend Targets | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 297 | Market Structure with Inducements and Sweeps | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 298 | Market Trend Levels Detector | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 299 | MavilimW | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 300 | Mean Reversion Channel | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 301 | MESA Phase-Adaptive Band Trend | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 302 | EMA Cross Trend Channel | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 303 | Modern Squeeze Momentum | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 304 | Momentum Acceleration | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 305 | Momentum ZigZag | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 306 | Momentum Ghost Machine | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 307 | Momentum Shift | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 308 | Momentum Trade Planner | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 309 | MOST on RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 310 | Moving Average Converging | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 311 | MTF Trend Dashboard | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 312 | Multi-Timeframe Support and Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 313 | Multiple Divergences | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 314 | Multitimeframe Fair Value Gap | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 315 | Nadaraya-Watson Regression Liquidity | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 316 | Normalized QQE | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 317 | OBV MACD | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 318 | Open-Close Cross Alerts | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 319 | Optimized Trend Tracker Bands | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 320 | Optimized Trend Tracker Oscillator | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 321 | Optimized Trend Tracker | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 322 | Opening Range Breakout Algo | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 323 | Order Block Detector | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 324 | Order Block Finder Experimental | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 325 | Order Block Finder Channels | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 326 | Order Flow VWAP Deviation | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 327 | Fractal Orderblocks | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 328 | Parabolic RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 329 | SAR EMA MACD Signals | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 330 | Parabolic SAR | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 331 | Periodic Linear Regressions | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 332 | Pivot Trailing Extrema | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 333 | Pivot Consolidation Zone | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 334 | Pivot High/Low Analysis and Forecast | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 335 | Pivot HiLo Support and Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 336 | Pivot Point SuperTrend | Structure & levels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 337 | Pivot Structure Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 338 | PMax on RSI with Tillson T3 | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 339 | Volume Clusters | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 340 | Position Size Calculator | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 341 | Precision Sniper | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 342 | Pro Scalper AI | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 343 | Probability Staircase Trend Engine | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 344 | Profit Maximizer PMax | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 345 | Protected Highs and Lows | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 346 | QQE MOD | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 347 | Range Breakout | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 348 | Range Detector | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 349 | Range Filter Signals | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 350 | Adaptive Range Filter | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 351 | Fair Value Gap Lifecycle | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 352 | Rank Correlation Index Trio | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 353 | Dual-Timeframe Volume-Accelerated RSI | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 354 | Effort Result Explorer | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 355 | Multimodal Trailing Stop | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 356 | Trader Pressure Index | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 357 | Volume-Accelerated Directional Energy | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 358 | RSI Divergence Tracker | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 359 | Extreme Candle Reversal | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 360 | Reversal Master | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 361 | Reversal Signals with Step Trend | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 362 | Momentum and Exhaustion Reversals | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 363 | Reversal Trap Probability Bands | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 364 | Five MA Clouds | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 365 | Position Risk Planner | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 366 | RMI Trend Sniper | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 367 | Fractals and Harmonic Patterns | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 368 | Dual-Window Support and Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 369 | Percent-Reversal ZigZag Forecast | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 370 | RSI Supply and Demand Zones | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 371 | RSI Core Levels Heatmap | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 372 | Cyclic Smoothed RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 373 | RSI Entry Engine | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 374 | RSI Momentum Divergence Zones | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 375 | Multi-Length RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 376 | RSI Support and Resistance | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 377 | RSI Tops and Bottoms | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 378 | Intraday Relative Volume | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 379 | ATR Levels | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 380 | Pivot Ribbon | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 381 | Scalping Line | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 382 | Scalping Pullback Tool | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 383 | Self-Aware Trend System | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 384 | Session VWAP Profile and Candle Delta | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 385 | Market Sessions | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 386 | Sessions on Chart | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 387 | Signal Forge | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 388 | Signal Moving Average | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 389 | Multicator Table | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 390 | Smart Money Breakout | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 391 | Smart Money Concept ML | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 392 | Smart Money Structure | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 393 | Smart Money Volume Index | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 394 | Isotropic Trend Lines | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 395 | SPMA Trend | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 396 | SSL Channel Pro | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 397 | SSL Hybrid Advanced | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 398 | SSL Hybrid | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 399 | Standardized MACD Heikin-Ashi | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 400 | Step Range Breakout | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 401 | Stochastic Heat Map | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 402 | Stochastic Z-Score | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 403 | Strat Assistant | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 404 | Strong Fibo Clusters | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 405 | Structure-Anchored VWAP | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 406 | Structure Break Volume Profile | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 407 | Super OrderBlock FVG BOS | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 408 | Super Trend V | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 409 | Super Bollinger Trend | Volatility & channels | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 410 | SuperTrend MTF Heikin Ashi | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 411 | Support and Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 412 | Target Trend | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 413 | Traders Dynamic Index | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 414 | Ultimate Buy and Sell | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 415 | TKP T3 Reversal | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 416 | TMA Overlay | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 417 | Trend Deviation Channel | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 418 | Trend Duration Forecast | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 419 | Two-Pole Trend Filter | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 420 | Smoothed Heikin-Ashi Cloud | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 421 | Trend Levels | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 422 | Oscillator Trend Lines | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 423 | Trend Meter | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 424 | Trend Speed Analyzer | Trend & smoothing | Yes | Yes | NOT_TESTED | MISSING |
| 425 | Trend Target Ribbon | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 426 | AlgoAlpha Trend Targets | Risk & planning | Yes | Yes | NOT_TESTED | MISSING |
| 427 | Trendline Breakout Navigator | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 428 | Triangular Hull Moving Average Volatility | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 429 | Trinity Reversal Pattern | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 430 | Triple EMA MTF SuperTrend Confluence | Trend & smoothing | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 431 | TTrades Daily Bias | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 432 | Community Algo | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 433 | Ultimate Opening Range Breakout | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 434 | Ultimate RSI | Momentum | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 435 | Volatility Adaptive Filtered Trend | Volatility & channels | Yes | Yes | NOT_TESTED | MISSING |
| 436 | Volumatic Support Resistance | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 437 | Volume-Supported Linear Regression Trend | Volume & flow | Yes | Yes | NOT_TESTED | MISSING |
| 438 | UT Bot | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 439 | VWAP Volume Profile | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 440 | WaveTrend Divergence Direction | Momentum | Yes | Yes | NOT_TESTED | MISSING |
| 441 | VWAP Supply Demand Zones | Volume & flow | Yes | Yes | NOT_TESTED | PARTIALLY_IMPLEMENTED |
| 442 | Wick Sequence Breakout | Structure & levels | Yes | Yes | NOT_TESTED | MISSING |
| 443 | XAUUSD Trading Suite | Other studies | Yes | Yes | NOT_TESTED | MISSING |
| 444 | UT Bot LinReg Confluence | Other studies | Yes | Yes | NOT_TESTED | MISSING |

