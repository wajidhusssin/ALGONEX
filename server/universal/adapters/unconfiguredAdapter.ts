import {
  UniversalGatewayError,
  type AdapterConnectionStatus,
  type AdapterDescriptor,
  type BrokerAdapter
} from '../types.ts';

/**
 * Abstract base for adapters that are honestly declared as REQUIRES_CREDENTIALS
 * or IN_DEVELOPMENT — never pretends to be connected or simulates market/order data.
 */
export class UnconfiguredPlatformAdapter implements BrokerAdapter {
  readonly descriptor: AdapterDescriptor;

  constructor(descriptor: AdapterDescriptor) {
    this.descriptor = descriptor;
  }

  private notReady(action: string): never {
    throw new UniversalGatewayError(
      501,
      this.descriptor.integrationStatus === 'REQUIRES_CREDENTIALS'
        ? 'CREDENTIALS_REQUIRED'
        : 'ADAPTER_NOT_READY',
      `${this.descriptor.displayName} cannot perform "${action}": ${this.descriptor.setupRequirements.join(' ')}`
    );
  }

  async connect() { return this.notReady('connect'); }
  async authenticate() { return this.notReady('authenticate'); }
  async disconnect() { return { disconnected: true }; }
  async getConnectionStatus(): Promise<AdapterConnectionStatus> {
    return {
      adapterId: this.descriptor.adapterId,
      platformId: this.descriptor.platformId,
      integrationStatus: this.descriptor.integrationStatus,
      connectedTerminals: 0,
      totalTerminals: 0,
      feedHealthy: false,
      lastHeartbeatUtc: null,
      message: this.descriptor.limitations[0] || 'Not yet configured.'
    };
  }
  async getAccounts() { return []; }
  async getAccountInfo() { return this.notReady('getAccountInfo'); }
  async getSymbols() { return []; }
  async getSymbolSpecifications() { return null; }
  async subscribeMarketData() { return this.notReady('subscribeMarketData'); }
  async unsubscribeMarketData() { return { unsubscribed: [] }; }
  async getHistoricalCandles() { return { source: 'UNAVAILABLE', candles: [], updatedAtUtc: null }; }
  async getOpenPositions() { return []; }
  async getPendingOrders() { return []; }
  async getTradeHistory() { return []; }
  async placeOrder() { return this.notReady('placeOrder'); }
  async modifyOrder() { return this.notReady('modifyOrder'); }
  async cancelOrder() { return this.notReady('cancelOrder'); }
  async modifyPosition() { return this.notReady('modifyPosition'); }
  async closePosition() { return this.notReady('closePosition'); }
  async reconcileAccount() { return this.notReady('reconcileAccount'); }
  async getExecutionStatus() { return this.notReady('getExecutionStatus'); }
  async applyGlobalEmergencyStop() { /* No active sessions on unconfigured adapter */ }
  async applyGlobalRealLock() { /* REAL remains locked globally */ }
}
