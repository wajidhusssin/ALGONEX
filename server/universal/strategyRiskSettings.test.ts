import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStrategyRiskSettings } from './strategyRiskSettings.ts';

const valid = {
  riskMode: 'MANUAL', manualRiskPerTradePercent: 0.5, maxRiskPerTradePercent: 1,
  dailyLossLimitPercent: 2, maxDrawdownPercent: 5, maxOpenPositions: 1,
  executionTimeframe: 'M15', takeProfitMode: 'AUTO', autoRiskRewardRatio: 2,
  manualStopLossPips: 20, manualTakeProfitPips: null
};

test('requires explicit structured stop distance and derives automatic target from configured ratio', () => {
  const result = validateStrategyRiskSettings(valid);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.stopLossPips, 20);
    assert.equal(result.takeProfitPips, 40);
    assert.equal(result.riskPercent, 0.5);
    assert.equal(result.backtestingEnabled, false);
  }
});

test('uses manually specified target only in MANUAL mode', () => {
  const result = validateStrategyRiskSettings({ ...valid, takeProfitMode: 'MANUAL', manualTakeProfitPips: 35 });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.takeProfitPips, 35);
});

test('rejects missing stop loss, invalid target, unsupported timeframe and excessive risk', () => {
  assert.equal(validateStrategyRiskSettings({ ...valid, manualStopLossPips: null }).ready, false);
  assert.equal(validateStrategyRiskSettings({ ...valid, takeProfitMode: 'MANUAL', manualTakeProfitPips: null }).ready, false);
  assert.equal(validateStrategyRiskSettings({ ...valid, executionTimeframe: 'TICK' }).ready, false);
  assert.equal(validateStrategyRiskSettings({ ...valid, manualRiskPerTradePercent: 2.1 }).ready, false);
  assert.equal(validateStrategyRiskSettings({ ...valid, maxOpenPositions: 1.5 }).ready, false);
});


test('manual per-trade risk cannot exceed the configured hard maximum', () => {
  const overCeiling = validateStrategyRiskSettings({
    ...valid,
    manualRiskPerTradePercent: 1.01,
    maxRiskPerTradePercent: 1
  });
  assert.equal(overCeiling.ready, false);
  assert.ok(overCeiling.errors.includes('manualRiskPerTradePercentExceedsMaxRiskPerTradePercent'));

  const atCeiling = validateStrategyRiskSettings({
    ...valid,
    manualRiskPerTradePercent: 1,
    maxRiskPerTradePercent: 1
  });
  assert.equal(atCeiling.ready, true);
  if (atCeiling.ready) assert.equal(atCeiling.riskPercent, 1);
});

test('BOT_MANAGED mode uses its maximum risk ceiling without comparing the unused manual setting', () => {
  const result = validateStrategyRiskSettings({
    ...valid,
    riskMode: 'BOT_MANAGED',
    manualRiskPerTradePercent: 2,
    maxRiskPerTradePercent: 1
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.riskPercent, 1);
});


test('rejects automatic take-profit distances above the hard 100000-pip ceiling', () => {
  const result = validateStrategyRiskSettings({
    ...valid,
    manualStopLossPips: 100000,
    autoRiskRewardRatio: 10
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.includes('derivedTakeProfitPips'));
  assert.equal(result.takeProfitPips, null);
});

test('accepts an automatic take-profit distance exactly at the hard ceiling', () => {
  const result = validateStrategyRiskSettings({
    ...valid,
    manualStopLossPips: 10000,
    autoRiskRewardRatio: 10
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.takeProfitPips, 100000);
});
