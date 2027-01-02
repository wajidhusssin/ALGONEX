import { evaluateStrategyCondition, type StrategyConditionCandle, type StrategyConditionKind, type StrategyConditionSide } from './strategyConditionEvaluator.ts';

export interface StrategyConditionInput {
  kind: StrategyConditionKind;
  side: StrategyConditionSide;
  swingStrength?: number;
  fastPeriod?: number; slowPeriod?: number; indicatorPeriod?: number; threshold?: number; signalPeriod?:number;
}

export type ConditionGroupResult =
  | { supported: true; matched: boolean; evaluated: number; reason: string }
  | { supported: false; matched: false; evaluated: number; reason: string };

/** ALL/ANY must be supplied explicitly; no default grouping is inferred. */
export function evaluateConditionGroup(input: {
  conditions: StrategyConditionInput[];
  matchMode: 'ALL' | 'ANY' | null | undefined;
  candles: StrategyConditionCandle[];
  index: number;
}): ConditionGroupResult {
  const { conditions, matchMode, candles, index } = input;
  if (matchMode !== 'ALL' && matchMode !== 'ANY') {
    return { supported: false, matched: false, evaluated: 0, reason: 'Condition groups must explicitly specify ALL or ANY matching semantics.' };
  }
  if (!Array.isArray(conditions) || conditions.length === 0 || conditions.length > 50) {
    return { supported: false, matched: false, evaluated: 0, reason: 'A condition group must contain between 1 and 50 conditions.' };
  }
  for (let index = 0; index < conditions.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(conditions, index)) {
      return { supported: false, matched: false, evaluated: 0, reason: 'Condition group must be a dense array with no missing condition entries.' };
    }
    const condition = conditions[index];
    if (!condition || typeof condition !== 'object' ||
        !['CLOSE_ABOVE_PREVIOUS_HIGH', 'CLOSE_BELOW_PREVIOUS_LOW', 'BULLISH_ENGULFING', 'BEARISH_ENGULFING',
          'BULLISH_FVG', 'BEARISH_FVG', 'BOS_UP', 'BOS_DOWN', 'CHOCH_UP', 'CHOCH_DOWN', 'EMA_CROSS_ABOVE', 'EMA_CROSS_BELOW', 'RSI_ABOVE', 'RSI_BELOW', 'RSI_CROSS_ABOVE', 'RSI_CROSS_BELOW', 'MACD_CROSS_ABOVE', 'MACD_CROSS_BELOW'].includes(String(condition.kind)) ||
        !['LONG', 'SHORT', 'ANY'].includes(String(condition.side))) {
      return { supported: false, matched: false, evaluated: 0, reason: 'Condition group contains a malformed or invalid condition.' };
    }
  }
  const results = conditions.map(condition => evaluateStrategyCondition(condition.kind, condition.side, candles, index, { swingStrength: condition.swingStrength, fastPeriod:condition.fastPeriod, slowPeriod:condition.slowPeriod, indicatorPeriod:condition.indicatorPeriod, threshold:condition.threshold, signalPeriod:condition.signalPeriod }));
  const unsupported = results.find(result => !result.supported);
  if (unsupported) return { supported: false, matched: false, evaluated: results.length, reason: unsupported.reason };
  const matched = matchMode === 'ALL'
    ? results.every(result => result.supported && result.matched)
    : results.some(result => result.supported && result.matched);
  return { supported: true, matched, evaluated: results.length, reason: matched
    ? `Condition group matched using explicit ${matchMode} semantics.`
    : `Condition group did not match using explicit ${matchMode} semantics.` };
}
