import { PaperBrokerAdapter } from "./paper-adapter";

/**
 * Common Broker Adapter Interface
 *
 * All broker adapters (paper, live, sandbox) must implement this contract.
 * Live trading remains disabled by default; this interface defines the shape
 * for future broker integrations without enabling them.
 *
 * Licence: Patterns adapted from openalgo (AGPL-3.0) and lumibot (MIT).
 * Implementation is original to Alpha OS.
 */

export interface BrokerCredentials {
  apiKey?: string;
  apiSecret?: string;
  accessToken?: string;
  refreshToken?: string;
  brokerId: string;
  environment: "sandbox" | "live";
}

export interface BrokerOrderRequest {
  symbol: string;
  exchange: string;
  side: "BUY" | "SELL";
  orderType: "MARKET" | "LIMIT" | "STOP_MARKET" | "STOP_LIMIT";
  quantity: number;
  price?: number;
  triggerPrice?: number;
  product: "INTRADAY" | "DELIVERY" | "CNC" | "MIS" | "NRML";
  validity: "DAY" | "IOC" | "GTC";
  tag?: string;
}

export interface BrokerOrderResponse {
  orderId: string;
  status: "PENDING" | "OPEN" | "FILLED" | "PARTIALLY_FILLED" | "REJECTED" | "CANCELLED";
  filledQuantity: number;
  averagePrice: number;
  message?: string;
  timestamp: string;
}

export interface BrokerPosition {
  symbol: string;
  exchange: string;
  quantity: number;
  averagePrice: number;
  lastPrice: number;
  unrealizedPnl: number;
  realizedPnl: number;
  product: string;
}

export interface BrokerHolding {
  symbol: string;
  exchange: string;
  quantity: number;
  averagePrice: number;
  lastPrice: number;
  currentValue: number;
}

export interface BrokerFunds {
  availableCash: number;
  usedMargin: number;
  totalMargin: number;
  collateral: number;
}

export interface BrokerQuote {
  symbol: string;
  exchange: string;
  lastPrice: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  timestamp: string;
}

export interface BrokerHealth {
  connected: boolean;
  latencyMs: number;
  lastChecked: string;
  error?: string;
}

/**
 * Common broker adapter contract.
 * Every broker adapter must implement all methods.
 */
export interface BrokerAdapter {
  /** Broker identifier (e.g., "paper", "zerodha", "dhan") */
  readonly brokerId: string;

  /** Whether this adapter supports live trading */
  readonly supportsLive: boolean;

  /** Connect to the broker with credentials */
  connect(credentials: BrokerCredentials): Promise<boolean>;

  /** Disconnect from the broker */
  disconnect(): Promise<void>;

  /** Check broker health and connectivity */
  health(): Promise<BrokerHealth>;

  /** Place an order */
  placeOrder(order: BrokerOrderRequest): Promise<BrokerOrderResponse>;

  /** Modify an existing order */
  modifyOrder(orderId: string, modifications: Partial<BrokerOrderRequest>): Promise<BrokerOrderResponse>;

  /** Cancel an order */
  cancelOrder(orderId: string): Promise<boolean>;

  /** Get order status */
  getOrderStatus(orderId: string): Promise<BrokerOrderResponse>;

  /** Get all open orders */
  getOpenOrders(): Promise<BrokerOrderResponse[]>;

  /** Get all positions */
  getPositions(): Promise<BrokerPosition[]>;

  /** Get all holdings */
  getHoldings(): Promise<BrokerHolding[]>;

  /** Get available funds */
  getFunds(): Promise<BrokerFunds>;

  /** Get market quote for a symbol */
  getQuote(symbol: string, exchange: string): Promise<BrokerQuote>;

  /** Reconcile positions with broker state */
  reconcile(): Promise<{ matched: boolean; discrepancies: string[] }>;
}

/**
 * Factory for creating broker adapters.
 * Live adapters are only available when LIVE_TRADING_ENABLED=true.
 */
export function createBrokerAdapter(brokerId: string): BrokerAdapter | null {
  if (brokerId === "paper") {
    // Paper broker is always available
    return new PaperBrokerAdapter();
  }

  // Live brokers require explicit authorization
  const liveEnabled = process.env.LIVE_TRADING_ENABLED === "true";
  if (!liveEnabled) {
    return null;
  }

  // Live broker adapters would be registered here
  // when LIVE_TRADING_ENABLED=true and proper credentials are configured
  return null;
}
