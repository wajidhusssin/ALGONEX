export const STRATEGY_RISK_TIMEFRAMES = new Set(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1']);

export interface StrategyRiskSettings {
  riskMode: 'MANUAL' | 'BOT_MANAGED';
  manualRiskPerTradePercent: number;
  maxRiskPerTradePercent: number;
  dailyLossLimitPercent: number;
  maxDrawdownPercent: number;
  maxOpenPositions: number;
  executionTimeframe: string;
  takeProfitMode: 'AUTO' | 'MANUAL';
  autoRiskRewardRatio: number;
  manualStopLossPips: number | null;
  manualTakeProfitPips: number | null;
}

export function validateStrategyRiskSettings(input: unknown) {
  const value = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown> : {};
  const errors: string[] = [];
  const numberInRange = (key: string, min: number, max: number) =>
    typeof value[key] === 'number' && Number.isFinite(value[key]) &&
    (value[key] as number) >= min && (value[key] as number) <= max;

  if (value.riskMode !== 'MANUAL' && value.riskMode !== 'BOT_MANAGED') errors.push('riskMode');
  if (value.riskMode === 'MANUAL' && typeof value.manualRiskPerTradePercent === 'number'
    && Number.isFinite(value.manualRiskPerTradePercent)
    && typeof value.maxRiskPerTradePercent === 'number' && Number.isFinite(value.maxRiskPerTradePercent)
    && value.manualRiskPerTradePercent > value.maxRiskPerTradePercent) {
    errors.push('manualRiskPerTradePercentExceedsMaxRiskPerTradePercent');
  }
  if (!numberInRange('manualRiskPerTradePercent', 0.1, 2)) errors.push('manualRiskPerTradePercent');
  if (!numberInRange('maxRiskPerTradePercent', 0.1, 2)) errors.push('maxRiskPerTradePercent');
  if (!numberInRange('dailyLossLimitPercent', 0.1, 10)) errors.push('dailyLossLimitPercent');
  if (!numberInRange('maxDrawdownPercent', 0.5, 20)) errors.push('maxDrawdownPercent');
  if (typeof value.maxOpenPositions !== 'number' || !Number.isInteger(value.maxOpenPositions) ||
      value.maxOpenPositions < 1 || value.maxOpenPositions > 10) errors.push('maxOpenPositions');
  if (typeof value.executionTimeframe !== 'string' || !STRATEGY_RISK_TIMEFRAMES.has(value.executionTimeframe)) errors.push('executionTimeframe');
  if (value.takeProfitMode !== 'AUTO' && value.takeProfitMode !== 'MANUAL') errors.push('takeProfitMode');
  if (!numberInRange('autoRiskRewardRatio', 0.5, 10)) errors.push('autoRiskRewardRatio');
  if (typeof value.manualStopLossPips !== 'number' || !Number.isFinite(value.manualStopLossPips) ||
      value.manualStopLossPips <= 0 || value.manualStopLossPips > 100000) errors.push('manualStopLossPips');
  if (value.takeProfitMode === 'MANUAL' &&
      (typeof value.manualTakeProfitPips !== 'number' || !Number.isFinite(value.manualTakeProfitPips) ||
       value.manualTakeProfitPips <= 0 || value.manualTakeProfitPips > 100000)) errors.push('manualTakeProfitPips');

  if (errors.length) return { ready: false as const, errors, settings: null, riskPercent: null, stopLossPips: null, takeProfitPips: null };
  const settings = value as unknown as StrategyRiskSettings;
  const riskPercent = settings.riskMode === 'MANUAL'
    ? settings.manualRiskPerTradePercent : settings.maxRiskPerTradePercent;
  const stopLossPips = settings.manualStopLossPips as number;
  const takeProfitPips = settings.takeProfitMode === 'MANUAL'
    ? settings.manualTakeProfitPips as number
    : stopLossPips * settings.autoRiskRewardRatio;
  if (!Number.isFinite(takeProfitPips) || takeProfitPips <= 0 || takeProfitPips > 100000) {
    return {
      ready: false as const,
      errors: ['derivedTakeProfitPips'],
      settings: null,
      riskPercent: null,
      stopLossPips: null,
      takeProfitPips: null
    };
  }
  return { ready: true as const, errors: [], settings, riskPercent, stopLossPips, takeProfitPips, executionEnabled: false, backtestingEnabled: false };
}
