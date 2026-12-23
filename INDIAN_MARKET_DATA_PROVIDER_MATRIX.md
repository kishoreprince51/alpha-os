# INDIAN_MARKET_DATA_PROVIDER_MATRIX.md

Date: 2026-12-20
Sources: official provider documentation and help pages (URLs below). Items not confirmed from official docs are marked UNVERIFIED. No subscription bought; no accounts created.

| Provider | API cost | Account | Auth | Equity/Index | F&O / option chain | Greeks | Historical | Live stream | Depth | Rate limit | Storage/backtest | Redistribution |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Upstox (Analytics Token) | API + Analytics Token free; no charge stated | Upstox account + Developer app; static IP for account APIs | Analytics Token (1-year, read-only) or OAuth 2.0 | NSE/BSE equity and indices (Market Quote, Market Information) | Option Chain API; expiry keywords | Option Greeks API (max 50 keys/request) | V3: minutes from Jan 2022, days from Jan 2000; records limits | Market Data Feed V3 WebSocket (2 conns, up to 5000 LTPC) | Depth up to 30 (TBT; some "coming soon") | 10 req/s, 500/min, 2000/30min (50 req/s for some categories) | Store locally + backtesting allowed for own private use | Prohibited; no sharing with other users |
| DhanHQ | Trading API free; Data API ₹499+GST/month; Pro ₹999+GST/month | Dhan account | Access token or API key/secret + daily token; TOTP | NSE/BSE/MCX | Option Chain (OI, Greeks, IV, best bid/ask); rate 1 unique req/3s | Provider-provided Greeks in option chain | Daily to inception; intraday 1/5/15/25/60m last 5 years (Data API) | Live market feed WebSocket (5 conns); 20/200-level depth | 20-level on Data API; 200-level on Pro | Data 5/s; Quote 1/s; Order 10/s; 100k data req/day | UNVERIFIED (API usage policy not checked) | UNVERIFIED |
| Angel One SmartAPI | API free incl. historical data per FAQ | Angel One account; static IP for orders (from 2026-04-01) | Client code + PIN + TOTP; daily session | NSE/BSE/MCX indices (120 indices per site) | Historical F&O candles; option chain endpoint UNVERIFIED here | UNVERIFIED (locally calculable) | Historical candles all segments; exact range limits UNVERIFIED | WebSocket live prices | UNVERIFIED | Order 9/s combined; quote 10/s; historical 2/s, 80/min, 5000/h; login 1/s | UNVERIFIED | UNVERIFIED |
| FYERS API v3 | Standard plan free for FYERS clients; Prime ₹499/month or ₹4990/year + GST | FYERS account | OAuth access token (daily expiry ~06:30) | NSE/BSE equity, indices | Option Chain, Futures Chain, Expired F&O, expiry dates | greeks=1 returns delta, gamma, theta, vega, iv (Prime for some history) | Standard: daily 5 years, intraday 1 year, expired F&O 2 years; Prime much longer incl. seconds | Data WebSocket; TBT socket up to 50-level depth | 5-level; TBT 50-level (NSE equity/F&O) | Standard data 5/s, 50/min, 5000/day; Prime 10/s, 500/min, 500k/day | UNVERIFIED | UNVERIFIED |
| ICICI Direct Breeze | API + historical data free for ICICIdirect customers | ICICIdirect trading account | API key + secret + session token (expires 24h/midnight) | NSE/BSE equity, indices | Option chain API (OHLC, OI, volume) | UNVERIFIED (locally calculable) | 3 years second-level LTP; F&O historical 3 years | WebSocket streaming OHLC | UNVERIFIED | 100 calls/min, 5000/day across endpoints | UNVERIFIED (FAQ says backtesting free access) | UNVERIFIED |
| NSE official MCP | Free public | None | None | CM Market + Bhavcopy equities/indices | Not covered (F&O not in these servers) | No | EOD 5 years; CM delayed 1–3 min | No tick stream; delayed crawl snapshots | No | Political/unofficial limits; NSE MCP terms | Informational only | No redistribution |
| NSE-authorised vendors / BSE | Paid/licensed | Contract | Per vendor | Full exchange data | Yes (varies) | Yes (varies) | Full | Yes | Yes | Contractual | Licensed | Per contract | UNVERIFIED detail — requires commercial agreement |

## Free-concept separation
- Free API: Angel One, Upstox, FYERS Standard, ICICI Breeze, Dhan Trading API.
- Free data: Angel One (per FAQ incl. historical), ICICI Breeze (per FAQ), Upstox Analytics Token (per docs "free to use"), FYERS Standard (limited ranges), Dhan Data API is PAID.
- Free brokerage account: none of these are free to open/trade; brokerage and statutory charges still apply.
- Free redistribution: none allow redistribution. Upstox explicitly prohibits sharing and redistribution. NSE MCP is informational only.

## Provider-neutral interface proposal (extend existing facade)
```
get_quote(symbol)                 -> {data, freshness, provenance} | NOT_SUPPORTED
get_historical_data(symbol, interval, from, to)
get_live_stream(symbols)          -> stream or NOT_SUPPORTED
get_option_chain(underlying, expiry)
get_market_depth(symbol, levels)
get_instrument_master()
get_expiry_dates(underlying)
get_open_interest(underlying, expiry)
get_greeks(instrument_keys)
```
Every response carries freshness label: LIVE | NEAR_REAL_TIME_DELAYED | DELAYED | HISTORICAL | END_OF_DAY | UNKNOWN, plus source and retrieval time. Unsupported capability returns NOT_SUPPORTED; never fabricated fallback. Implement in existing `src/lib/market-data/adapters/` behind `mcp.ts`; do not add a second gateway.

## Official URLs
- Upstox: upstox.com/developer/api-documentation/analytics-token, /rate-limiting, /v3/get-historical-candle-data, /option-greek, /get-pc-option-chain, /api-usage-policy/, /v3/get-market-data-feed
- Dhan: dhanhq.co/docs/v2, /option-chain, /historical-data, /authentication, /full-market-depth; dhan.co support API plans page (updated 2026-12-14)
- Angel One: smartapi.angelone.in/faq, smartapi.angelone.in/docs/RateLimit (via search), smartapi.angelone.in/exchange-regulations, angelone.in/knowledge-center/smartapi/detailed-introduction-to-smartapi
- FYERS: fyers.in/api-docs/v3/getting-started/plans-and-limits, /api/market-data/option-chain, /api/market-data/historical-data, /api/authentication, support.fyers.in API charges article
- ICICI Breeze: icicidirect.com/faqs/fno/are-there-any-charges-for-accessing-historical-data-and-using-other-features-of-breeze-api, /what-is-the-rate-limit-for-breeze-api, /can-you-use-options-chain-on-breeze-api-platform
