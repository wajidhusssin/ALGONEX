import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareStrategyBotSettingsForSave } from './strategyBotSettingsInput.ts';

const valid = {
  riskMode: 'MANUAL' as const, manualRiskPerTradePercent: 0.5, maxRiskPerTradePercent: 1,
  dailyLossLimitPercent: 2, maxDrawdownPercent: 5, maxOpenPositions: 1,
  executionTimeframe: 'M15' as const, takeProfitMode: 'AUTO' as const,
  autoRiskRewardRatio: 2, manualStopLossPips: 20, manualTakeProfitPips: null
};

test('preserves valid owner settings exactly', () => {
  const result = prepareStrategyBotSettingsForSave(valid);
  assert.deepEqual(result, valid);
  assert.notEqual(result, valid);
});

test('rejects rather than clamps a manual risk above the configured hard maximum', () => {
  assert.throws(
    () => prepareStrategyBotSettingsForSave({ ...valid, manualRiskPerTradePercent: 1.5 }),
    /manualRiskPerTradePercentExceedsMaxRiskPerTradePercent/
  );
});

test('rejects blank or non-finite numeric fields rather than substituting defaults', () => {
  for (const settings of [
    { ...valid, manualRiskPerTradePercent: Number.NaN },
    { ...valid, manualStopLossPips: Number.NaN },
    { ...valid, maxOpenPositions: 1.5 },
    { ...valid, maxRiskPerTradePercent: 2.1 }
  ]) assert.throws(() => prepareStrategyBotSettingsForSave(settings), /Bot settings are invalid/);
});

test('keeps bot-managed risk at its configured ceiling', () => {
  const result = prepareStrategyBotSettingsForSave({
    ...valid, riskMode: 'BOT_MANAGED', manualRiskPerTradePercent: 2,
    maxRiskPerTradePercent: 0.8
  });
  assert.equal(result.maxRiskPerTradePercent, 0.8);
});
