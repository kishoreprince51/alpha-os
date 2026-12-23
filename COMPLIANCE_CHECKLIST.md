# COMPLIANCE_CHECKLIST.md — India (compiled 2026-11-11)

**Project:** Alpha — AI Investment Committee (personal-use, single-operator research platform for NSE/BSE)
**Review cycle:** to be re-verified at least quarterly and before any feature that changes the user boundary (multi-user, publishing, live orders).
**Scope of this document:** the regulatory boundary of the product as built, the controls implemented to stay inside it, and ready-to-use disclaimers.

---

## 1. Regulatory summary

### 1.1 SEBI (Research Analysts) Regulations, 2014 — the personal-use boundary
- A "research analyst" is triggered by providing research services **for consideration** (direct or indirect, Reg 2(1)(u) read with Reg 2(1)(fa)), as clarified by SEBI's *Guidelines for Research Analysts* circular (Jan 08, 2025, `SEBI/HO/MIRSD/MIRSD-PoD-1/P/CIR/2025/004`). Registration is administered by BSE as the **RAASB**.
- **Personal use:** research generated and consumed by a single individual for their own decisions involves no client and no consideration → **outside the RA registration trigger**. This is the boundary Project Alpha v1 operates within: single-operator, no fee, no publication, no "holding out" as an adviser.
- If recommendations are ever shared with other users (especially for any consideration): RA registration, deposit (rationalised slabs: ≤150 clients ₹1 lakh; 151–300 ₹2 lakh; 301–1,000 ₹5 lakh; ≥1,001 ₹10 lakh), disclosures, disclaimers and fee caps (max ₹1,51,000 p.a. per family for individual/HUF clients per the Jan-2025 circular) apply.
- **AI-tool provisions** (relevant if the operator ever becomes an RA): Reg 24(7) — sole responsibility for security/confidentiality/integrity of client data and AI use; Reg 19(vii) — disclose the extent of AI use to clients (existing clients by Apr 30, 2025). Regulations last amended Oct 10, 2026 (verify current text).

### 1.2 SEBI retail algo-trading framework (2025) — gate before ANY automated live order
SEBI circular *Safer participation of retail investors in Algorithmic trading* (Feb 04, 2025, `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013`) plus exchange implementation standards (timelines extended Apr/Sep 2025; NSE circular `INVG67858` + FAQ Nov 3, 2025):
- Broker is the **principal**; algo providers act as agents and must be **empanelled with exchanges**.
- **All API algo orders must carry an exchange-provided Algo ID** tagged to the client's **UCC**.
- **No open APIs** — unique API key + **static IP whitelisted by the broker** + **two-factor authentication**.
- **TOPS threshold: 10 orders/second** per exchange/segment (NSE): below 10 OPS a **generic algo ID** suffices; above it the algo must be **registered with the exchange** or the broker must reject orders.
- **Static IP** mandatory for self-hosted API order execution (Angel One effective 01-Apr-2026; one client per IP, updates ≤ once per week).
- **Kill switch** required per algo ID; broker responsible for monitoring/grievances.
- **Consequence for this build:** v1 ships with live trading **disabled at the code level** (`LIVE_TRADING_ENABLED=false` guard in the execution seam). Enabling it requires: broker API subscription, app approval, static-IP whitelisting, algo-ID tagging, rate limiting ≤10 OPS, and the operator's explicit approval flow — all documented in RISK_MANAGEMENT.md and enforced by settings guards.

### 1.3 Market data authorization
- Real-time NSE/BSE data is licensed; redistribution generally requires authorized-vendor status (verify current SEBI/exchange circulars). NSE/BSE websites prohibit automated scraping/robots; NSE archives blocked non-browser access during this research.
- **Zerodha T&C (fetched):** *"You shall not in any way, extract, copy, scrape, or harvest market data from Kite Web, Kite Mobile, or any other Zerodha platform, except through interfaces and APIs officially provided and authorised by Zerodha under a valid subscription."* Broker-API data is **personal use only** — no redistribution/redisplay to third parties.
- **Yahoo Finance** quotes are unofficial and unlicensed for redistribution → every Yahoo-derived value in the UI is labeled **UNOFFICIAL**, never used for order placement, and can be disabled in Settings.
- **Synthetic data** is labeled **MOCK DATA** everywhere it appears. DATA UNAVAILABLE is displayed rather than invented prices.

### 1.4 Broker API facts (verified where cheap; re-verify at signup)
- **Zerodha Kite Connect** (kite.trade, fetched): tiered — "Personal (Free)" (orders, GTT, alerts, margin, portfolio) and "Connect" **₹500/month** (full suite incl. real-time WebSocket + historical candles). The widely-cited ₹2,000/month + ₹2,000 historical add-on appears outdated on the current site — **verify final plan & ToU at signup**.
- **Angel One SmartAPI:** free ("Get the APIs free of cost"), subject to the exchange algo rules (static-IP registration in the "Add App" dashboard).
- **Upstox API:** docs JS-rendered; **verify pricing/rate limits with Upstox**.

### 1.5 SEBI index-derivative tightening (2024–2025) — what the research tool must respect
SEBI circular (Oct 01, 2024, `SEBI/HO/MRD/TPD/P/CIR/2024/132`) + expiry-day circular (May 2025):
- Index-derivative **contract size ≥ ₹15 lakh** at introduction, lot sizes recalibrated to keep contract value within **₹15–20 lakh** (effective for new contracts after Nov 20, 2024).
- **Weekly expiries rationalized to one benchmark index per exchange** (Nov 20, 2024).
- **Additional 2% ELM on short options on expiry day** (exchanges have revised upward since — verify current %).
- **Upfront option-premium collection** and removal of calendar-spread margin benefit on expiry day (Feb 01, 2025).
- Tool impact: F&O research must size against ≥₹15-lakh lot values, model higher short-option margins (esp. expiry day), and treat weekly-expiry availability as exchange-dependent.

### 1.6 Licensing
- **TradingView Lightweight Charts:** Apache-2.0 **with an explicit attribution requirement** — attribution notice + link to https://www.tradingview.com/ must appear on the user-facing page (we render it under every chart).
- **LangGraph:** MIT (© 2024 LangChain, Inc.) — we implement an original state machine *in the style of* LangGraph; license noted for reference.

---

## 2. Compliance checklist (status as of 2026-11-11)

| # | Area | Requirement (short) | Impact on our build | Status | Reference |
|---|------|--------------------|---------------------|--------|-----------|
| 1 | RA registration boundary | RA registration triggered only by research services provided to others for consideration | Platform is strictly single-user/self-advisory; no publish/share feature | **DOCUMENTED** | SEBI circular Jan 08, 2025 (2025/004) |
| 2 | Personal-use vs public-advisory | No clients, no fee, no holding out; no public publication of recs | Single-operator design; no export-to-others feature | **DOCUMENTED** | RA Regulations 2014 (amended 2026-10-10) |
| 3 | AI-tool provisions | Disclose AI use; responsibility for AI outputs (if ever RA) | N/A personal use; AI-disclosure text pre-drafted | **N/A (pre-drafted)** | SEBI circular Jan 08, 2025 |
| 4 | Algo approval before live automated orders | UCC + Algo-ID tagging, no open APIs, API key + static IP, 2FA, empanelment | **Live trading hard-disabled in code**; enabling requires the full broker-side checklist (see RISK_MANAGEMENT.md §6) | **TO COMPLY (live disabled)** | SEBI circular Feb 04, 2025 (2025/0000013) |
| 5 | Order-rate limits | ≤10 orders/sec per exchange/segment (NSE TOPS) | Rate limiter documented; live seam throttles ≤2 OPS by design | **TO COMPLY (live disabled)** | NSE INVG67858 / FAQ Nov 2025 |
| 6 | Kill switch | Kill switch per algo ID | Emergency kill switch implemented and tested (halts research actions + cancels open paper orders + blocks approvals) | **IMPLEMENTED** | SEBI circular Feb 04, 2025 |
| 7 | Data authorization — no scraping | No scraping of exchanges/broker platforms; only authorized APIs | Only: mock generator, Yahoo (labeled unofficial), broker-API adapters (inert without keys). No HTML scraping anywhere | **IMPLEMENTED** | Zerodha T&C |
| 8 | Data — personal use | Broker data personal-use; no redistribution | Single-operator display; no feed proxying | **DOCUMENTED** | Zerodha T&C |
| 9 | MOCK data labeling | Synthetic data clearly labeled | `MOCK` badge component on every synthetic value; source column in all data tables | **IMPLEMENTED** | product policy |
| 10 | UNOFFICIAL Yahoo labeling | Yahoo quotes unofficial; not for redistribution; not for orders | `UNOFFICIAL` badge; Yahoo quotes excluded from order-price validation; disable switch in Settings | **IMPLEMENTED** | product policy (verify Yahoo ToU) |
| 11 | Disclaimers | No guaranteed returns; market-risk disclosure; past-performance caveat | Disclaimer blocks on every recommendation card + app footer + paper-trading pages | **IMPLEMENTED** | SEBI Jan 2025 circular |
| 12 | Simulated fills | Paper fills are simulated, not real | `SIMULATED FILL` badge on orders/trades/journal; paper pages carry simulation notice | **IMPLEMENTED** | product policy |
| 13 | F&O guardrails | ≥₹15-lakh contract value; one weekly benchmark per exchange; +ELM expiry day; upfront premium | F&O module (v1: research/payoff calculator on labeled data) enforces lot-value warning + expiry-day margin note | **PARTIAL (F&O scaffolded)** | SEBI circular Oct 01, 2024 (2024/132) |
| 14 | Secrets handling | Keys in env only; never in repo/frontend | `.env` only; `.env.example` placeholders; secrets redacted from audit logs and API responses | **IMPLEMENTED** | SEBI Feb 2025 circular |
| 15 | Audit logging | Retain trail of recommendations, risk checks, orders, kill-switch events | Append-only `AuditLog` table; every mutating action logged with actor + payload summary | **IMPLEMENTED** | product policy |
| 16 | Human approval | Live orders only on explicit human approval | v1: live path disabled; paper orders require explicit user approve on recommendation cards | **IMPLEMENTED (paper)** | SEBI Feb 2025 circular |
| 17 | Attribution — Lightweight Charts | TradingView attribution + link on user-facing page | Attribution line rendered under every chart instance | **IMPLEMENTED** | github.com/tradingview/lightweight-charts |
| 18 | Attribution — LangGraph | MIT license retention | License noted in GITHUB_RESEARCH register | **DOCUMENTED** | github.com/langchain-ai/langgraph |

**Status legend:** DOCUMENTED = boundary recorded and respected by design · IMPLEMENTED = control exists in code and is exercised by a test where feasible · TO COMPLY = operator action required before the related feature is enabled · PARTIAL = control exists for the built subset.

---

## 3. Product disclaimers (rendered in-app)

**Research-educational disclaimer** (shown on every recommendation and in the app footer):
> The outputs of this application (BUY / SELL / HOLD / NO_TRADE and accompanying analysis) are generated by automated AI research tools for **informational and educational purposes only** and are provided solely for the personal use of the single operator of this application. This is **not investment advice, not a research report from a SEBI-registered Research Analyst, and not a solicitation to buy or sell any security**. The operator is not registered with SEBI as an Investment Adviser or Research Analyst. Consult a SEBI-registered intermediary before acting. Investments in securities market are subject to market risk; read all related documents carefully before investing.

**Mock-data notice** (attached to every MOCK value/table/chart):
> ⚠ **MOCK DATA**: The quotes and candles shown with this badge are **synthetic, randomly generated test data** created for software testing. They do not correspond to any real security, price, or market event and must never be used for live trading decisions.

**Unofficial-data notice** (attached to every Yahoo-derived value):
> ⚠ **UNOFFICIAL DATA**: Market information marked UNOFFICIAL is sourced from a third-party aggregator (Yahoo Finance) and is **not licensed from NSE/BSE**. It may be delayed, incomplete, or incorrect, and is provided for informal reference only. It is not authorized for redistribution and must not be relied upon for order placement.

**Simulated-fills notice** (paper-trading pages):
> ⚠ **SIMULATED EXECUTION**: All paper-trading fills, P&L, and portfolio metrics shown here are produced by a local simulation model. They are **not actual trades** and do not reflect real fills, slippage, liquidity, partial fills, or exchange/broker constraints. Simulated performance has inherent limitations and **does not predict actual results**.

**No-guaranteed-returns notice** (risk pages):
> ⚠ **RISK DISCLOSURE**: Nothing in this application guarantees returns or protects against losses. Trading in equities and derivatives involves substantial risk of loss, amplified by leverage in F&O. **Past performance — whether simulated or real — is not indicative of future results.** Only trade with capital you can afford to lose; index-derivative contracts on Indian exchanges carry minimum contract values of ₹15 lakh+ and enhanced margin requirements (including additional expiry-day margins on short options).

---

## 4. Sources (fetched 2026-11-11)

1. SEBI circular Feb 04, 2025 — Safer participation of retail investors in Algorithmic trading: https://www.sebi.gov.in/legal/circulars/feb-2025/safer-participation-of-retail-investors-in-algorithmic-trading_91614.html
2. SEBI circular Jan 08, 2025 — Guidelines for Research Analysts: https://www.sebi.gov.in/legal/circulars/jan-2025/guidelines-for-research-analysts_90634.html
3. SEBI circular Oct 01, 2024 — Measures to Strengthen Equity Index Derivatives Framework: https://www.sebi.gov.in/legal/circulars/oct-2024/measures-to-strengthen-equity-index-derivatives-framework-for-increased-investor-protection-and-market-stability_87208.html
4. SEBI RA Regulations 2014 (amended 2026-10-10) listing: https://www.sebi.gov.in/legal/regulations/oct-2026/securities-and-exchange-board-of-india-research-analysts-regulations-2014-last-amended-on-october-10-2026-_105294.html
5. SEBI Sep 2025 timeline extension circular: https://www.sebi.gov.in/legal/circulars/sep-2025/extension-of-timeline-for-implementation-of-sebi-circular-dated-february-04-2025-on-safer-participation-of-retail-investors-in-algorithmic-trading-_96979.html
6. SEBI May 2025 expiry-day circular: https://www.sebi.gov.in/legal/circulars/may-2025/final-settlement-day-expiry-day-for-equity-derivatives-contracts_94189.html
7. Kite Connect pricing: https://kite.trade/
8. Zerodha T&C (anti-scraping clause): https://zerodha.com/terms-and-conditions/
9. Angel One SmartAPI + exchange regulations: https://smartapi.angelbroking.com/ and https://www.angelone.in/news/market-updates/what-s-changing-in-angel-one-s-smartapi-access-from-april-1-2026
10. NSE retail-algo circular INVG67858 (referenced via Angel One; direct fetch blocked by NSE): https://nsearchives.nseindia.com/content/circulars/INVG67858.pdf
11. TradingView Lightweight Charts license/attribution: https://github.com/tradingview/lightweight-charts
12. LangGraph license: https://github.com/langchain-ai/langgraph

**Unverified items (flagged for re-check):** current SEBI market-data redistribution circular number; NSE website ToU URL; Upstox pricing/rate limits; current expiry-day ELM % on short options; final Kite Connect plan pricing.
