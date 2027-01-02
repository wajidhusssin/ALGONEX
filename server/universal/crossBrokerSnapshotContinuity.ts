export interface CrossBrokerSnapshotContinuityInput {
  initial: {
    ownerUserId: string;
    portfolioRef: string;
    mappingUpdatedAt: string;
    strategyUpdatedAt: string;
    ctraderConnectionCreatedAt: string;
    ctraderTokenUpdatedAt: string;
    ctraderTokenExpiresAt: string;
    mt5InventoryIdentity: string;
  };
  current: {
    ownerUserId: string;
    portfolioRef: string;
    mappingUpdatedAt: string;
    strategyUpdatedAt: string;
    ctraderConnectionCreatedAt: string;
    ctraderTokenUpdatedAt: string;
    ctraderTokenExpiresAt: string;
    mt5InventoryIdentity: string;
  };
  nowMs: number;
}

export function assessCrossBrokerSnapshotContinuity(input: CrossBrokerSnapshotContinuityInput) {
  const keys = ['ownerUserId', 'portfolioRef', 'mappingUpdatedAt', 'strategyUpdatedAt', 'ctraderConnectionCreatedAt', 'ctraderTokenUpdatedAt', 'ctraderTokenExpiresAt', 'mt5InventoryIdentity'] as const;
  for (const key of keys) {
    const before = input.initial[key];
    const after = input.current[key];
    if (typeof before !== 'string' || !before || typeof after !== 'string' || !after) {
      return { ready: false as const, reason: 'The combined assessment snapshot identity is incomplete; retry after refreshing broker data.' };
    }
    if (before !== after) {
      return { ready: false as const, reason: 'Owner mapping, strategy, cTrader OAuth credentials or MT5 inventory changed during assessment; no combined readiness result is valid.' };
    }
  }
  const initialExpiry = Date.parse(input.initial.ctraderTokenExpiresAt);
  const currentExpiry = Date.parse(input.current.ctraderTokenExpiresAt);
  if (!Number.isFinite(input.nowMs) || !Number.isFinite(initialExpiry) || !Number.isFinite(currentExpiry) ||
      initialExpiry <= input.nowMs || currentExpiry <= input.nowMs) {
    return { ready: false as const, reason: 'The cTrader OAuth access token is expired or its expiry evidence is invalid; reconnect and retry the assessment.' };
  }
  return { ready: true as const, reason: 'Owner mapping, strategy, active cTrader OAuth credentials and MT5 inventory remained unchanged during assessment.' };
}
