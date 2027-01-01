import { analyzeMarketStructure } from './marketResearch.ts';

export type StrategyConditionKind =
  | 'CLOSE_ABOVE_PREVIOUS_HIGH'
  | 'CLOSE_BELOW_PREVIOUS_LOW'
  | 'BULLISH_ENGULFING'
  | 'BEARISH_ENGULFING'
  | 'BULLISH_FVG'
  | 'BEARISH_FVG'
  | 'BOS_UP'
  | 'BOS_DOWN'
  | 'CHOCH_UP'
  | 'CHOCH_DOWN';

export type StrategyConditionSide = 'LONG' | 'SHORT' | 'ANY';
export type StrategyConditionOptions = { swingStrength?: number };

export type StrategyConditionCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

const expectedTypeLabel = (kind: StrategyConditionKind) => kind.startsWith('CHOCH_') ? 'CHoCH' : 'BOS';

export type ConditionEvaluation =
  | { supported: true; matched: boolean; reason: string }
  | { supported: false; matched: false; reason: string };

const structureEventCache = new WeakMap<StrategyConditionCandle[], Map<number, Map<number, Array<{ direction:'BULLISH'|'BEARISH'; type:'BOS'|'CHoCH' }>>>>();

function confirmedStructureEvents(candles: StrategyConditionCandle[], strength: number, index: number) {
  let byStrength = structureEventCache.get(candles);
  if (!byStrength) {
    byStrength = new Map();
    structureEventCache.set(candles, byStrength);
  }
  let events = byStrength.get(strength);
  if (!events) {
    const report = analyzeMarketStructure(candles, { pivotStrength: strength });
    events = new Map<number, Array<{ direction:'BULLISH'|'BEARISH'; type:'BOS'|'CHoCH' }>>();
    for (const event of report.structure) {
      const atIndex = events.get(event.index) || [];
      atIndex.push({ direction:event.direction, type:event.type });
      events.set(event.index, atIndex);
    }
    byStrength.set(strength, events);
  }
  return events.get(index) || [];
}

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
 * inferred. BOS and CHoCH are evaluated separately with explicit right-side swing confirmation strength.
 */
export function evaluateStrategyCondition(
  kind: StrategyConditionKind,
  side: StrategyConditionSide,
  candles: StrategyConditionCandle[],
  index: number,
  options: StrategyConditionOptions = {}
): ConditionEvaluation {
  const allowedKinds = new Set<StrategyConditionKind>([
    'CLOSE_ABOVE_PREVIOUS_HIGH', 'CLOSE_BELOW_PREVIOUS_LOW',
    'BULLISH_ENGULFING', 'BEARISH_ENGULFING',
    'BULLISH_FVG', 'BEARISH_FVG', 'BOS_UP', 'BOS_DOWN', 'CHOCH_UP', 'CHOCH_DOWN'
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

  if (kind === 'BOS_UP' || kind === 'BOS_DOWN' || kind === 'CHOCH_UP' || kind === 'CHOCH_DOWN') {
    const isUp = kind === 'BOS_UP' || kind === 'CHOCH_UP';
    const expectedSide = isUp ? 'LONG' : 'SHORT';
    if (side !== 'ANY' && side !== expectedSide) return { supported:false, matched:false, reason:(expectedTypeLabel(kind) + ' direction conflicts with the selected ' + side + ' side.') };
    const strength = options.swingStrength;
    if (!Number.isInteger(strength) || (strength as number) < 2 || (strength as number) > 8) {
      return { supported:false, matched:false, reason:'Structure evaluation requires an explicit swing confirmation strength from 2 to 8 candles.' };
    }
    if (index + 1 < 12) {
      return { supported:true, matched:false, reason:'Waiting for at least 12 completed candles to confirm market structure.' };
    }
    try {
      const events = confirmedStructureEvents(candles, strength as number, index);
      if (events.length > 1) return { supported:false, matched:false, reason:'The latest candle breaks multiple confirmed structure levels; BOS direction is ambiguous.' };
      const event = events[0];
      const expectedType = kind === 'CHOCH_UP' || kind === 'CHOCH_DOWN' ? 'CHoCH' : 'BOS';
      if (event && event.type !== expectedType) return { supported:true, matched:false, reason:'The latest confirmed structure event is ' + event.type + ', not ' + expectedType + '.' };
      const expectedDirection = isUp ? 'BULLISH' : 'BEARISH';
      const matched = event?.type === expectedType && event.direction === expectedDirection;
      return { supported:true, matched, reason: matched
        ? 'A confirmed swing was broken by the latest candle close using pivot strength ' + strength + '.'
        : 'No confirmed ' + (isUp ? 'bullish' : 'bearish') + ' ' + (expectedType === 'BOS' ? 'break of structure' : 'change of character') + ' occurred on the latest candle.' };
    } catch (error) {
      return { supported:false, matched:false, reason:error instanceof Error ? error.message : 'Market-structure validation failed.' };
    }
  }

  const requiredSide: StrategyConditionSide | null =
    kind === 'CLOSE_ABOVE_PREVIOUS_HIGH' || kind === 'BULLISH_ENGULFING' || kind === 'BULLISH_FVG' ? 'LONG' :
    kind === 'CLOSE_BELOW_PREVIOUS_LOW' || kind === 'BEARISH_ENGULFING' || kind === 'BEARISH_FVG' || kind === 'BOS_DOWN' || kind === 'CHOCH_DOWN' ? 'SHORT' :
    kind === 'BOS_UP' || kind === 'CHOCH_UP' ? 'LONG' : null;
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
