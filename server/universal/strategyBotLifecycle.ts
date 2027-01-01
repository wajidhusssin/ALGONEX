import { validateStrategyRiskSettings } from './strategyRiskSettings.ts';

export type StrategyBotLifecycleState =
  | 'NEEDS_CONFIGURATION'
  | 'CONFIGURED_DRAFT'
  | 'PAUSED'
  | 'STOPPED'
  | 'BLOCKED';

export interface StrategyBotLifecycleInput {
  id?: unknown;
  state?: unknown;
  botSettings?: unknown;
}

/**
 * Computes a stable, strategy-isolated bot identity and a safe lifecycle view.
 * This is metadata/readiness only: it never creates a worker, backtest or order.
 */
export function assessStrategyBotLifecycle(input: StrategyBotLifecycleInput) {
  const strategyId = typeof input.id === 'string' ? input.id.trim() : '';
  if (!strategyId) {
    return {
      ready: false as const,
      botId: null,
      strategyId: null,
      state: 'BLOCKED' as const,
      errors: ['A persisted strategy ID is required for an independent bot identity.'],
      intendedEnvironment: 'DEMO' as const,
      backtestingEnabled: false as const,
      executionEnabled: false as const
    };
  }

  // Strategy IDs are already persisted and unique; prefixing preserves a collision-free mapping.
  const botId = 'ALG-BOT-' + strategyId;
  const risk = validateStrategyRiskSettings(input.botSettings);
  const errors = risk.errors.map((field) => 'Invalid or missing bot setting: ' + field);
  const strategyRisk = (input as StrategyBotLifecycleInput & { rules?: { riskPercent?: unknown } }).rules?.riskPercent;
  const riskMismatch = risk.ready && (typeof strategyRisk !== 'number' ||
    !Number.isFinite(strategyRisk) || strategyRisk !== risk.riskPercent);
  if (riskMismatch) errors.push('Strategy riskPercent does not match the effective bot risk setting.');
  let state: StrategyBotLifecycleState;

  if (input.state === 'Failed' || input.state === 'REAL Locked' ||
      input.state === 'REAL Running' || input.state === 'DEMO Running' ||
      input.state === 'Backtesting') {
    state = 'BLOCKED';
    errors.push('This strategy state is not eligible for a bot runtime.');
  } else if (!risk.ready) {
    state = 'NEEDS_CONFIGURATION';
  } else if (riskMismatch) {
    state = 'BLOCKED';
  } else if (input.state === 'Paused') {
    state = 'PAUSED';
  } else if (input.state === 'Stopped') {
    state = 'STOPPED';
  } else if (input.state === 'Draft') {
    state = 'CONFIGURED_DRAFT';
  } else {
    state = 'BLOCKED';
    errors.push('Unknown strategy lifecycle state; fail closed.');
  }

  return {
    ready: state === 'CONFIGURED_DRAFT' || state === 'PAUSED' || state === 'STOPPED',
    botId,
    strategyId,
    state,
    errors,
    intendedEnvironment: 'DEMO' as const,
    backtestingEnabled: false as const,
    executionEnabled: false as const,
    note: 'Independent bot identity and configuration status only. No worker, broker command, backtest or order is started.'
  };
}
