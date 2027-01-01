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
 * Evaluates only parameter-free candle patterns with explicit definitions.
 * BOS/FVG are deliberately blocked because swing lookback, gap, and mitigation
 * semantics must be supplied by a reviewed strategy rather than guessed here.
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
  if (!Array.isArray(candles) || !Number.isInteger(index) || index < 1 || index >= candles.length) {
    return { supported: false, matched: false, reason: 'Two completed candles are required at the requested index.' };
  }
  const previous = candles[index - 1];
  const current = candles[index];
  if (!validCandle(previous) || !validCandle(current)) {
    return { supported: false, matched: false, reason: 'Both candles must contain valid OHLC values and timestamps.' };
  }
  if (current.time <= previous.time) {
    return { supported: false, matched: false, reason: 'Candles must be strictly chronological; data is not reordered.' };
  }

  if (kind === 'BOS_UP' || kind === 'BOS_DOWN' || kind === 'BULLISH_FVG' || kind === 'BEARISH_FVG') {
    return {
      supported: false,
      matched: false,
      reason: 'This pattern needs explicit strategy parameters (swing definition or gap/mitigation rules) before it can be evaluated.'
    };
  }

  const requiredSide: StrategyConditionSide | null =
    kind === 'CLOSE_ABOVE_PREVIOUS_HIGH' || kind === 'BULLISH_ENGULFING' ? 'LONG' :
    kind === 'CLOSE_BELOW_PREVIOUS_LOW' || kind === 'BEARISH_ENGULFING' ? 'SHORT' : null;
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
  }
  return {
    supported: true,
    matched,
    reason: matched ? 'The completed candle pattern matched its documented definition.' : 'The completed candles did not match the documented pattern.'
  };
}
