export type BrokerCandle = { time: number; open: number; high: number; low: number; close: number; volume: number };
const TIMEFRAME_SECONDS: Record<string, number> = { M1:60, M5:300, M15:900, M30:1800, H1:3600, H4:14400, D1:86400, W1:604800 };

/** Structural broker-candle diagnostics only; never grants backtest or execution readiness. */
export function inspectBrokerCandles(candles: BrokerCandle[], timeframe: string, historyComplete: boolean, nowMs = Date.now()) {
  const interval = TIMEFRAME_SECONDS[timeframe];
  if (!interval) throw new Error('Unsupported timeframe for candle integrity checks.');
  const seen = new Set<number>();
  let duplicateTimestamps = 0, invalidOhlc = 0, invalidTimestamps = 0, invalidVolumes = 0, outOfOrder = 0, completedCandles = 0, suspectedGaps = 0;
  let highestSeenTime = -Infinity;
  for (const candle of candles) {
    const time = candle?.time;
    const validTime = Number.isFinite(time) && time > 0 && Number.isInteger(time);
    if (!validTime) {
      invalidTimestamps++;
    } else {
      if (seen.has(time)) duplicateTimestamps++;
      seen.add(time);
      if (time < highestSeenTime) outOfOrder++;
      highestSeenTime = Math.max(highestSeenTime, time);
      if (time + interval <= Math.floor(nowMs / 1000)) completedCandles++;
    }
    // Validate the other fields even when a timestamp is malformed so one
    // corrupt broker record can report every detected issue.
    const prices = [candle.open, candle.high, candle.low, candle.close];
    if (!prices.every(v => Number.isFinite(v) && v > 0) || candle.low > Math.min(candle.open, candle.close) || candle.high < Math.max(candle.open, candle.close) || candle.low > candle.high) invalidOhlc++;
    if (!Number.isFinite(candle.volume) || candle.volume < 0) invalidVolumes++;
  }
  const sorted = [...seen].sort((a,b)=>a-b);
  for (let i=1;i<sorted.length;i++) if (sorted[i]-sorted[i-1] > interval*1.5) suspectedGaps++;
  const structuralChecksPassed = candles.length > 0 && invalidTimestamps===0 && invalidOhlc===0 && invalidVolumes===0 && duplicateTimestamps===0 && outOfOrder===0 && completedCandles>=2;
  return {
    status: structuralChecksPassed && historyComplete ? 'CANDLE_CHECKS_PASSED' : 'CANDLE_CHECKS_NOT_PASSED',
    source: 'cTrader Open API', volumeMeaning: 'BROKER_TICK_VOLUME',
    candleCount: candles.length, completedCandles, firstCandleTime: sorted[0] ?? null, lastCandleTime: sorted.length ? sorted[sorted.length - 1] : null,
    duplicateTimestamps, invalidTimestamps, invalidOhlc, invalidVolumes, outOfOrder, suspectedGaps, historyComplete,
    backtestReady: false,
    backtestReadinessNote: 'Candle checks alone do not verify broker contract specifications, trading costs, execution/slippage rules, or strategy completeness.'
  };
}
