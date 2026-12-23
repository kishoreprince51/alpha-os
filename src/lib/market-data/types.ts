/**
 * MARKET DATA ENGINEERING — canonical contract types.
 *
 * Every record moving through the department pipeline carries: instrument
 * identity, provider identity, BOTH timestamps (exchange + received),
 * an honest freshness classification and a validation status. The schema
 * follows the department specification; values are never fabricated.
 *
 * Freshness vocabulary (exactly the seven allowed):
 *   LIVE        verified feed within its configured freshness threshold
 *   DELAYED     provider explicitly identifies delayed data
 *   INDICATIVE  unofficial or indicative quote (never "exchange-certified")
 *   HISTORICAL  historical dataset record
 *   STALE       older than its configured threshold for its instrument/data type
 *   UNAVAILABLE no valid source
 *   CONFLICTED  sources disagree beyond configured tolerance
 *
 * NOTE on LIVE: with zero-budget free sources, NO adapter earns LIVE today —
 * MCP-CM is DELAYED (1–5 min crawl), Yahoo is DELAYED/INDICATIVE, TejHQ/MCP-BH
 * are HISTORICAL/EOD. Only an authorised real-time feed (TrueData/GFDL with
 * credentials + owner approval) could ever produce LIVE, and that path stays
 * disabled by default.
 */

export type Exchange = "NSE" | "BSE";
export type InstrumentType = "EQUITY" | "INDEX" | "FUTURE" | "OPTION";
export type DataType = "QUOTE" | "CANDLE" | "OPTION_CHAIN" | "CORPORATE_ACTION" | "CALENDAR";

/** The seven honest freshness classifications. */
export type Freshness =
  | "LIVE" | "DELAYED" | "INDICATIVE" | "HISTORICAL" | "STALE" | "UNAVAILABLE" | "CONFLICTED";

export type ValidationStatus = "PENDING" | "VALID" | "QUARANTINED" | "REJECTED";

/** Permission categories — enforcement gate for departmental consumption. */
export type PermissionCategory =
  | "INFORMATIONAL_ONLY" // NSE MCP — briefings/status/Q&A only
  | "RESEARCH_EOD" // TejHQ — research evidence, backtests
  | "UNOFFICIAL_DISPLAY" // Yahoo — labelled display, never orders
  | "RESTRICTED" // blocked/pending sources — nothing
  | "AUTHORISED_LIVE"; // paid vendor after owner approval — not active today

/** Canonical market-data record (normalisation target for every adapter). */
export interface CanonicalQuote {
  exchange: Exchange;
  symbol: string; // standardised: NSE trading symbol (RELIANCE, NIFTY 50 …)
  instrumentType: InstrumentType;
  dataType: "QUOTE";
  name?: string | null;
  ltp?: number | null;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  close?: number | null;
  prevClose?: number | null;
  volume?: number | null;
  changePct?: number | null;
  /** Exchange timestamp (UTC internally). */
  exchangeTs?: Date | null;
  /** When our adapter received it (UTC). */
  receivedTs: Date;
  source: string; // provider id (MarketDataSource.id)
  freshness: Freshness;
  isDelayed: boolean;
  delaySeconds?: number | null;
  isStale: boolean;
  validationStatus: ValidationStatus;
  /** Provider payload digest + endpoint + request id (provenance). */
  provenance: Record<string, unknown>;
}

export interface CanonicalBar {
  exchange: Exchange;
  symbol: string;
  timeframe: string; // 1m | 3m | 5m | 15m | 30m | 60m | 1d | 1w | 1M
  ts: Date; // candle open timestamp, UTC internally
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  source: string;
  /** true when the timeframe was derived by resampling, not provider-native */
  derived?: boolean;
  validationStatus: ValidationStatus;
  provenance: Record<string, unknown>;
}

export interface CanonicalOptionContract {
  exchange: Exchange;
  underlying: string; // NIFTY | BANKNIFTY | FINNIFTY | RELIANCE …
  instrumentType: "FUT" | "CE" | "PE";
  expiry: Date;
  strike?: number | null;
  lotSize?: number | null;
  ltp?: number | null;
  openInterest?: number | null;
  oiChange?: number | null;
  volume?: number | null;
  impliedVol?: number | null; // provider-supplied only
  exchangeTs?: Date | null;
  receivedTs: Date;
  source: string;
  validationStatus: ValidationStatus;
  provenance: Record<string, unknown>;
}

/** Adapter capability declaration (registry metadata, mirrored in DB seed). */
export interface AdapterCapability {
  id: string;
  name: string;
  category: "FREE_PUBLIC" | "FREE_DATASET" | "OPEN_SOURCE_LIB" | "PAID_VENDOR" | "RESTRICTED_ARCHIVE";
  adapterFile: string;
  transport: ("REST" | "WEBSOCKET" | "JSON_RPC_HTTP")[];
  exchanges: Exchange[];
  dataTypes: DataType[];
  latencyClass: "NEAR_REAL_TIME_DELAYED" | "DELAYED" | "EOD" | "INDICATIVE" | "NONE";
  historicalDepth: string;
  authRequired: boolean;
  isFree: boolean;
  requiresOwnerApproval: boolean;
  permissionCategory: PermissionCategory;
  rateLimitNote: string;
  docsUrl: string;
  licenceNote: string;
  integrationStatus:
    | "OPERATIONAL" // endpoint verified live + adapter implemented
    | "VERIFIED_RESTRICTED" // endpoint verified but usage restricted (informational-only enforcement)
    | "INTERFACE_ONLY" // adapter interface implemented; underlying endpoint not usable from this network
    | "CREDENTIALS_REQUIRED" // paid vendor; disabled until credentials + owner approval
    | "BLOCKED_NETWORK" // endpoint refuses datacentre clients (403) — honest status
    | "DISABLED_PENDING_REVIEW";
  notes: string;
}

/** Validation rule result. */
export interface RuleResult {
  rule: string; // e.g. OHLC_VIOLATION
  severity: "CRITICAL" | "WARNING";
  passed: boolean;
  message: string;
}

export interface ValidationResult {
  status: ValidationStatus;
  rules: RuleResult[];
  failedCritical: string[];
  failedWarnings: string[];
}

/** Feed-event kinds (connection monitor). */
export type FeedEventKind =
  | "REQUEST_OK" | "REQUEST_ERROR" | "RATE_LIMITED" | "TIMEOUT" | "RECONNECT"
  | "DISABLED_NOTICE" | "VALIDATION_REJECT" | "SESSION_STATUS";
