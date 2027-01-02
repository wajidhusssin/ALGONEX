import { assessStrategyReadiness } from './strategyReadiness.ts';
import { assessStrategyBotLifecycle } from './strategyBotLifecycle.ts';
import { validateApprovedBacktestBinding } from './approvedBacktestBinding.ts';
import { assessBotWorkerHealth } from './botWorkerHealth.ts';

export interface StrategyBotReadinessInput {
  strategy: Record<string, unknown>;
  ownerUserId: string;
  snapshotId: string;
  approvedSnapshot: unknown;
  broker: {
    accountConnected: unknown;
    accountFresh: unknown;
    symbolMapped: unknown;
    symbolMetadataFresh: unknown;
    quoteFresh: unknown;
    historyReady: unknown;
    portfolioRiskReady: unknown;
  };
  worker?: {
    workerEnabled?: unknown;
    pauseRequested?: unknown;
    heartbeatAt?: unknown;
    nowMs?: number;
    staleAfterMs?: number;
  };
}

/**
 * Combines existing strategy, approval, broker-data and worker-health checks
 * into one read-only readiness report. It never stages a job, starts a worker,
 * runs a backtest, sends a broker command or places an order.
 */
export function assessStrategyBotReadiness(input: StrategyBotReadinessInput) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      status: 'BLOCKED' as const,
      preflightReady: false,
      blockers: ['Readiness request must be an object.'],
      checks: { strategyRulesReady: false, strategyBotConfigured: false, approvedSnapshotBound: false, brokerAccountConnected: false, brokerAccountFresh: false, symbolMappingVerified: false, symbolMetadataFresh: false, quoteFresh: false, historicalDataReady: false, portfolioRiskReady: false, workerHealth: 'DORMANT' as const },
      botId: null,
      snapshotId: null,
      workerRuntimeEnabled: false as const,
      jobStagingEnabled: false as const,
      schedulerEnabled: false as const,
      backtestingEnabled: false as const,
      executionEnabled: false as const,
      note: 'Malformed request rejected. No runtime or trading capability is enabled.'
    };
  }
  const strategy = input.strategy && typeof input.strategy === 'object' && !Array.isArray(input.strategy)
    ? input.strategy : {};
  const strategyReadiness = assessStrategyReadiness({
    instrument: strategy.instrument,
    timeframe: strategy.timeframe,
    description: strategy.description,
    rules: strategy.rules as never,
    sourceEvidence: strategy.sourceEvidence as never,
    botSettings: strategy.botSettings,
    executionSpec: strategy.executionSpec as never
  });
  const lifecycle = assessStrategyBotLifecycle({
    id: strategy.id,
    state: strategy.state,
    rules: strategy.rules as never,
    botSettings: strategy.botSettings
  });
  const binding = validateApprovedBacktestBinding({
    ownerUserId: input.ownerUserId,
    strategyId: typeof strategy.id === 'string' ? strategy.id : '',
    snapshotId: input.snapshotId,
    snapshot: input.approvedSnapshot,
    currentStrategy: strategy
  });
  const workerHealth = assessBotWorkerHealth(input.worker ?? { workerEnabled: false });

  const brokerLabels: Array<[keyof StrategyBotReadinessInput['broker'], string]> = [
    ['accountConnected', 'Broker account is not confirmed connected.'],
    ['accountFresh', 'Broker account state is missing or stale.'],
    ['symbolMapped', 'Strategy instrument has no verified broker symbol mapping.'],
    ['symbolMetadataFresh', 'Broker symbol metadata is missing or stale.'],
    ['quoteFresh', 'A fresh broker quote is unavailable.'],
    ['historyReady', 'Required historical market data is incomplete or unavailable.'],
    ['portfolioRiskReady', 'Account capital or existing-position portfolio risk could not be verified within the strategy risk limits.']
  ];
  const brokerBlockers = brokerLabels
    .filter(([key]) => input.broker?.[key] !== true)
    .map(([, message]) => message);
  // This preflight is deliberately a staging assessment, not a runtime
  // authorization. Any active, paused or stale worker state must block it.
  const workerBlockers = workerHealth.state === 'DORMANT'
    ? []
    : ['Worker runtime must remain dormant during preflight; active, paused or stale worker state is not accepted.'];

  const blockers = [
    ...strategyReadiness.missingRequirements,
    ...strategyReadiness.unsupportedRules,
    ...lifecycle.errors,
    ...binding.errors,
    ...brokerBlockers,
    ...workerBlockers
  ];
  const uniqueBlockers = [...new Set(blockers)];
  const preflightReady = uniqueBlockers.length === 0;

  return {
    status: preflightReady ? 'PREFLIGHT_READY' as const : 'BLOCKED' as const,
    preflightReady,
    blockers: uniqueBlockers,
    checks: {
      strategyRulesReady: strategyReadiness.status === 'RULES_REVIEW_REQUIRED',
      strategyBotConfigured: lifecycle.ready,
      approvedSnapshotBound: binding.ready,
      brokerAccountConnected: input.broker?.accountConnected === true,
      brokerAccountFresh: input.broker?.accountFresh === true,
      symbolMappingVerified: input.broker?.symbolMapped === true,
      symbolMetadataFresh: input.broker?.symbolMetadataFresh === true,
      quoteFresh: input.broker?.quoteFresh === true,
      historicalDataReady: input.broker?.historyReady === true,
      portfolioRiskReady: input.broker?.portfolioRiskReady === true,
      workerHealth: workerHealth.state
    },
    botId: lifecycle.botId,
    snapshotId: binding.ready ? input.snapshotId : null,
    workerRuntimeEnabled: false as const,
    jobStagingEnabled: false as const,
    schedulerEnabled: false as const,
    backtestingEnabled: false as const,
    executionEnabled: false as const,
    note: 'Preflight assessment only. A ready report does not authorize job staging, worker startup, backtesting, broker write access or order execution.'
  };
}
