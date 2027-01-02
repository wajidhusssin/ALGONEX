export interface CrossBrokerSnapshotContinuityInput {
  initial: {
    ownerUserId: string;
    portfolioRef: string;
    mappingUpdatedAt: string;
    strategyUpdatedAt: string;
    ctraderConnectionCreatedAt: string;
    mt5InventoryIdentity: string;
  };
  current: {
    ownerUserId: string;
    portfolioRef: string;
    mappingUpdatedAt: string;
    strategyUpdatedAt: string;
    ctraderConnectionCreatedAt: string;
    mt5InventoryIdentity: string;
  };
}

export function assessCrossBrokerSnapshotContinuity(input: CrossBrokerSnapshotContinuityInput) {
  const keys = ['ownerUserId', 'portfolioRef', 'mappingUpdatedAt', 'strategyUpdatedAt', 'ctraderConnectionCreatedAt', 'mt5InventoryIdentity'] as const;
  for (const key of keys) {
    const before = input.initial[key];
    const after = input.current[key];
    if (typeof before !== 'string' || !before || typeof after !== 'string' || !after) {
      return { ready: false as const, reason: 'The combined assessment snapshot identity is incomplete; retry after refreshing broker data.' };
    }
    if (before !== after) {
      return { ready: false as const, reason: 'Owner mapping, strategy, broker session or MT5 inventory changed during assessment; no combined readiness result is valid.' };
    }
  }
  return { ready: true as const, reason: 'Owner mapping, strategy, broker session and MT5 inventory remained unchanged during assessment.' };
}
