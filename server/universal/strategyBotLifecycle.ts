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
  rules?: { riskPercent?: unknown };
}

/**
 * Computes a stable, strategy-isolated bot identity and a safe lifecycle view.
 * This is metadata/readiness only: it never creates a worker, backtest or order.
 */
const ownDataField = (value: unknown, key: string): unknown => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
};

const blockedLifecycleResult = (error: string) => ({
  ready: false as const,
  botId: null,
  strategyId: null,
  state: 'BLOCKED' as const,
  errors: [error],
  intendedEnvironment: 'DEMO' as const,
  backtestingEnabled: false as const,
  executionEnabled: false as const
});

export function assessStrategyBotLifecycle(input: StrategyBotLifecycleInput) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return blockedLifecycleResult('A valid strategy lifecycle record is required.');
  }
  const rawId = ownDataField(input, 'id');
  const strategyId = typeof rawId === 'string' ? rawId.trim() : '';
  if (!strategyId || strategyId.length > 128 || /[\\u0000-\\u001f\\u007f]/.test(strategyId)) {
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
  const risk = validateStrategyRiskSettings(ownDataField(input, 'botSettings'));
  const errors = risk.errors.map((field) => 'Invalid or missing bot setting: ' + field);
  const rules = ownDataField(input, 'rules');
  const strategyRisk = ownDataField(rules, 'riskPercent');
  const strategyState = ownDataField(input, 'state');
  const riskMismatch = risk.ready && (typeof strategyRisk !== 'number' ||
    !Number.isFinite(strategyRisk) || strategyRisk !== risk.riskPercent);
  if (riskMismatch) errors.push('Strategy riskPercent does not match the effective bot risk setting.');
  let state: StrategyBotLifecycleState;

  if (strategyState === 'Failed' || strategyState === 'REAL Locked' ||
      strategyState === 'REAL Running' || strategyState === 'DEMO Running' ||
      strategyState === 'Backtesting') {
    state = 'BLOCKED';
    errors.push('This strategy state is not eligible for a bot runtime.');
  } else if (!risk.ready) {
    state = 'NEEDS_CONFIGURATION';
  } else if (riskMismatch) {
    state = 'BLOCKED';
  } else if (strategyState === 'Paused') {
    state = 'PAUSED';
  } else if (strategyState === 'Stopped') {
    state = 'STOPPED';
  } else if (strategyState === 'Draft') {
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
