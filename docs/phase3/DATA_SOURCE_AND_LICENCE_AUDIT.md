# Data Source & Licence Audit — Alpha OS Phase 3

**Last updated:** December 25, 2026
**Constraint:** ₹0 mandatory market-data/API budget, legally accessible sources only

---

## 1. Data Source Register

### 1.1 Primary Data Sources

| Source | Type | Access Method | Cost | Rate Limit | Coverage | Latency | Update Freq | Reliability | Permitted Usage |
|---|---|---|---|---|---|---|---|---|---|
| MOCK (simulated) | SIMULATED | Local generation | ₹0 | Unlimited | NSE/BSE universe | Instant | On-demand | Deterministic | Research only |
| Yahoo Finance | UNOFFICIAL | HTTP API (unofficial) | ₹0 | ~2000 req/hr | NSE/BSE EOD | 15-20 min delay | Daily | Moderate | Research only, no redistribution |
| Stored EOD (DB) | HISTORICAL | Local SQLite | ₹0 | Unlimited | Synced symbols | N/A (historical) | On sync | High | Internal use |
| Instrument Master | STATIC | Local JSON/DB | ₹0 | Unlimited | NSE/BSE listed | N/A | Manual update | High | Internal use |

### 1.2 Optional Data Sources (User-Provided)

| Source | Type | Access Method | Cost | Requirements |
|---|---|---|---|---|
| Kite Connect | LIVE_AUTHORIZED | Official API | Paid (user's own) | User API keys, SEBI-registered broker |
| Angel One SmartAPI | LIVE_AUTHORIZED | Official API | Free tier available | User API keys |
| Upstox | LIVE_AUTHORIZED | Official API | Free tier available | User API keys |

**Note:** Live data sources are DISABLED by default. User must explicitly enable with their own API credentials.

---

## 2. Data Labels

Every data point in Alpha OS carries one of these labels:

| Label | Meaning | Usage |
|---|---|---|
| LIVE_AUTHORIZED | Live data from user-authorized broker API | Real-time trading research |
| DELAYED | Delayed data (15-20 min) from unofficial source | Research only |
| HISTORICAL | Historical data from stored EOD | Backtesting, analysis |
| SIMULATED | Deterministic mock data | Research, development, testing |
| UNKNOWN | Source not determined | Should not occur in production |

---

## 3. Licence Compliance

### 3.1 External Libraries & Repositories

| Library/Repo | Licence | Usage | Attribution Required | Status |
|---|---|---|---|---|
| QuantDinger | MIT/Apache | Indicator algorithms | Yes | Adapted with attribution |
| Market Lab (heysanjeevv) | MIT | UI layout/CSS | Yes | Adapted with attribution |
| TradingView Lightweight Charts | Apache 2.0 | Price chart rendering | Yes | Used as library |
| Next.js | MIT | Framework | No | Used as framework |
| Prisma | Apache 2.0 | ORM | No | Used as library |
| Python (pandas, numpy, scipy) | BSD | Data processing | No | Used as library |

### 3.2 Data Licences

| Data | Licence/Terms | Redistribution | Commercial Use |
|---|---|---|---|
| NSE public data | NSE terms of use | No | Research only |
| BSE public data | BSE terms of use | No | Research only |
| Yahoo Finance data | Yahoo Terms of Service | No | Non-commercial research |
| Mock/simulated data | Internal generation | N/A | Internal use |

---

## 4. ₹0 Cost Policy Verification

### 4.1 Mandatory Dependencies

| Dependency | Cost | Status |
|---|---|---|
| Market data (MOCK) | ₹0 | VERIFIED |
| Market data (Yahoo unofficial) | ₹0 | VERIFIED |
| Python engine | ₹0 (open source) | VERIFIED |
| Database (SQLite) | ₹0 | VERIFIED |
| LLM (ZAI) | Not configured (optional) | VERIFIED |
| Hosting (local dev) | ₹0 | VERIFIED |

### 4.2 No Paid Dependencies

- No mandatory paid market-data service
- No mandatory paid AI API
- No mandatory paid infrastructure
- All core functionality works with ₹0 budget
- Live trading requires user-provided broker API (optional, disabled by default)

---

## 5. Data Freshness & Provenance

### 5.1 Freshness Tracking

Every data response includes:
- `dataLabel` — Source label (MOCK/UNOFFICIAL/etc.)
- `latestBarTs` — Timestamp of most recent bar
- `generatedAt` — When the response was generated
- `source` — Data source identifier

### 5.2 Stale Data Detection

- UI displays "stale" indicator when data is older than expected
- Market Lab shows last bar timestamp
- Market Intelligence shows latest bar timestamp and source
- No silent fallback to stale data

---

## 6. Compliance Checklist

| Item | Status | Evidence |
|---|---|---|
| No fabricated live data | VERIFIED | All mock data labeled SIMULATED |
| No hidden data-source fallback | VERIFIED | Source label always displayed |
| No reverse engineering of private APIs | VERIFIED | Only public/unofficial endpoints used |
| No scraping of prohibited endpoints | VERIFIED | Yahoo unofficial API only |
| ₹0 mandatory cost | VERIFIED | All core features work without paid services |
| Truthful data labels | VERIFIED | LIVE_AUTHORIZED/DELAYED/HISTORICAL/SIMULATED/UNKNOWN |
| Licence attribution | VERIFIED | Market Lab and QuantDinger attributed |
| No misrepresentation of delayed data as live | VERIFIED | Labels clearly distinguish |

---

## 7. Known Limitations

1. Yahoo Finance API is unofficial and may break without notice
2. No real-time data without user-provided broker API
3. Mock data is deterministic but not representative of real market behavior
4. Historical data coverage depends on sync frequency
5. No automatic data quality monitoring for unofficial sources
6. Instrument master requires manual updates for new listings/delistings