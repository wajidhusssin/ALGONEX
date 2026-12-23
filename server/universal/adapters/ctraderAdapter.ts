import { UnconfiguredPlatformAdapter } from './unconfiguredAdapter.ts';
import type { AdapterDescriptor } from '../types.ts';

export function createCTraderAdapter() {
  const hasAppCreds = Boolean(process.env.CTRADER_CLIENT_ID && process.env.CTRADER_CLIENT_SECRET);
  const descriptor: AdapterDescriptor = {
    adapterId: 'ctrader',
    platformId: 'ctrader',
    displayName: 'cTrader Open API',
    version: '0.2.0',
    priority: 3,
    integrationStatus: hasAppCreds ? 'IN_DEVELOPMENT' : 'REQUIRES_CREDENTIALS',
    transportSummary: 'Official cTrader Open API (OAuth 2.0 + Protobuf/JSON WS)',
    description:
      'Official Spotware cTrader Open API integration. OAuth authorization codes are exchanged server-side and tokens are encrypted in Neon PostgreSQL. Read-only DEMO account discovery is implemented; market streaming and all execution remain disabled pending verified session testing.',
    setupRequirements: hasAppCreds
      ? ['OAuth callback, encrypted Neon token persistence, and read-only DEMO account discovery are implemented. Verify with an approved cTrader DEMO authorization, then add account-scoped symbol discovery and streaming.']
      : ['Register an application on openapi.ctrader.com and configure CTRADER_CLIENT_ID and CTRADER_CLIENT_SECRET in server environment variables.'],
    limitations: [
      'Requires broker-enabled cTrader Open API app credentials and user OAuth 2.0 consent before connecting.'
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
      supportedTimeframes: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'],
      liveTicks: false,
      streamingWebSocket: false,
      accountSync: false,
      reconciliation: false,
      passwordlessPairing: false,
      oauthRequired: true,
      requiresBrokerApproval: true
    }
  };
  return new UnconfiguredPlatformAdapter(descriptor);
}
