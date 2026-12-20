import { UnconfiguredPlatformAdapter } from './unconfiguredAdapter.ts';
import type { AdapterDescriptor } from '../types.ts';

export function createOfficialApiAdapter() {
  const descriptor: AdapterDescriptor = {
    adapterId: 'official_api',
    platformId: 'official_api',
    displayName: 'Official Broker REST/WS APIs',
    version: '0.1.0',
    priority: 5,
    integrationStatus: 'IN_DEVELOPMENT',
    transportSummary: 'Broker-Documented Official REST + WebSocket APIs',
    description:
      'Extensible adapter slot for brokers publishing official, documented REST/WebSocket trading APIs. Each broker is certified and enabled independently.',
    setupRequirements: [
      'Implement a dedicated adapter using the target broker’s official documented SDK/API.',
      'Declare verified broker capabilities and pass tenant isolation + 2.0% risk engine tests.'
    ],
    limitations: [
      'No undocumented APIs, scraping, or browser session extraction permitted. Individual brokers must be implemented and tested before appearing as available.'
    ],
    capabilities: {
      marketOrders: false,
      limitOrders: false,
      stopOrders: false,
      stopLimitOrders: false,
      modifyPendingOrder: false,
      modifySLTP: false,
      partialClose: false,
      fullClose: false,
      cancelOrder: false,
      historicalCandles: false,
      supportedTimeframes: [],
      liveTicks: false,
      streamingWebSocket: false,
      accountSync: false,
      reconciliation: false,
      passwordlessPairing: false,
      oauthRequired: false,
      requiresBrokerApproval: true
    }
  };
  return new UnconfiguredPlatformAdapter(descriptor);
}
