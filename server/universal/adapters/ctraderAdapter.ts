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
      'Official Spotware cTrader Open API integration. OAuth authorization codes are exchanged server-side and tokens are encrypted in Neon PostgreSQL; account streaming and execution remain disabled until the Open API session layer is verified.',
    setupRequirements: hasAppCreds
      ? ['OAuth callback and encrypted Neon token persistence are implemented. Complete the Protobuf account-discovery/session layer and verify against a cTrader Demo account before enabling broker data or execution.']
      : ['Register an application on openapi.ctrader.com and configure CTRADER_CLIENT_ID and CTRADER_CLIENT_SECRET in server environment variables.'],
    limitations: [
      'Requires broker-enabled cTrader Open API app credentials and user OAuth 2.0 consent before connecting.'
    ],
    capabilities: {
      marketOrders: true,
      limitOrders: true,
      stopOrders: true,
      stopLimitOrders: true,
      modifyPendingOrder: true,
      modifySLTP: true,
      partialClose: true,
      fullClose: true,
      cancelOrder: true,
      historicalCandles: true,
      supportedTimeframes: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'],
      liveTicks: true,
      streamingWebSocket: true,
      accountSync: true,
      reconciliation: true,
      passwordlessPairing: false,
      oauthRequired: true,
      requiresBrokerApproval: true
    }
  };
  return new UnconfiguredPlatformAdapter(descriptor);
}
