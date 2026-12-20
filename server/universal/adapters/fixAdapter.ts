import { UnconfiguredPlatformAdapter } from './unconfiguredAdapter.ts';
import type { AdapterDescriptor } from '../types.ts';

export function createFixAdapter() {
  const hasFixEnv = Boolean(process.env.FIX_HOST && process.env.FIX_SENDER_COMP_ID && process.env.FIX_TARGET_COMP_ID);
  const descriptor: AdapterDescriptor = {
    adapterId: 'fix',
    platformId: 'fix',
    displayName: 'FIX 4.4 / 4.2 API',
    version: '0.1.0',
    priority: 4,
    integrationStatus: hasFixEnv ? 'REQUIRES_CREDENTIALS' : 'IN_DEVELOPMENT',
    transportSummary: 'TLS-encrypted FIX Session (Quote + Trade)',
    description:
      'Configurable institutional FIX connectivity framework supporting SenderCompID/TargetCompID sessions, heartbeats, sequence numbers, and ExecutionReport reconciliation.',
    setupRequirements: [
      'Obtain broker FIX conformance specs, TLS certificates, Quote/Trade host endpoints, SenderCompID, and TargetCompID.',
      'Pass broker FIX Rules of Engagement (ROE) certification before enabling execution.'
    ],
    limitations: [
      'In development: requires broker-provided FIX test credentials and ROE certification; never enabled without explicit capability validation.'
    ],
    capabilities: {
      marketOrders: true,
      limitOrders: true,
      stopOrders: true,
      stopLimitOrders: false,
      modifyPendingOrder: true,
      modifySLTP: false,
      partialClose: false,
      fullClose: true,
      cancelOrder: true,
      historicalCandles: false,
      supportedTimeframes: [],
      liveTicks: true,
      streamingWebSocket: false,
      accountSync: false,
      reconciliation: true,
      passwordlessPairing: false,
      oauthRequired: false,
      requiresBrokerApproval: true
    }
  };
  return new UnconfiguredPlatformAdapter(descriptor);
}
