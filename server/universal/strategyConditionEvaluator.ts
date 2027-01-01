export type StrategyConditionKind =
  | 'CLOSE_ABOVE_PREVIOUS_HIGH'
  | 'CLOSE_BELOW_PREVIOUS_LOW'
  | 'BULLISH_ENGULFING'
  | 'BEARISH_ENGULFING'
  | 'BULLISH_FVG'
  | 'BEARISH_FVG'
  | 'BOS_UP'
  | 'BOS_DOWN';

export type StrategyConditionSide = 'LONG' | 'SHORT' | 'ANY';

export type StrategyConditionCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type ConditionEvaluation =
  | { supported: true; matched: boolean; reason: string }
  | { supported: false; matched: false; reason: string };

function validCandle(candle: StrategyConditionCandle): boolean {
  return Number.isFinite(candle.time) && candle.time > 0 &&
    [candle.open, candle.high, candle.low, candle.close].every(value => Number.isFinite(value) && value > 0) &&
    candle.low <= Math.min(candle.open, candle.close) &&
    candle.high >= Math.max(candle.open, candle.close) &&
    candle.low <= candle.high;
}

/**
 * Evaluates explicit candle-close patterns. FVG means a newly formed
 * three-candle non-overlap gap (candle 3 low > candle 1 high for bullish,
 * candle 3 high < candle 1 low for bearish). Retest/mitigation rules are not
 * inferred. BOS remains blocked until its swing parameters are explicit.
 */
export function evaluateStrategyCondition(
  kind: StrategyConditionKind,
  side: StrategyConditionSide,
  candles: StrategyConditionCandle[],
  index: number
): ConditionEvaluation {
  const allowedKinds = new Set<StrategyConditionKind>([
    'CLOSE_ABOVE_PREVIOUS_HIGH', 'CLOSE_BELOW_PREVIOUS_LOW',
    'BULLISH_ENGULFING', 'BEARISH_ENGULFING',
    'BULLISH_FVG', 'BEARISH_FVG', 'BOS_UP', 'BOS_DOWN'
  ]);
  if (!allowedKinds.has(kind) || !['LONG', 'SHORT', 'ANY'].includes(side)) {
    return { supported: false, matched: false, reason: 'Condition kind or direction is invalid.' };
  }
  const requiresThreeCandles = kind === 'BULLISH_FVG' || kind === 'BEARISH_FVG';
  if (!Array.isArray(candles) || !Number.isInteger(index) || index < 1 || index >= candles.length) {
    return { supported: false, matched: false, reason: 'The requested candle index is invalid.' };
  }
  if (requiresThreeCandles && index < 2) {
    return { supported: true, matched: false, reason: 'Waiting for three completed candles before evaluating a fair value gap.' };
  }
  const previous = candles[index - 1];
  const current = candles[index];
  const first = requiresThreeCandles ? candles[index - 2] : null;
  if (!validCandle(previous) || !validCandle(current)) {
    return { supported: false, matched: false, reason: 'Both candles must contain valid OHLC values and timestamps.' };
  }
  if (current.time <= previous.time || (first && previous.time <= first.time)) {
    return { supported: false, matched: false, reason: 'Candles must be strictly chronological; data is not reordered.' };
  }
  if (first && !validCandle(first)) {
    return { supported: false, matched: false, reason: 'All three candles must contain valid OHLC values and timestamps.' };
  }

  if (kind === 'BOS_UP' || kind === 'BOS_DOWN') {
    return {
      supported: false,
      matched: false,
      reason: 'Break-of-structure evaluation requires an explicit swing definition and confirmation strength.'
    };
  }

  const requiredSide: StrategyConditionSide | null =
    kind === 'CLOSE_ABOVE_PREVIOUS_HIGH' || kind === 'BULLISH_ENGULFING' || kind === 'BULLISH_FVG' ? 'LONG' :
    kind === 'CLOSE_BELOW_PREVIOUS_LOW' || kind === 'BEARISH_ENGULFING' || kind === 'BEARISH_FVG' ? 'SHORT' : null;
  if (requiredSide && side !== 'ANY' && side !== requiredSide) {
    return { supported: false, matched: false, reason: `Condition direction conflicts with the selected ${side} side.` };
  }

  let matched = false;
  switch (kind) {
    case 'CLOSE_ABOVE_PREVIOUS_HIGH':
      matched = current.close > previous.high;
      break;
    case 'CLOSE_BELOW_PREVIOUS_LOW':
      matched = current.close < previous.low;
      break;
    case 'BULLISH_ENGULFING':
      matched = previous.close < previous.open && current.close > current.open &&
        current.open <= previous.close && current.close >= previous.open;
      break;
    case 'BEARISH_ENGULFING':
      matched = previous.close > previous.open && current.close < current.open &&
        current.open >= previous.close && current.close <= previous.open;
      break;
    case 'BULLISH_FVG':
      matched = Boolean(first && current.low > first.high);
      break;
    case 'BEARISH_FVG':
      matched = Boolean(first && current.high < first.low);
      break;
  }
  const matchedReason = requiresThreeCandles
    ? 'The completed three-candle sequence formed the documented fair value gap.'
    : 'The completed candle pattern matched its documented definition.';
  const unmatchedReason = requiresThreeCandles
    ? 'The completed three-candle sequence did not form a fair value gap.'
    : 'The completed candles did not match the documented pattern.';
  return { supported: true, matched, reason: matched ? matchedReason : unmatchedReason };
}
