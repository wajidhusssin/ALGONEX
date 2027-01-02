import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBotOperatorControl } from './botOperatorLifecycleControl.ts';

const input = {
  ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1',
  currentState: 'CONFIGURED_DRAFT', action: 'PAUSE',
  workerEnabled: false, backtestingEnabled: false, executionEnabled: false,
  strategyReady: true
};

test('pauses a configured bot as lifecycle intent without enabling runtime', () => {
  const result = validateBotOperatorControl(input);
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.transition.lifecycleState, 'PAUSED');
    assert.equal(result.transition.pauseRequested, true);
    assert.equal(result.transition.workerEnabled, false);
    assert.equal(result.transition.workerRuntimeEnabled, false);
    assert.equal(result.transition.schedulerEnabled, false);
    assert.equal(result.transition.backtestingEnabled, false);
    assert.equal(result.transition.executionEnabled, false);
    assert.equal(result.transition.startsWorker, false);
    assert.equal(result.transition.dispatchesJobs, false);
    assert.equal(result.transition.sendsBrokerCommands, false);
  }
});

test('stops configured and paused bots without worker or broker activity', () => {
  for (const currentState of ['CONFIGURED_DRAFT', 'PAUSED', 'STOPPED', 'NEEDS_CONFIGURATION']) {
    const result = validateBotOperatorControl({ ...input, currentState, action: 'STOP' });
    assert.equal(result.valid, true);
    if (result.valid) {
      assert.equal(result.transition.lifecycleState, 'STOPPED');
      assert.equal(result.transition.pauseRequested, true);
    }
  }
});

test('returns paused or stopped bots to a configured draft only when strategy readiness passes', () => {
  for (const currentState of ['PAUSED', 'STOPPED']) {
    const result = validateBotOperatorControl({ ...input, currentState, action: 'RETURN_TO_DRAFT', strategyReady: true });
    assert.equal(result.valid, true);
    if (result.valid) {
      assert.equal(result.transition.lifecycleState, 'CONFIGURED_DRAFT');
      assert.equal(result.transition.pauseRequested, false);
      assert.equal(result.transition.workerEnabled, false);
    }
  }
  assert.equal(validateBotOperatorControl({ ...input, currentState: 'PAUSED', action: 'RETURN_TO_DRAFT', strategyReady: false }).valid, false);
});

test('blocks invalid transitions and attempts to change blocked bot records', () => {
  assert.equal(validateBotOperatorControl({ ...input, currentState: 'NEEDS_CONFIGURATION', action: 'PAUSE' }).valid, false);
  assert.equal(validateBotOperatorControl({ ...input, currentState: 'BLOCKED', action: 'STOP' }).valid, false);
  assert.equal(validateBotOperatorControl({ ...input, currentState: 'CONFIGURED_DRAFT', action: 'RETURN_TO_DRAFT' }).valid, false);
});

test('fails closed if any runtime, backtest or execution gate is not explicitly false', () => {
  assert.equal(validateBotOperatorControl({ ...input, workerEnabled: true }).valid, false);
  assert.equal(validateBotOperatorControl({ ...input, backtestingEnabled: true }).valid, false);
  assert.equal(validateBotOperatorControl({ ...input, executionEnabled: true }).valid, false);
  assert.equal(validateBotOperatorControl({ ...input, workerEnabled: null }).valid, false);
});

test('rejects malformed owner, strategy and bot identities and unsupported actions', () => {
  assert.equal(validateBotOperatorControl({ ...input, ownerId: '../owner' }).valid, false);
  assert.equal(validateBotOperatorControl({ ...input, strategyId: '' }).valid, false);
  assert.equal(validateBotOperatorControl({ ...input, botId: 'bad id' }).valid, false);
  assert.equal(validateBotOperatorControl({ ...input, action: 'START' }).valid, false);
});
