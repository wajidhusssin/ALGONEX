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
