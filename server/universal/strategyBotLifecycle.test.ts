import test from 'node:test';
import assert from 'node:assert/strict';
import { assessStrategyBotLifecycle } from './strategyBotLifecycle.ts';

const settings = {
  riskMode: 'MANUAL',
  manualRiskPerTradePercent: 0.5,
  maxRiskPerTradePercent: 1,
  dailyLossLimitPercent: 2,
  maxDrawdownPercent: 5,
  maxOpenPositions: 1,
  executionTimeframe: 'M15',
  takeProfitMode: 'AUTO',
  autoRiskRewardRatio: 2,
  manualStopLossPips: 20,
  manualTakeProfitPips: null
};

test('creates a stable independent bot identity for each persisted strategy', () => {
  const first = assessStrategyBotLifecycle({ id: 'strategy-a', state: 'Draft', rules: { riskPercent: 0.5 }, botSettings: settings });
  const repeat = assessStrategyBotLifecycle({ id: 'strategy-a', state: 'Draft', rules: { riskPercent: 0.5 }, botSettings: settings });
  const second = assessStrategyBotLifecycle({ id: 'strategy-b', state: 'Draft', rules: { riskPercent: 0.5 }, botSettings: settings });
  assert.equal(first.botId, repeat.botId);
  assert.notEqual(first.botId, second.botId);
  assert.equal(first.strategyId, 'strategy-a');
});

test('valid configured draft is identified but cannot backtest or execute', () => {
  const result = assessStrategyBotLifecycle({ id: 'strategy-a', state: 'Draft', rules: { riskPercent: 0.5 }, botSettings: settings });
  assert.equal(result.state, 'CONFIGURED_DRAFT');
  assert.equal(result.ready, true);
  assert.equal(result.intendedEnvironment, 'DEMO');
  assert.equal(result.backtestingEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('missing risk settings require configuration', () => {
  const result = assessStrategyBotLifecycle({ id: 'strategy-a', state: 'Draft' });
  assert.equal(result.state, 'NEEDS_CONFIGURATION');
  assert.equal(result.ready, false);
  assert.ok(result.errors.some((error) => error.includes('manualStopLossPips')));
  assert.equal(result.executionEnabled, false);
});

test('paused and stopped bots retain identity without becoming executable', () => {
  for (const strategyState of ['Paused', 'Stopped']) {
    const result = assessStrategyBotLifecycle({ id: 'strategy-a', state: strategyState, rules: { riskPercent: 0.5 }, botSettings: settings });
    assert.equal(result.state, strategyState.toUpperCase());
    assert.equal(result.ready, true);
    assert.equal(result.executionEnabled, false);
  }
});

test('running, real and failed strategy states fail closed', () => {
  for (const strategyState of ['DEMO Running', 'REAL Running', 'REAL Locked', 'Backtesting', 'Failed']) {
    const result = assessStrategyBotLifecycle({ id: 'strategy-a', state: strategyState, rules: { riskPercent: 0.5 }, botSettings: settings });
    assert.equal(result.state, 'BLOCKED');
    assert.equal(result.ready, false);
    assert.equal(result.backtestingEnabled, false);
    assert.equal(result.executionEnabled, false);
  }
});

test('missing persisted strategy identity is blocked', () => {
  const result = assessStrategyBotLifecycle({ state: 'Draft', rules: { riskPercent: 0.5 }, botSettings: settings });
  assert.equal(result.state, 'BLOCKED');
  assert.equal(result.botId, null);
  assert.equal(result.executionEnabled, false);
});

test('unknown lifecycle values fail closed', () => {
  const result = assessStrategyBotLifecycle({ id: 'strategy-a', state: 'ARMED', rules: { riskPercent: 0.5 }, botSettings: settings });
  assert.equal(result.state, 'BLOCKED');
  assert.ok(result.errors.some((error) => error.includes('Unknown strategy lifecycle')));
});


test('strategy bot registry blocks inconsistent strategy and effective bot risk', () => {
  const manualMismatch = assessStrategyBotLifecycle({
    id: 'strategy-risk-mismatch',
    state: 'Draft',
    rules: { riskPercent: 1 },
    botSettings: settings
  });
  assert.equal(manualMismatch.state, 'BLOCKED');
  assert.equal(manualMismatch.ready, false);
  assert.ok(manualMismatch.errors.some(error => error.includes('does not match')));
  assert.equal(manualMismatch.executionEnabled, false);
  assert.equal(manualMismatch.backtestingEnabled, false);

  const botManagedMismatch = assessStrategyBotLifecycle({
    id: 'strategy-risk-mismatch-managed',
    state: 'Draft',
    rules: { riskPercent: 0.5 },
    botSettings: { ...settings, riskMode: 'BOT_MANAGED', maxRiskPerTradePercent: 1 }
  });
  assert.equal(botManagedMismatch.state, 'BLOCKED');
  assert.equal(botManagedMismatch.ready, false);
});

test('strategy bot registry accepts risk that matches the effective bot setting', () => {
  const result = assessStrategyBotLifecycle({
    id: 'strategy-risk-match',
    state: 'Draft',
    rules: { riskPercent: 0.5 },
    botSettings: settings
  });
  assert.equal(result.state, 'CONFIGURED_DRAFT');
  assert.equal(result.ready, true);
});


test('malformed lifecycle containers fail closed without throwing', () => {
  for (const input of [null, undefined, 0, 'Draft', [], new Date()]) {
    const result = assessStrategyBotLifecycle(input as never);
    assert.equal(result.state, 'BLOCKED');
    assert.equal(result.ready, false);
    assert.equal(result.executionEnabled, false);
    assert.equal(result.backtestingEnabled, false);
  }
});

test('does not invoke accessor-backed lifecycle fields', () => {
  let getterCalls = 0;
  const input = Object.defineProperties({}, {
    id: { enumerable: true, get() { getterCalls += 1; throw new Error('id getter must not run'); } },
    state: { enumerable: true, get() { getterCalls += 1; throw new Error('state getter must not run'); } },
    botSettings: { enumerable: true, get() { getterCalls += 1; throw new Error('settings getter must not run'); } }
  });
  const result = assessStrategyBotLifecycle(input as never);
  assert.equal(result.state, 'BLOCKED');
  assert.equal(result.executionEnabled, false);
  assert.equal(getterCalls, 0);
});

test('rejects control characters and oversized strategy identities', () => {
  for (const id of ['strategy\\nunsafe', 'x'.repeat(129)]) {
    const result = assessStrategyBotLifecycle({ id, state: 'Draft', rules: { riskPercent: 0.5 }, botSettings: settings });
    assert.equal(result.state, 'BLOCKED');
    assert.equal(result.botId, null);
    assert.equal(result.executionEnabled, false);
  }
});

test('does not invoke accessor-backed nested risk fields', () => {
  let getterCalls = 0;
  const rules = Object.defineProperty({}, 'riskPercent', {
    enumerable: true,
    get() { getterCalls += 1; throw new Error('risk getter must not run'); }
  });
  const result = assessStrategyBotLifecycle({ id: 'strategy-a', state: 'Draft', rules, botSettings: settings } as never);
  assert.equal(result.state, 'BLOCKED');
  assert.equal(result.ready, false);
  assert.equal(getterCalls, 0);
});
