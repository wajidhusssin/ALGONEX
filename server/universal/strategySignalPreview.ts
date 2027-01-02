import { validateApprovedBacktestBinding } from './approvedBacktestBinding.ts';
import { evaluateStrategyCondition, type StrategyConditionCandle, type StrategyConditionKind, type StrategyConditionSide } from './strategyConditionEvaluator.ts';

type SignalCondition = { id?: unknown; kind: StrategyConditionKind; side: StrategyConditionSide; swingStrength?: number; fastPeriod?:number; slowPeriod?:number; indicatorPeriod?:number; threshold?:number; signalPeriod?:number };
const TIMEFRAME_SECONDS: Record<string, number> = { M1:60, M5:300, M15:900, M30:1800, H1:3600, H4:14400, D1:86400, W1:604800 };

function directionFor(condition: SignalCondition): 'LONG' | 'SHORT' | null {
  if (condition.side === 'LONG' || condition.side === 'SHORT') return condition.side;
  if (['CLOSE_ABOVE_PREVIOUS_HIGH','BULLISH_ENGULFING','BULLISH_FVG','BOS_UP','CHOCH_UP','EMA_CROSS_ABOVE','MACD_CROSS_ABOVE'].includes(condition.kind)) return 'LONG';
  if (['CLOSE_BELOW_PREVIOUS_LOW','BEARISH_ENGULFING','BEARISH_FVG','BOS_DOWN','CHOCH_DOWN','EMA_CROSS_BELOW','MACD_CROSS_BELOW'].includes(condition.kind)) return 'SHORT';
  return null;
}

/** A read-only close-of-candle signal preview. It never creates jobs or orders. */
export function previewApprovedStrategySignal(input: {
  ownerUserId: string;
  strategyId: string;
  snapshotId: string;
  snapshot: unknown;
  currentStrategy: unknown;
  candles: StrategyConditionCandle[];
  timeframe: string;
  nowMs: number;
}) {
  const blocked = (reason: string) => ({
    ready: false as const, signal: 'BLOCKED' as const, direction: null,
    candleTime: null, entry: null, exit: null, reasons: [reason],
    readOnly: true as const, backtestingEnabled: false as const, executionEnabled: false as const
  });
  if (!input || typeof input !== 'object') return blocked('Signal preview input must be an object.');
  if (typeof input.ownerUserId !== 'string' || !input.ownerUserId.trim() ||
      typeof input.strategyId !== 'string' || !input.strategyId.trim() ||
      typeof input.snapshotId !== 'string' || !input.snapshotId.trim()) {
    return blocked('Owner, strategy and approved snapshot identifiers are required.');
  }
  const binding = validateApprovedBacktestBinding({
    ownerUserId: input.ownerUserId, strategyId: input.strategyId, snapshotId: input.snapshotId,
    snapshot: input.snapshot, currentStrategy: input.currentStrategy
  });
  if (!binding.ready) return blocked(binding.errors.join(' '));
  const seconds = TIMEFRAME_SECONDS[input.timeframe];
  if (!seconds) return blocked('Signal preview timeframe is unsupported.');
  if (!Array.isArray(input.candles) || input.candles.length < 2 || input.candles.length > 500) {
    return blocked('Signal preview requires 2–500 broker candles.');
  }
  if (!Number.isSafeInteger(input.nowMs) || input.nowMs <= 0) return blocked('A valid safe-integer server clock is required.');
  const candles = input.candles;
  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    if (!candle || typeof candle !== 'object' || !Number.isSafeInteger(candle.time) || candle.time <= 0 ||
        ![candle.open,candle.high,candle.low,candle.close].every(value => Number.isFinite(value) && value > 0) ||
        candle.low > Math.min(candle.open,candle.close) || candle.high < Math.max(candle.open,candle.close) ||
        candle.low > candle.high || (i > 0 && candle.time <= candles[i-1].time)) {
      return blocked('Broker candles failed OHLC integrity or strict chronological ordering.');
    }
  }
  const nowSeconds = Math.floor(input.nowMs / 1000);
  const completed = candles.filter(candle => candle.time + seconds <= nowSeconds);
  if (completed.length < 2) return blocked('At least two fully closed broker candles are required; the forming candle is excluded.');
  const indexLast = (values: StrategyConditionCandle[]) => values.length - 1;
  if (completed[indexLast(completed)].time - completed[indexLast(completed)-1].time !== seconds) return blocked('The two latest completed broker candles are not consecutive for the selected timeframe; a recent data gap prevents a reliable signal preview.');
  const latestCompletedCloseSeconds = completed[indexLast(completed)].time + seconds;
  if (nowSeconds - latestCompletedCloseSeconds > seconds * 2) return blocked('The latest fully closed broker candle is stale for the selected timeframe; refresh broker data before reviewing a signal.');
  const snapshot = input.snapshot as { strategy?: { executionSpec?: {
    entryConditions?: SignalCondition[]; exitConditions?: SignalCondition[];
    entryMatchMode?: 'ALL'|'ANY'; exitMatchMode?: 'ALL'|'ANY';
  } } };
  const spec = snapshot.strategy?.executionSpec;
  if (!spec || !Array.isArray(spec.entryConditions) || !Array.isArray(spec.exitConditions)) {
    return blocked('Approved snapshot does not contain structured entry and exit conditions.');
  }
  const index = completed.length - 1;
  const supportedKinds = new Set<StrategyConditionKind>([
    'CLOSE_ABOVE_PREVIOUS_HIGH','CLOSE_BELOW_PREVIOUS_LOW','BULLISH_ENGULFING','BEARISH_ENGULFING',
    'BULLISH_FVG','BEARISH_FVG','BOS_UP','BOS_DOWN','CHOCH_UP','CHOCH_DOWN',
    'EMA_CROSS_ABOVE','EMA_CROSS_BELOW','RSI_ABOVE','RSI_BELOW','RSI_CROSS_ABOVE','RSI_CROSS_BELOW',
    'MACD_CROSS_ABOVE','MACD_CROSS_BELOW'
  ]);
  const evaluate = (conditions: SignalCondition[], mode: 'ALL'|'ANY'|undefined, label: string) => {
    if (mode !== 'ALL' && mode !== 'ANY') return { supported:false as const, matched:false, reason: label + ' group must explicitly declare ALL or ANY.' , directions: [] as Array<'LONG'|'SHORT'>};
    if (!conditions.length || conditions.length > 50) return { supported:false as const, matched:false, reason: label + ' group must contain 1–50 conditions.', directions: [] as Array<'LONG'|'SHORT'>};
    const normalizedConditions = Array.from(conditions);
    if (normalizedConditions.some(condition => !condition || typeof condition !== 'object' ||
        !supportedKinds.has(condition.kind) || !['LONG','SHORT','ANY'].includes(condition.side))) {
      return { supported:false as const, matched:false, reason: label + ' group contains a malformed or unsupported condition.', directions: [] as Array<'LONG'|'SHORT'>};
    }
    const results = normalizedConditions.map(condition => evaluateStrategyCondition(condition.kind, condition.side, completed, index, { swingStrength: condition.swingStrength, fastPeriod:condition.fastPeriod, slowPeriod:condition.slowPeriod, indicatorPeriod:condition.indicatorPeriod, threshold:condition.threshold, signalPeriod:condition.signalPeriod }));
    const unsupported = results.find(result => !result.supported);
    if (unsupported) return { supported:false as const, matched:false, reason: unsupported.reason, directions: [] as Array<'LONG'|'SHORT'>};
    const matched = mode === 'ALL' ? results.every(result => result.matched) : results.some(result => result.matched);
    const matchedConditions = normalizedConditions.filter((_condition, i) => results[i].matched);
    const directions = matchedConditions.map(directionFor).filter((value): value is 'LONG'|'SHORT' => value !== null);
    return { supported:true as const, matched, reason: matched ? label + ' conditions matched using ' + mode + ' semantics.' : label + ' conditions did not match using ' + mode + ' semantics.', directions };
  };
  const entry = evaluate(spec.entryConditions, spec.entryMatchMode, 'Entry');
  if (!entry.supported) return blocked(entry.reason);
  const exit = evaluate(spec.exitConditions, spec.exitMatchMode, 'Exit');
  if (!exit.supported) return blocked(exit.reason);
  if (entry.matched && exit.matched) return blocked('Entry and exit groups both matched on the same completed candle; signal is ambiguous.');
  if (exit.matched) return {
    ready:true as const, signal:'EXIT' as const, direction:null, candleTime:completed[index].time,
    entry:{matched:entry.matched,reason:entry.reason}, exit:{matched:true,reason:exit.reason}, reasons:[exit.reason],
    readOnly:true as const, backtestingEnabled:false as const, executionEnabled:false as const
  };
  if (!entry.matched) return {
    ready:true as const, signal:'NO_SIGNAL' as const, direction:null, candleTime:completed[index].time,
    entry:{matched:false,reason:entry.reason}, exit:{matched:false,reason:exit.reason}, reasons:[entry.reason,exit.reason],
    readOnly:true as const, backtestingEnabled:false as const, executionEnabled:false as const
  };
  const uniqueDirections = [...new Set(entry.directions)];
  if (uniqueDirections.length !== 1) return blocked('Matched entry conditions do not resolve to one unambiguous trade direction.');
  return {
    ready:true as const, signal:(uniqueDirections[0] === 'LONG' ? 'ENTRY_LONG' : 'ENTRY_SHORT') as 'ENTRY_LONG'|'ENTRY_SHORT',
    direction:uniqueDirections[0], candleTime:completed[index].time,
    entry:{matched:true,reason:entry.reason}, exit:{matched:false,reason:exit.reason}, reasons:[entry.reason],
    readOnly:true as const, backtestingEnabled:false as const, executionEnabled:false as const
  };
}
