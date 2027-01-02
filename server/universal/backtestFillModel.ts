export interface BacktestCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type TradeDirection = 'LONG' | 'SHORT';
export type BracketExit = {
  reason: 'STOP_LOSS' | 'TAKE_PROFIT';
  triggerPrice: number;
  fillPrice: number;
  conservativeCollision: boolean;
  gapThroughStop: boolean;
};

/** Rejects unordered, duplicate, malformed OHLC input instead of silently sorting it. */
export function validateBacktestCandles(input: unknown) {
  if (!Array.isArray(input) || input.length < 2) {
    return { valid: false, errors: ['At least two candles are required.'] };
  }
  const errors: string[] = [];
  let previousTime = -Infinity;
  input.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') {
      errors.push(`Candle ${index + 1} is malformed.`);
      return;
    }
    const candle = raw as Record<string, unknown>;
    const values = ['time', 'open', 'high', 'low', 'close'].map(key => candle[key]);
    if (!values.every(value => typeof value === 'number' && Number.isFinite(value))) {
      errors.push(`Candle ${index + 1} contains non-finite OHLC or time data.`);
      return;
    }
    const [time, open, high, low, close] = values as number[];
    if (!Number.isSafeInteger(time) || time <= 0) errors.push(`Candle ${index + 1} has an invalid timestamp.`);
    if (time <= previousTime) errors.push(`Candle ${index + 1} is not strictly later than the previous candle.`);
    previousTime = time;
    if (low <= 0 || open <= 0 || high <= 0 || close <= 0 ||
        low > Math.min(open, close) || high < Math.max(open, close) || low > high) {
      errors.push(`Candle ${index + 1} has invalid OHLC relationships.`);
    }
  });
  return { valid: errors.length === 0, errors };
}

/**
 * Resolves a pre-existing bracket on one completed OHLC bar.
 * If stop and target both trade inside the same bar, stop wins (worst-case).
 * Stop gaps fill at the open when that is worse than the stop; slippage is
 * then applied adversely. This is a conservative bar model, not tick replay.
 */
export function resolveBracketExit(input: {
  candle: BacktestCandle;
  direction: TradeDirection;
  stopPrice: number;
  targetPrice: number;
  pipSize: number;
  slippagePips: number;
}): BracketExit | null {
  const { candle, direction, stopPrice, targetPrice, pipSize, slippagePips } = input;
  if (direction !== 'LONG' && direction !== 'SHORT') {
    throw new Error('Invalid trade direction.');
  }
  if (![candle.time, candle.open, candle.high, candle.low, candle.close, stopPrice, targetPrice, pipSize, slippagePips]
    .every(Number.isFinite) || !Number.isSafeInteger(candle.time) || candle.time <= 0 ||
      candle.open <= 0 || candle.high <= 0 || candle.low <= 0 || candle.close <= 0 ||
      stopPrice <= 0 || targetPrice <= 0 || pipSize <= 0 || slippagePips < 0) {
    throw new Error('Invalid candle, bracket, pip size, or slippage input.');
  }
  if (candle.low > Math.min(candle.open, candle.close) ||
      candle.high < Math.max(candle.open, candle.close) || candle.low > candle.high) {
    throw new Error('Invalid OHLC candle.');
  }
  if (direction === 'LONG' ? stopPrice >= targetPrice : stopPrice <= targetPrice) {
    throw new Error('Stop and target prices do not match trade direction.');
  }
  const stopHit = direction === 'LONG' ? candle.low <= stopPrice : candle.high >= stopPrice;
  const targetHit = direction === 'LONG' ? candle.high >= targetPrice : candle.low <= targetPrice;
  if (!stopHit && !targetHit) return null;

  const conservativeCollision = stopHit && targetHit;
  const gapThroughStop = direction === 'LONG' ? candle.open < stopPrice : candle.open > stopPrice;
  const triggerPrice = stopHit ? stopPrice : targetPrice;
  const baseFill = stopHit && gapThroughStop ? candle.open : triggerPrice;
  const slippage = pipSize * slippagePips;
  const fillPrice = baseFill + (direction === 'LONG' ? -slippage : slippage);
  if (!Number.isFinite(slippage) || !Number.isFinite(fillPrice) || fillPrice <= 0) {
    throw new Error('Calculated exit fill is outside the supported price range.');
  }
  return {
    reason: stopHit ? 'STOP_LOSS' : 'TAKE_PROFIT',
    triggerPrice,
    fillPrice,
    conservativeCollision,
    gapThroughStop: stopHit && gapThroughStop
  };
}
