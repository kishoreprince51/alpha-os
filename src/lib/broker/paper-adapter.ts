import type {
  BrokerAdapter,
  BrokerCredentials,
  BrokerOrderRequest,
  BrokerOrderResponse,
  BrokerPosition,
  BrokerHolding,
  BrokerFunds,
  BrokerQuote,
  BrokerHealth,
} from "./adapter";

/**
 * Paper Broker Adapter
 *
 * Implements the common broker contract for paper (simulated) trading.
 * All operations are simulated; no real broker connection is made.
 * This is the default and only active broker when live trading is disabled.
 */
export class PaperBrokerAdapter implements BrokerAdapter {
  readonly brokerId = "paper";
  readonly supportsLive = false;

  private connected = false;
  private orders: Map<string, BrokerOrderResponse> = new Map();
  private orderIdCounter = 0;

  async connect(_credentials: BrokerCredentials): Promise<boolean> {
    this.connected = true;
    return true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async health(): Promise<BrokerHealth> {
    return {
      connected: this.connected,
      latencyMs: 0,
      lastChecked: new Date().toISOString(),
    };
  }

  async placeOrder(order: BrokerOrderRequest): Promise<BrokerOrderResponse> {
    if (!this.connected) {
      throw new Error("Paper broker not connected");
    }

    const orderId = `PAPER-${++this.orderIdCounter}`;
    const response: BrokerOrderResponse = {
      orderId,
      status: "PENDING",
      filledQuantity: 0,
      averagePrice: 0,
      message: "SIMULATED ORDER — paper trading only",
      timestamp: new Date().toISOString(),
    };

    this.orders.set(orderId, response);
    return response;
  }

  async modifyOrder(orderId: string, _modifications: Partial<BrokerOrderRequest>): Promise<BrokerOrderResponse> {
    const order = this.orders.get(orderId);
    if (!order) {
      throw new Error(`Order ${orderId} not found`);
    }
    return order;
  }

  async cancelOrder(orderId: string): Promise<boolean> {
    const order = this.orders.get(orderId);
    if (!order) return false;
    order.status = "CANCELLED";
    return true;
  }

  async getOrderStatus(orderId: string): Promise<BrokerOrderResponse> {
    const order = this.orders.get(orderId);
    if (!order) {
      throw new Error(`Order ${orderId} not found`);
    }
    return order;
  }

  async getOpenOrders(): Promise<BrokerOrderResponse[]> {
    return Array.from(this.orders.values()).filter(
      (o) => o.status === "PENDING" || o.status === "OPEN"
    );
  }

  async getPositions(): Promise<BrokerPosition[]> {
    return [];
  }

  async getHoldings(): Promise<BrokerHolding[]> {
    return [];
  }

  async getFunds(): Promise<BrokerFunds> {
    return {
      availableCash: 0,
      usedMargin: 0,
      totalMargin: 0,
      collateral: 0,
    };
  }

  async getQuote(_symbol: string, _exchange: string): Promise<BrokerQuote> {
    throw new Error("Paper broker does not provide live quotes. Use market data service.");
  }

  async reconcile(): Promise<{ matched: boolean; discrepancies: string[] }> {
    return { matched: true, discrepancies: [] };
  }
}
