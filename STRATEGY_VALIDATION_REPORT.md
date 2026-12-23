# Strategy Validation Report — QuantDinger Strategies

Audit date: 2026-12-18.

## Actual checks run in this audit

- Source files parsed: 205.
- Python syntax (`ast.parse`) valid: 205 / 205.
- Catalog listing entries matched to local source files: 205 / 205.
- GitHub source path extracted from catalog detail page: 205 / 205.
- Strategies with explicit stop-loss logic detected: 109; take-profit logic detected: 97.
- Direction metadata: long_only=28, one_way (QuantDinger one-direction/long-only)=177, short_only=0, long_short=0, other/no metadata=0. All 205 declared/inferred long support only; 0 short.
- Strategies compiled in QuantDinger runtime: 0. Backtested in Alpha OS: 0. Paper tested: 0.
- Test status for all strategies: `NOT_TESTED` (Alpha OS).

## QuantDinger library historical test record (official catalog, NOT an Alpha OS test)

Detail pages include one historical software validation run from the QuantDinger source library. The summary does not specify dates or costs. These numbers are recorded per strategy in `QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv` (`historical_return`, `historical_max_drawdown`, `historical_trades`) and must not be presented as Alpha OS results.

## Per-strategy validation state

| ID | Strategy | Syntax check | Order calls | Alpha OS test | QD historical return | QD historical max DD | QD historical trades |
|---|---|---|---|---|---|---|---|
| 001 | Bollinger Band Breakout | Yes | 2 | NOT_TESTED | -3.42% | -20.67% | 45 |
| 002 | Donchian Channel Breakout | Yes | 2 | NOT_TESTED | -3.05% | -18.82% | 31 |
| 003 | EMA and ATR Breakout | Yes | 2 | NOT_TESTED | -8.99% | -23.00% | 34 |
| 004 | OBV Oscillator Crossover | Yes | 3 | NOT_TESTED | -5.03% | -21.17% | 104 |
| 005 | Simple Moving Average Crossover | Yes | 3 | NOT_TESTED | 2.14% | -26.01% | 42 |
| 006 | Three-Close Trend Reversal | Yes | 2 | NOT_TESTED | -34.00% | -36.64% | 220 |
| 007 | VWAP and EVWMA Crossover | Yes | 3 | NOT_TESTED | -10.72% | -35.93% | 51 |
| 008 | Highest High and Lowest Low Channel Strategy | Yes | 3 | NOT_TESTED | -9.64% | -33.07% | 62 |
| 009 | Support Resistance Strategy | Yes | 3 | NOT_TESTED | -10.69% | -23.98% | 81 |
| 010 | SSL Channel Strategy | Yes | 3 | NOT_TESTED | -6.00% | -22.05% | 192 |
| 011 | ATR Trailing Line | Yes | 3 | NOT_TESTED | -25.12% | -36.94% | 161 |
| 012 | Uhl MA System - Strategy Analysis | Yes | 3 | NOT_TESTED | -7.38% | -35.83% | 33 |
| 013 | Ichimoku Cloud Strategy | Yes | 3 | NOT_TESTED | -11.93% | -37.99% | 70 |
| 014 | EVWMA VWAP MACD Strategy [QuantNomad] | Yes | 3 | NOT_TESTED | -17.91% | -21.70% | 100 |
| 015 | Turtle Trading System | Yes | 5 | NOT_TESTED | 7.07% | -21.22% | 34 |
| 016 | Dual EMA Crossover | Yes | 2 | NOT_TESTED | -14.06% | -30.28% | 113 |
| 017 | Fractal Breakout Strategy | Yes | 2 | NOT_TESTED | -15.22% | -31.49% | 109 |
| 018 | Grover Llorens Activator | Yes | 2 | NOT_TESTED | 6.74% | -28.41% | 21 |
| 019 | Hhll Strategy | Yes | 2 | NOT_TESTED | -7.93% | -33.60% | 29 |
| 020 | Hulltsibot | Yes | 2 | NOT_TESTED | -26.31% | -33.68% | 158 |
| 021 | KPL Swing Strategy | Yes | 2 | NOT_TESTED | -10.36% | -34.12% | 61 |
| 022 | 10/20 SMA Crossover | Yes | 2 | NOT_TESTED | -17.03% | -28.79% | 151 |
| 023 | RSI Buy the Dip | Yes | 2 | NOT_TESTED | -0.96% | -5.42% | 17 |
| 024 | Price Action Bollinger Strategy | Yes | 2 | NOT_TESTED | -2.34% | -21.38% | 14 |
| 025 | Ut Bot Strategy | Yes | 2 | NOT_TESTED | -22.10% | -36.61% | 270 |
| 026 | Heikin Ashi Price Action Crypto Long Strategy | Yes | 2 | NOT_TESTED | -13.81% | -20.27% | 95 |
| 027 | State-aware MA Cross Strategy | Yes | 2 | NOT_TESTED | -9.55% | -28.91% | 140 |
| 028 | Double Exponential Moving Average 8-20-63 Strategy | Yes | 2 | NOT_TESTED | -9.05% | -26.07% | 84 |
| 029 | Crypto ZigZag RSI strategy 15min | Yes | 4 | NOT_TESTED | 4.76% | -15.57% | 15 |
| 030 | Mov Avg Speed Strategy | Yes | 2 | NOT_TESTED | -20.97% | -31.66% | 64 |
| 031 | Parabolic SAR Reversal | Yes | 2 | NOT_TESTED | -13.03% | -25.08% | 165 |
| 032 | AlphaTrend Strategy | Yes | 2 | NOT_TESTED | -7.29% | -26.42% | 63 |
| 033 | LUBE | Yes | 3 | NOT_TESTED | -11.16% | -12.14% | 18 |
| 034 | Atr Parabolic Sar Strategy Quantnomad | Yes | 2 | NOT_TESTED | 1.06% | -28.19% | 42 |
| 035 | ATR Trailing Stop Strategy by ceyhun | Yes | 2 | NOT_TESTED | -11.19% | -31.18% | 74 |
| 036 | RSI Strategy with alerts via TradingConnector to Forex | Yes | 2 | NOT_TESTED | -13.93% | -26.87% | 22 |
| 037 | scalping against trapped countertrend | Yes | 4 | NOT_TESTED | 13.49% | -24.68% | 42 |
| 038 | Crossing Moving Averages with ADX Filter) | Yes | 2 | NOT_TESTED | 9.02% | -22.08% | 24 |
| 039 | Moving Average Scalper | Yes | 2 | NOT_TESTED | -1.64% | -5.84% | 9 |
| 040 | RSI Trend Reversal | Yes | 2 | NOT_TESTED | 4.99% | -26.35% | 28 |
| 041 | Scalping Trading System Bot Crypto And Stocks | Yes | 2 | NOT_TESTED | 0.93% | -27.70% | 22 |
| 042 | Turtle Breakout with ATR Exit | Yes | 4 | NOT_TESTED | 8.69% | -10.72% | 34 |
| 043 | Bollinger Bands and RSI Reversion | Yes | 4 | NOT_TESTED | -10.25% | -12.62% | 35 |
| 044 | Kaufman Adaptive Moving Average (KAMA) Strategy [TradeDots] | Yes | 2 | NOT_TESTED | 1.60% | -17.08% | 24 |
| 045 | Ut Bot Strategy With Backtesting Range Quantnomad | Yes | 2 | NOT_TESTED | -22.10% | -36.61% | 270 |
| 046 | Previous Day High and Low Breakout | Yes | 2 | NOT_TESTED | -11.63% | -33.64% | 56 |
| 047 | Double Bottom and Top Hunter | Yes | 2 | NOT_TESTED | -7.45% | -23.18% | 12 |
| 048 | Super Scalper - 5 Min 15 Min | Yes | 2 | NOT_TESTED | -29.50% | -36.03% | 300 |
| 049 | EMA Slope Trend Filter | Yes | 2 | NOT_TESTED | 4.11% | -8.22% | 40 |
| 050 | Combo Backtest 123 Reversal Rsi | Yes | 3 | NOT_TESTED | -13.65% | -29.92% | 36 |
| 051 | Combo Backtest 123 Reversal Statistical Volatility | Yes | 3 | NOT_TESTED | -13.40% | -26.06% | 21 |
| 052 | Pivot Point SuperTrend [Backtest] | Yes | 3 | NOT_TESTED | -7.58% | -32.48% | 47 |
| 053 | Combo 2 20 Ema Accelerator Oscillator Ac | Yes | 3 | NOT_TESTED | -43.75% | -43.88% | 357 |
| 054 | QuantNomad - Heikin-Ashi PSAR Strategy | Yes | 2 | NOT_TESTED | -12.30% | -26.84% | 153 |
| 055 | Ut Bot V2 Atr Trailing Stop | Yes | 2 | NOT_TESTED | -22.10% | -36.61% | 270 |
| 056 | Accurate BUY &amp; SELL 5 mins TF by RR | Yes | 3 | NOT_TESTED | -94.96% | -94.97% | 1480 |
| 057 | Adaptive Trend Flow Strategy with Filters for SPX | Yes | 2 | NOT_TESTED | -29.05% | -37.68% | 163 |
| 058 | ADX - DMI Trend | Yes | 4 | NOT_TESTED | -16.32% | -21.66% | 86 |
| 059 | AlphaTrend | Yes | 2 | NOT_TESTED | -7.29% | -26.42% | 63 |
| 060 | Backtesting on Non-Standard Charts: Caution! [PineCoders] | Yes | 2 | NOT_TESTED | -60.93% | -61.27% | 440 |
| 061 | Supertrend and CCI Strategy | Yes | 2 | NOT_TESTED | -18.44% | -33.12% | 208 |
| 062 | Best Trailing Take Profit Strategy | Yes | 4 | NOT_TESTED | -13.05% | -24.57% | 68 |
| 063 | Best Trend Direction Helper Strategy Edition | Yes | 4 | NOT_TESTED | 18.00% | -14.97% | 95 |
| 064 | Chandelier Exit - Strategy | Yes | 4 | NOT_TESTED | -12.17% | -29.50% | 96 |
| 065 | CHOP Zone Entry Strategy + DMI/PSAR Exit | Yes | 4 | NOT_TESTED | 1.92% | -6.03% | 21 |
| 066 | cRSI + Waves Strategy with VWMA overlay | Yes | 2 | NOT_TESTED | -3.85% | -26.39% | 49 |
| 067 | Davin&#x27;s 10/200MA Pullback on SPY Strategy v2.0 | Yes | 2 | NOT_TESTED | -13.57% | -21.76% | 38 |
| 068 | [DS]Entry_Exit_TRADE.V01-Strategy | Yes | 2 | NOT_TESTED | -31.69% | -35.65% | 134 |
| 069 | Dynamic Swing Anchored VWAP STRATEGY (Zeiierman X PineIndicators) | Yes | 2 | NOT_TESTED | -8.85% | -19.11% | 15 |
| 070 | Easy System 420 | Yes | 2 | NOT_TESTED | 19.90% | -16.75% | 10 |
| 071 | EMA Cross + RSI + ADX - Strategy V2 | Yes | 4 | NOT_TESTED | -17.80% | -19.28% | 58 |
| 072 | Ema Crossover Strategy | Yes | 3 | NOT_TESTED | 5.63% | -26.67% | 39 |
| 073 | FlexiSuperTrend - Strategy [presentTrading] | Yes | 4 | NOT_TESTED | -21.96% | -31.60% | 37 |
| 074 | Gaussian Channel Strategy | Yes | 2 | NOT_TESTED | -12.92% | -35.30% | 121 |
| 075 | Golden Vector Trend Orchestrator (GVTO)) | Yes | 4 | NOT_TESTED | 0.19% | -0.64% | 39 |
| 076 | Gradient Trend Filter STRATEGY [ChartPrime/PineIndicators] | Yes | 3 | NOT_TESTED | 5.38% | -17.11% | 17 |
| 077 | How To Set Backtest Time Ranges | Yes | 2 | NOT_TESTED | -5.95% | -19.72% | 52 |
| 078 | Hull Fisher | Yes | 4 | NOT_TESTED | -27.62% | -35.55% | 185 |
| 079 | Ichimoku with MACD/ CMF/ TSI | Yes | 2 | NOT_TESTED | -3.63% | -28.91% | 49 |
| 080 | Kama Strategy Kaufman S Adaptive Moving Average | Yes | 2 | NOT_TESTED | -16.23% | -27.38% | 164 |
| 081 | MACD ReLoaded | Yes | 2 | NOT_TESTED | -18.71% | -29.79% | 196 |
| 082 | MACD+RSI | Yes | 4 | NOT_TESTED | -7.59% | -16.74% | 118 |
| 083 | Moving Average Band Breakout | Yes | 4 | NOT_TESTED | -17.31% | -23.29% | 125 |
| 084 | Moving Average Displaced Envelope Atrts | Yes | 2 | NOT_TESTED | -0.71% | -29.87% | 75 |
| 085 | Moving Regression Band Breakout strategy | Yes | 4 | NOT_TESTED | 7.95% | -12.73% | 8 |
| 086 | Mutanabby_AI - Algo Pro Strategy | Yes | 2 | NOT_TESTED | 8.91% | -15.67% | 26 |
| 087 | Non-Repainting Renko Emulation Strategy [PineIndicators] | Yes | 2 | NOT_TESTED | -27.62% | -34.01% | 41 |
| 088 | Optimized Trend Tracker | Yes | 2 | NOT_TESTED | -6.91% | -32.72% | 80 |
| 089 | PPS | Yes | 2 | NOT_TESTED | -3.17% | -29.42% | 66 |
| 090 | PMax Explorer | Yes | 2 | NOT_TESTED | 7.64% | -25.44% | 29 |
| 091 | PMax on Rsi w T3 Strategy | Yes | 2 | NOT_TESTED | -17.96% | -25.79% | 90 |
| 092 | PTS: Golden Edge | Yes | 2 | NOT_TESTED | -46.94% | -49.22% | 338 |
| 093 | Profit Maximizer Strategy Long-Short | Yes | 2 | NOT_TESTED | 6.39% | -15.89% | 15 |
| 094 | Quasimodo Pattern Strategy Back Test [TradingFinder] QM Trading | Yes | 4 | NOT_TESTED | 17.94% | -5.06% | 2 |
| 095 | RCI Strategy [PineIndicators] | Yes | 2 | NOT_TESTED | -39.95% | -43.42% | 313 |
| 096 | Renko Strategy V2 | Yes | 3 | NOT_TESTED | 5.40% | -15.11% | 85 |
| 097 | Rsi Divergence Strategy | Yes | 4 | NOT_TESTED | -8.83% | -12.43% | 1 |
| 098 | SMC Strategy with Premium, Equilibrium, and Discount Zones | Yes | 2 | NOT_TESTED | -14.73% | -39.73% | 52 |
| 099 | Stochastic Optimized Trend Tracker Strategy | Yes | 2 | NOT_TESTED | 12.77% | -19.51% | 17 |
| 100 | Strategy: HMA 50 + Supertrend Sniper | Yes | 3 | NOT_TESTED | -10.39% | -28.69% | 101 |
| 101 | Super Guppy Strategy | Yes | 3 | NOT_TESTED | -9.44% | -33.33% | 61 |
| 102 | SuperTrend Cloud Strategy | Yes | 3 | NOT_TESTED | -4.19% | -25.43% | 64 |
| 103 | SuperTrend STRATEGY | Yes | 2 | NOT_TESTED | -3.27% | -29.49% | 66 |
| 104 | TRAILING STOP LOSS TO LONG AND SHORT | Yes | 2 | NOT_TESTED | -3.44% | -29.30% | 42 |
| 105 | Trend Surfers - Breakout + Alerts | Yes | 4 | NOT_TESTED | 20.23% | -15.94% | 17 |
| 106 | Triangular Hull Moving Average [BigBeluga X PineIndicators] | Yes | 2 | NOT_TESTED | -9.05% | -29.79% | 98 |
| 107 | Twin Optimized Trend Tracker | Yes | 2 | NOT_TESTED | 5.55% | -22.39% | 11 |
| 108 | Ut Bot V5 | Yes | 3 | NOT_TESTED | -12.09% | -22.03% | 103 |
| 109 | Vegas SuperTrend Enhanced - strategy [presentTrading] | Yes | 3 | NOT_TESTED | 9.61% | -21.97% | 26 |
| 110 | Vwma With Knn Machine Learning Mfi Adx | Yes | 2 | NOT_TESTED | -46.09% | -48.58% | 11 |
| 111 | YinYang RSI Volume Trend Strategy | Yes | 4 | NOT_TESTED | -3.26% | -10.56% | 66 |
| 112 | 3 Ema Rsi With Trail Stop Free990 Low Tf | Yes | 2 | NOT_TESTED | -15.72% | -24.00% | 114 |
| 113 | ABCD Strategy | Yes | 2 | NOT_TESTED | -59.73% | -60.34% | 444 |
| 114 | [BACKTEST]Traders Dynamic Index Indicator Alert by JustUncleL | Yes | 2 | NOT_TESTED | -28.24% | -29.77% | 128 |
| 115 | BBTrend w SuperTrend decision - Strategy [presentTrading] | Yes | 2 | NOT_TESTED | 1.01% | -25.46% | 116 |
| 116 | BTCUSD Supertrend + EMA Trend Filter (1H) | Yes | 2 | NOT_TESTED | -18.21% | -28.84% | 99 |
| 117 | Bjorgum Double Tap | Yes | 2 | NOT_TESTED | -48.08% | -49.54% | 429 |
| 118 | Volume-Confirmed Support/Resistance Breakout Strategy | Yes | 2 | NOT_TESTED | 4.74% | -13.99% | 93 |
| 119 | Breaks and Retests - Free990 | Yes | 2 | NOT_TESTED | 0.25% | -28.19% | 47 |
| 120 | BSL/SSL Sweep + FVG Strategy (Fixed Entry Logic) | Yes | 2 | NOT_TESTED | -34.01% | -36.88% | 141 |
| 121 | Buy&amp;Sell Strategy depends on AO+Stoch+RSI+ATR by SerdarYILMAZ | Yes | 2 | NOT_TESTED | 9.50% | -9.83% | 32 |
| 122 | BuyTheDip | Yes | 2 | NOT_TESTED | -8.64% | -12.83% | 10 |
| 123 | Сalculation a position size based on risk | Yes | 2 | NOT_TESTED | -5.01% | -26.68% | 52 |
| 124 | Crypto Crew University | Yes | 2 | NOT_TESTED | -19.04% | -25.50% | 64 |
| 125 | Crypto Bot Lower Timeframes | Yes | 2 | NOT_TESTED | -17.64% | -29.84% | 197 |
| 126 | Delta Rsi Strategy With Filters | Yes | 2 | NOT_TESTED | -6.99% | -18.85% | 12 |
| 127 | Divergence for Many Indicators v4 ST | Yes | 2 | NOT_TESTED | -43.07% | -45.27% | 182 |
| 128 | Double&amp;Triple Pattern[TS_Indie] | Yes | 2 | NOT_TESTED | -53.11% | -53.70% | 438 |
| 129 | Elder Ray Bull Power Tp And Sl | Yes | 2 | NOT_TESTED | -22.22% | -25.37% | 161 |
| 130 | Ema Rsi Atr Hidden Div Strat 1 Min | Yes | 2 | NOT_TESTED | -45.32% | -45.64% | 266 |
| 131 | Larry Connors Strategy [JoseMetal] | Yes | 2 | NOT_TESTED | -76.48% | -77.06% | 776 |
| 132 | Fib Confluence Scanner | Yes | 2 | NOT_TESTED | -16.03% | -24.92% | 60 |
| 133 | Fibonacci Rsi Strategy | Yes | 2 | NOT_TESTED | -12.21% | -21.35% | 60 |
| 134 | Fixed Percent Stop Loss &amp; Take Profit % | Yes | 2 | NOT_TESTED | -20.90% | -35.61% | 46 |
| 135 | Flawless Victory Strategy 15Min Btc Machine Learning Strategy | Yes | 2 | NOT_TESTED | -31.26% | -34.41% | 222 |
| 136 | Forex Fractal EMA Scalper | Yes | 2 | NOT_TESTED | -13.56% | -31.77% | 67 |
| 137 | Bollinger Bands, RSI and ADX Trading System | Yes | 2 | NOT_TESTED | -84.39% | -84.56% | 974 |
| 138 | Gap Filling Strategy | Yes | 2 | NOT_TESTED | -30.94% | -34.83% | 136 |
| 139 | Gold Intraday EMA/BB/VWAP + ATR SL/TP + Session/Weekday Filter | Yes | 2 | NOT_TESTED | -44.78% | -48.92% | 294 |
| 140 | Gold Scalping Strategy with Precise Entries | Yes | 2 | NOT_TESTED | -32.39% | -36.07% | 134 |
| 141 | Golden Trident - Swing-Anchored VWAP Trend System | Yes | 2 | NOT_TESTED | -6.68% | -25.18% | 224 |
| 142 | High Low Channel Multi Averages Crypto Swing Strategy | Yes | 2 | NOT_TESTED | -3.98% | -21.67% | 92 |
| 143 | Hybrid: RSI + Breakout + Dashboard | Yes | 2 | NOT_TESTED | -6.45% | -15.92% | 17 |
| 144 | Ichimoku Backtester with Optional RSI, TP, and SL | Yes | 2 | NOT_TESTED | -19.52% | -22.49% | 41 |
| 145 | Js Techtrading Vwap Momentum Pullback Strategy | Yes | 2 | NOT_TESTED | -30.63% | -31.59% | 144 |
| 146 | LANZ Strategy 2.0 [Backtest] | Yes | 2 | NOT_TESTED | -19.15% | -35.05% | 69 |
| 147 | LANZ Strategy 4.0 [Backtest] | Yes | 2 | NOT_TESTED | 10.94% | -18.83% | 16 |
| 148 | Linear Regression Channel Breakout Strategy | Yes | 2 | NOT_TESTED | -2.45% | -28.40% | 27 |
| 149 | Liquidity Sweep Breakout - LSB | Yes | 2 | NOT_TESTED | -13.69% | -24.88% | 89 |
| 150 | MACD + BB + RSI [Alorse] | Yes | 2 | NOT_TESTED | -17.53% | -29.84% | 197 |
| 151 | Macd Liquidity Tracker Strategy Quant Trading | Yes | 2 | NOT_TESTED | -8.81% | -19.07% | 62 |
| 152 | MACD Pullback Sniper - Trend + ADX Filtered Strategy | Yes | 2 | NOT_TESTED | -9.18% | -21.02% | 25 |
| 153 | Momentum Sequence Strategy [Herman] | Yes | 2 | NOT_TESTED | -50.90% | -56.27% | 417 |
| 154 | Nononsense Forex High Timeframe Trading Absurd Non Repainting | Yes | 2 | NOT_TESTED | -27.96% | -31.37% | 128 |
| 155 | Open Close Cross Strategy Norepaint Version By Justunclel | Yes | 2 | NOT_TESTED | -57.76% | -60.76% | 490 |
| 156 | Profit Maximizer Strategy | Yes | 2 | NOT_TESTED | -22.68% | -34.50% | 38 |
| 157 | Rob Booker - ADX Breakout | Yes | 2 | NOT_TESTED | -6.18% | -11.23% | 6 |
| 158 | RSI Divergence Strategy | Yes | 2 | NOT_TESTED | -43.59% | -45.42% | 184 |
| 159 | Scalping The Bull Two Ema Strategy | Yes | 2 | NOT_TESTED | -22.53% | -32.05% | 46 |
| 160 | Bill Williams Alligator improved | Yes | 2 | NOT_TESTED | 12.01% | -7.09% | 36 |
| 161 | Sequence Snap - RSI-Confirmed Reversal Scalper | Yes | 2 | NOT_TESTED | -41.12% | -42.65% | 225 |
| 162 | Smart Grid Scalping(Pullback) Strategy[BullByte] | Yes | 2 | NOT_TESTED | -5.24% | -19.32% | 24 |
| 163 | Stop loss and Take Profit in $$ example | Yes | 2 | NOT_TESTED | -23.07% | -33.67% | 46 |
| 164 | Strategy Rs Open Session Breakout Trader | Yes | 2 | NOT_TESTED | -4.62% | -16.50% | 66 |
| 165 | Strategy Template | Yes | 2 | NOT_TESTED | -34.47% | -37.54% | 100 |
| 166 | Strategy Ul Price Divergence Strategy V1 0 | Yes | 2 | NOT_TESTED | -12.33% | -13.10% | 27 |
| 167 | SuperTrend Backtester | Yes | 2 | NOT_TESTED | -27.66% | -30.92% | 165 |
| 168 | SuperTrend Regime Confluence | Yes | 2 | NOT_TESTED | -5.79% | -16.93% | 127 |
| 169 | ThinkTech AI Signals | Yes | 2 | NOT_TESTED | -25.26% | -29.45% | 114 |
| 170 | TradeIQ - Crazy Scalping Trading Strategy [Kaspricci] | Yes | 2 | NOT_TESTED | -22.31% | -37.64% | 134 |
| 171 | TrendLines with Alerts | Yes | 2 | NOT_TESTED | -3.74% | -25.43% | 49 |
| 172 | Triple EMA + RSI + ATR | Yes | 2 | NOT_TESTED | -17.51% | -23.80% | 114 |
| 173 | Triple EMA Trend | Yes | 2 | NOT_TESTED | -11.46% | -17.96% | 18 |
| 174 | Two-Bar Fib Retrace Strategy [Futures] | Yes | 2 | NOT_TESTED | -6.65% | -26.40% | 56 |
| 175 | VWAP Breakout Strategy + EMAs + Clean Cycle/TP/SL Plots | Yes | 2 | NOT_TESTED | -54.34% | -57.78% | 384 |
| 176 | Wyckoff Range Strategy by deperp | Yes | 2 | NOT_TESTED | -24.20% | -31.59% | 43 |
| 177 | XAUUSD Scalping V2 AGRESIV | Yes | 2 | NOT_TESTED | -31.24% | -34.28% | 140 |
| 178 | Zero-Lag MA Trend Following | Yes | 2 | NOT_TESTED | -31.22% | -35.16% | 87 |
| 179 | 2xTP, SL to entry | Yes | 2 | NOT_TESTED | -29.49% | -34.01% | 130 |
| 180 | Advanced Position Management [Mr_Rakun] | Yes | 2 | NOT_TESTED | -8.59% | -29.63% | 40 |
| 181 | Advanced Vwap Pullback Strategy Trend Template Qualifier | Yes | 2 | NOT_TESTED | -0.29% | -11.08% | 10 |
| 182 | AI Volume Supertrend - Strategy [presentTrading] | Yes | 2 | NOT_TESTED | -8.37% | -20.76% | 128 |
| 183 | Automated Bitcoin (BTC) Investment Strategy | Yes | 2 | NOT_TESTED | -6.51% | -22.41% | 21 |
| 184 | Backtest Template Backtest Terminal | Yes | 2 | NOT_TESTED | -13.46% | -28.01% | 59 |
| 185 | Double AI Super Trend Trading - Strategy [PresentTrading] | Yes | 2 | NOT_TESTED | -8.37% | -20.76% | 128 |
| 186 | Elliott Wave with Supertrend Exit - Strategy [presentTrading] | Yes | 2 | NOT_TESTED | -8.27% | -20.67% | 128 |
| 187 | EMA Crossover Strategy with Take Profit and Candle Highlighting | Yes | 2 | NOT_TESTED | -27.95% | -35.86% | 41 |
| 188 | Fibonacci 5 Candles Retracement VERSION 2 - Close Bar | Yes | 2 | NOT_TESTED | -15.67% | -24.56% | 60 |
| 189 | Grab Trading System | Yes | 2 | NOT_TESTED | -0.65% | -20.53% | 51 |
| 190 | Kahlman HullMA / WT Cross Strategy | Yes | 2 | NOT_TESTED | -47.62% | -52.32% | 417 |
| 191 | Keltner Channel ETH/USDT 1H | Yes | 2 | NOT_TESTED | -2.08% | -17.80% | 21 |
| 192 | LuxAlgo SMC Pro Ultimate | Yes | 2 | NOT_TESTED | -45.90% | -46.80% | 151 |
| 193 | Multi-Step FlexiMA - Strategy [presentTrading] | Yes | 2 | NOT_TESTED | -11.03% | -36.17% | 37 |
| 194 | Multi-Step FlexiSuperTrend - Strategy [presentTrading] | Yes | 2 | NOT_TESTED | 0.90% | -25.55% | 116 |
| 195 | ORB Strategy [LuciTech] | Yes | 2 | NOT_TESTED | 23.82% | -10.08% | 7 |
| 196 | Precision Confluence Trading Strategy [JOAT] | Yes | 2 | NOT_TESTED | -5.09% | -10.07% | 7 |
| 197 | Stepped trailing strategy example | Yes | 2 | NOT_TESTED | -32.15% | -32.94% | 208 |
| 198 | SuperATR 7-Step Profit - Strategy [presentTrading] | Yes | 2 | NOT_TESTED | -48.00% | -52.64% | 423 |
| 199 | Supertrend advance | Yes | 2 | NOT_TESTED | -24.59% | -30.63% | 139 |
| 200 | Supply &amp; Demand Zones + Order Block (Pro Fusion) - Auto Order | Yes | 2 | NOT_TESTED | -15.63% | -27.50% | 98 |
| 201 | The Flash-Strategy (Momentum-RSI, EMA-crossover, ATR) | Yes | 2 | NOT_TESTED | -19.81% | -25.88% | 114 |
| 202 | Tradingview Alerts To Mt4 Mt5 Dynamic Variables Non Repainting | Yes | 2 | NOT_TESTED | -28.29% | -34.01% | 129 |
| 203 | Tradingview Alerts To Mt4 Mt5 Forex Indices Commodities | Yes | 2 | NOT_TESTED | -28.29% | -34.01% | 129 |
| 204 | SL1 Pips after TP1 (MA) | Yes | 2 | NOT_TESTED | -19.22% | -35.70% | 52 |
| 205 | Y-Profit Maximizer Strategy with Exit Points | Yes | 2 | NOT_TESTED | -2.21% | -13.24% | 66 |

