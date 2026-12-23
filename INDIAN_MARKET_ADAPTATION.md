# INDIAN_MARKET_ADAPTATION.md

Audit date: 2026-12-18.

## What QuantDinger lacks for India

- Market registry: Crypto, USStock, CNStock, HKStock, Forex, Futures, MOEX — no NSE/BSE.
- Every strategy's default symbol is `Crypto:*` (e.g. `Crypto:BTC/USDT@swap`).
- No Indian sessions, instrument master, lot sizes, expiries, STT/GST/stamp, or SEBI charges.

## Implemented in Alpha OS (`engine/alpha/india_market.py`)

- Exchanges: NSE, BSE. Timezone Asia/Kolkata.
- Session: pre-open 09:00, open 09:15, close 15:30; weekend closed.
- `next_phase`: session_phase(now) → PRE_OPEN / OPEN / CLOSED.
- `is_trading_day(date, holidays)`.
- `normalize_symbol(symbol, exchange)` → exchange, symbol, instrument_key.
- `validate_contract(spec)` → checks lot_size/tick_size/expiry for FUTURES/OPTIONS, strike/option_type for OPTIONS.
- `expiry_dates(reference, exchange, weekly, count, holidays, weekday)` — configurable weekday default; skips holidays; actual exchange shift must be confirmed (documented, not inferred).
- `estimate_charges(...)` → reuses `engine.alpha.paper.charges` (date-aware statutory schedule; no duplicate cost engine).
- `margin_estimate(notional, segment, product)` → labelled ESTIMATE only; broker SPAN authoritative.

## Strategy adaptation

`quantdinger_adapter.adapt_strategy_to_india(strategy, symbol, exchange, asset_class)` creates a separate adapted descriptor with:
- parent strategy id + immutable original source snapshot;
- symbol mapping (e.g. CRYPTO_PERP → NSE:RELIANCE);
- session/cost/lot/expiry adaptation notes;
- lifecycle DISCOVERED, live disabled.

Original upstream strategy is never modified.

## Required before any paper test

1. Replace `Crypto:` symbols with instrument-mapped Indian symbols.
2. Verify lot size/tick/expiry from instrument master.
3. Run independent backtest on point-in-time NSE data with `paper.charges`.
4. Walk-forward + out-of-sample validation.
5. Only then promote to paper testing; live remains disabled.

## Trade capital default

Existing Alpha OS paper capital config is preserved. New spec default if unset: ₹1,00,000 (configurable). No silent overwrite.
