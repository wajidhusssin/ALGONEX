export type BrokerCandle = { time: number; open: number; high: number; low: number; close: number; volume: number };
const TIMEFRAME_SECONDS: Record<string, number> = { M1:60, M5:300, M15:900, M30:1800, H1:3600, H4:14400, D1:86400, W1:604800 };

function ownDataValue(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Structural broker-candle diagnostics only; never grants backtest or execution readiness. */
export function inspectBrokerCandles(candles: BrokerCandle[], timeframe: string, historyComplete: boolean, nowMs = Date.now()) {
  const interval = typeof timeframe === 'string' && Object.prototype.hasOwnProperty.call(TIMEFRAME_SECONDS, timeframe)
    ? TIMEFRAME_SECONDS[timeframe] : undefined;
  if (!interval) throw new Error('Unsupported timeframe for candle integrity checks.');

  let invalidInput = !Array.isArray(candles) || typeof historyComplete !== 'boolean' ||
    !Number.isSafeInteger(nowMs) || nowMs < 0;
  const rows: unknown[] = Array.isArray(candles) ? candles : [];
  const seen = new Set<number>();
  let duplicateTimestamps = 0, invalidOhlc = 0, invalidTimestamps = 0, invalidVolumes = 0, outOfOrder = 0, completedCandles = 0, suspectedGaps = 0;
  let highestSeenTime = -Infinity;
  const safeNowSeconds = Number.isSafeInteger(nowMs) && nowMs >= 0 ? Math.floor(nowMs / 1000) : -1;

  for (let index = 0; index < rows.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(rows, index)) {
      invalidInput = true;
      invalidTimestamps++;
      invalidOhlc++;
      invalidVolumes++;
      continue;
    }
    const row = rows[index];
    if (!isPlainRecord(row)) {
      invalidInput = true;
      invalidTimestamps++;
      invalidOhlc++;
      invalidVolumes++;
      continue;
    }
    const time = ownDataValue(row, 'time');
    const open = ownDataValue(row, 'open');
    const high = ownDataValue(row, 'high');
    const low = ownDataValue(row, 'low');
    const close = ownDataValue(row, 'close');
    const volume = ownDataValue(row, 'volume');
    const validTime = typeof time === 'number' && Number.isSafeInteger(time) && time > 0;
    if (!validTime) {
      invalidTimestamps++;
    } else {
      if (seen.has(time)) duplicateTimestamps++;
      seen.add(time);
      if (time < highestSeenTime) outOfOrder++;
      highestSeenTime = Math.max(highestSeenTime, time);
      if (safeNowSeconds >= 0 && time + interval <= safeNowSeconds) completedCandles++;
    }
    const prices = [open, high, low, close];
    if (!prices.every(v => typeof v === 'number' && Number.isFinite(v) && v > 0) ||
        (typeof low === 'number' && typeof open === 'number' && typeof close === 'number' && low > Math.min(open, close)) ||
        (typeof high === 'number' && typeof open === 'number' && typeof close === 'number' && high < Math.max(open, close)) ||
        (typeof low === 'number' && typeof high === 'number' && low > high)) invalidOhlc++;
    if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0) invalidVolumes++;
  }
  const sorted = [...seen].sort((a,b)=>a-b);
  for (let i=1;i<sorted.length;i++) if (sorted[i]-sorted[i-1] > interval*1.5) suspectedGaps++;
  const complete = historyComplete === true;
  const structuralChecksPassed = !invalidInput && rows.length > 0 && invalidTimestamps===0 && invalidOhlc===0 &&
    invalidVolumes===0 && duplicateTimestamps===0 && outOfOrder===0 && completedCandles>=2;
  return {
    status: structuralChecksPassed && complete ? 'CANDLE_CHECKS_PASSED' : 'CANDLE_CHECKS_NOT_PASSED',
    source: 'cTrader Open API', volumeMeaning: 'BROKER_TICK_VOLUME',
    candleCount: rows.length, completedCandles, firstCandleTime: sorted[0] ?? null, lastCandleTime: sorted.length ? sorted[sorted.length - 1] : null,
    duplicateTimestamps, invalidTimestamps, invalidOhlc, invalidVolumes, outOfOrder, suspectedGaps, historyComplete: complete,
    invalidInput,
    backtestReady: false,
    backtestReadinessNote: 'Candle checks alone do not verify broker contract specifications, trading costs, execution/slippage rules, or strategy completeness.'
  };
}
