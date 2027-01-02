export interface CrossBrokerPortfolioReadinessInput {
  combinedRisk: { ready: boolean; reason?: string } | null;
  mt5RiskReady: boolean;
  ctraderRiskReady: boolean;
}

/** Fail-closed composition of both broker preflights and the cross-broker inventory assessment. */
export function assessCrossBrokerPortfolioReadiness(input: CrossBrokerPortfolioReadinessInput) {
  const blockers: string[] = [];
  if (input.mt5RiskReady !== true) blockers.push('MT5 portfolio risk and durable equity-history evidence are not ready.');
  if (input.ctraderRiskReady !== true) blockers.push('cTrader portfolio risk, quote freshness and durable equity-history evidence are not ready.');
  if (input.combinedRisk?.ready !== true) blockers.push(input.combinedRisk?.reason || 'Combined MT5/cTrader exposure evidence is unavailable.');
  const ready = blockers.length === 0;
  return {
    ready,
    blockers,
    readOnly: true as const,
    tradingReady: false as const,
    brokerWritesEnabled: false as const,
    workerRuntimeEnabled: false as const,
    schedulerEnabled: false as const,
    backtestingEnabled: false as const,
    tradingEnabled: false as const,
    executionEnabled: false as const
  };
}
