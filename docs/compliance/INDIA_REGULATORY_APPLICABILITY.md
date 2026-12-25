# Alpha OS — Indian Regulatory Applicability Assessment

**Date:** 2026-12-25  
**Phase:** 6  
**Disclaimer**: This document is a technical assessment, not a legal opinion or regulatory certification. It should be reviewed by a qualified Indian securities/privacy lawyer before any public commercial launch or regulated activity.

## 1. Operating Model Classification

### 1.1 What Alpha OS Actually Does

Based on source-code inspection:

| Feature | Status | Description |
|---|---|---|
| Paper trading simulation | ✅ Implemented | Simulated orders, positions, trades (not real execution) |
| Live trading | ❌ Disabled by default | `LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false` |
| Investment advice | ⚠️ AI-generated | Research and analysis output; not personalized to specific users (single owner) |
| Research distribution | ❌ Not implemented | No public research portal or customer-facing distribution |
| Broker integration | ⚠️ Market data only | MCP market data route reads prices; no order placement |
| Multi-user | ❌ Not implemented | Single-owner model only |
| Commercial service | ❌ Not implemented | No payment, subscription, or billing features |
| Automated trading | ❌ Disabled | Paper trading only; no live execution |

### 1.2 Operating Model Classification

**Current classification**: Personal research and paper-trading simulator for a single owner.

**Not currently**:
- A broker or trading member
- An investment adviser (no personalized advice to clients)
- A research analyst distributing research to customers
- A multi-user commercial financial service
- A platform executing or managing transactions on behalf of users

## 2. Regulatory Applicability Matrix

| Regulatory Area | Official Source | Triggering Functionality | Applicability | Required Control | Legal Review |
|---|---|---|---|---|---|
| **SEBI Investment Advisers Regulations** | SEBI (Investment Advisers) Regulations, 2013 | AI-generated research and analysis output | Not currently triggered (no personalized advice to clients) | None currently | Required before commercial launch |
| **SEBI Research Analyst Regulations** | SEBI (Research Analysts) Regulations, 2014 | Research reports and analysis | Not currently triggered (no public research distribution) | None currently | Required before commercial launch |
| **Stock-Broker / Exchange Requirements** | NSE/BSE byelaws | Order placement through broker APIs | Not triggered (paper trading only; no live execution) | None currently | Required before live trading |
| **Algorithmic Trading / Broker API** | NSE circular on algo trading | Automated order execution | Not triggered (paper trading only) | None currently | Required before live trading |
| **NSE/BSE Data Licensing** | NSE/BSE data distribution rules | Market data usage | May be triggered if real market data used | Source provenance, licensing compliance | Required |
| **IT Act / Cybersecurity** | Information Technology Act, 2000 | Data collection and processing | Potentially applicable | Security controls, data protection | Required |
| **CERT-In Directions** | CERT-In directions (April 2022) | Cybersecurity incident reporting | Potentially applicable | Incident response procedures | Required |
| **DPDP Act** | Digital Personal Data Protection Act, 2023 | Personal data collection and processing | Potentially applicable | Privacy controls, consent, retention | Required |
| **RBI / Payment Regulations** | RBI payment aggregator rules | Payment processing | Not triggered (no payments) | None | Not applicable |
| **GST / Tax** | Indian tax laws | Commercial service revenue | Not triggered (no commercial revenue) | None | Not applicable |

## 3. Detailed Assessment

### 3.1 SEBI Investment Advisers Regulations

**Official source**: SEBI (Investment Advisers) Regulations, 2013 (as amended)  
**Triggering functionality**: AI-generated research and analysis output  
**Applicability assessment**: Not currently triggered. The application is a personal tool for a single owner. No personalized investment advice is provided to clients or customers.  
**Required control**: None currently. If commercialized, registration may be required.  
**Legal review needed**: Yes, before commercial launch.

### 3.2 SEBI Research Analyst Regulations

**Official source**: SEBI (Research Analysts) Regulations, 2014 (as amended)  
**Triggering functionality**: Research reports and analysis  
**Applicability assessment**: Not currently triggered. No research is distributed to customers or the public.  
**Required control**: None currently. If research is distributed, registration may be required.  
**Legal review needed**: Yes, before public distribution.

### 3.3 NSE/BSE Data Licensing

**Official source**: NSE/BSE data distribution rules and licensing agreements  
**Triggering functionality**: Market data usage  
**Applicability assessment**: Potentially applicable. If real market data is used (even for personal research), licensing terms may apply.  
**Required control**: Source provenance, licensing compliance, truthful data labels (LIVE_AUTHORIZED, DELAYED, HISTORICAL, SIMULATED, UNKNOWN).  
**Legal review needed**: Yes, for any real market data integration.

### 3.4 IT Act and Cybersecurity

**Official source**: Information Technology Act, 2000; CERT-In directions (April 2022)  
**Triggering functionality**: Data collection and processing  
**Applicability assessment**: Potentially applicable. The application collects and processes personal data (account info, research, trading records).  
**Required control**: Security controls, data protection, incident response.  
**Legal review needed**: Yes, for comprehensive compliance.

### 3.5 Digital Personal Data Protection Act (DPDP Act, 2023)

**Official source**: Digital Personal Data Protection Act, 2023 (and applicable rules)  
**Triggering functionality**: Personal data collection and processing  
**Applicability assessment**: Potentially applicable. The application collects personal information (account details, research, trading records).  
**Required control**: Privacy controls, consent management, data retention, deletion rights.  
**Legal review needed**: Yes, for comprehensive compliance.

## 4. Legal Review Gate

All high-impact legal questions must be reviewed by a qualified Indian securities/privacy lawyer before public commercial launch or regulated activity. The coding agent does not decide that legal permission is unnecessary.

## 5. Open Legal Questions

1. Does AI-generated research output constitute "investment advice" under SEBI regulations?
2. Does the application need SEBI registration if it is only used personally?
3. What are the NSE/BSE data licensing terms for personal research use?
4. Does the DPDP Act apply to a single-owner application with no external users?
5. What incident reporting obligations exist under CERT-In directions?

## 6. Disclaimer

This assessment is based on source-code inspection and publicly available regulatory information. It is not a legal opinion, regulatory certification, or compliance determination. Professional legal review is required before any commercial launch or regulated activity.