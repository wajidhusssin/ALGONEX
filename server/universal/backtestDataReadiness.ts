import { validateBacktestCandles, type BacktestCandle } from './backtestFillModel.ts';

const TIMEFRAME_SECONDS: Record<string, number> = {
  M1: 60, M5: 300, M15: 900, M30: 1800,
  H1: 3600, H4: 14400, D1: 86400, W1: 604800
};

export interface BacktestHistoryInput {
  source: string;
  environment: string;
  symbol: string;
  instrumentType: string;
  timeframe: string;
  historyStart: number;
  historyEnd: number;
  historyComplete: boolean;
  candles: BacktestCandle[];
  requestedStart: number;
  requestedEnd: number;
  asOfMs?: number;
}

function isKnownForexWeekendClosureGap(previousTime: number, nextTime: number, timeframe: string) {
  const previous = new Date(previousTime * 1000);
  const next = new Date(nextTime * 1000);
  const gapSeconds = nextTime - previousTime;
  if (previous.getUTCDay() !== 5 || next.getUTCDay() !== 1 || gapSeconds > 4 * 24 * 60 * 60) return false;
  if (timeframe === 'D1') return true;
  return previous.getUTCHours() >= 20 && next.getUTCHours() <= 2;
}

export function prepareConservativeBacktestHistory(input: BacktestHistoryInput) {
  const errors: string[] = [];
  const interval = TIMEFRAME_SECONDS[input.timeframe];
  const asOfMs = input.asOfMs ?? Date.now();
  if (!Number.isSafeInteger(asOfMs) || asOfMs <= 0) errors.push('A valid fixed simulation clock timestamp is required.');
  if (input.source !== 'cTrader Open API') errors.push('Historical data source is not the supported broker cTrader Open API source.');
  if (input.environment !== 'DEMO' && input.environment !== 'REAL') errors.push('A valid cTrader account environment is required for historical data provenance.');
  if (!/^[A-Z0-9._/-]{2,32}$/.test(input.symbol)) errors.push('A valid broker symbol is required.');
  if (input.instrumentType !== 'FOREX') errors.push('Only explicitly classified Forex instruments are supported by this historical backtest path.');
  if (!interval) errors.push('Unsupported timeframe.');
  if (!Number.isSafeInteger(input.requestedStart) || !Number.isSafeInteger(input.requestedEnd) ||
      input.requestedStart <= 0 || input.requestedEnd <= input.requestedStart) errors.push('A valid requested historical start and end range is required.');
  if (!Number.isSafeInteger(input.historyStart) || !Number.isSafeInteger(input.historyEnd) ||
      input.historyStart <= 0 || input.historyEnd <= input.historyStart) errors.push('Broker history range metadata is invalid.');
  if (input.historyComplete !== true) errors.push('Broker has not confirmed that the requested historical range is complete.');
  if (input.requestedStart < input.historyStart || input.requestedEnd > input.historyEnd) errors.push('Requested backtest range extends outside the broker history request window.');

  const validation = validateBacktestCandles(input.candles);
  if (!validation.valid) errors.push(...validation.errors);
  const candles = Array.isArray(input.candles) ? input.candles : [];
  if (interval && validation.valid && candles.length > 1) {
    for (let index = 1; index < candles.length; index += 1) {
      const previous = candles[index - 1].time;
      const next = candles[index].time;
      if (next - previous > interval * 1.5 && !(input.instrumentType === 'FOREX' && isKnownForexWeekendClosureGap(previous, next, input.timeframe))) {
        errors.push(`Broker candle history contains an unexplained gap between candles ${index} and ${index + 1}.`);
      }
    }
  }
  if (interval && candles.length && Number.isFinite(asOfMs)) {
    const completedBefore = Math.floor(asOfMs / 1000);
    if (candles.some(candle => candle && Number.isSafeInteger(candle.time) && candle.time > completedBefore)) {
      errors.push('Historical data contains a candle timestamp in the future relative to the fixed simulation clock.');
    }
    const completed = candles.filter(candle => candle && Number.isSafeInteger(candle.time) && candle.time + interval <= completedBefore);
    if (completed.length < 2) errors.push('At least two completed candles are required; forming candles are excluded from backtesting.');
    if (completed.length && Number.isSafeInteger(input.requestedStart) && Number.isSafeInteger(input.requestedEnd)) {
      const first = completed[0].time;
      const last = completed[completed.length - 1].time;
      // One timeframe of tolerance allows the requested boundary to fall within
      // a candle interval without silently accepting a truncated data window.
      if (first > Math.floor(input.requestedStart / 1000) + interval) errors.push('Broker candles do not cover the requested start boundary.');
      if (last + interval < Math.floor(input.requestedEnd / 1000) - interval) errors.push('Completed broker candles do not cover the requested end boundary.');
    }
    const ready = errors.length === 0;
    return {
      ready,
      errors,
      source: input.source,
      environment: input.environment,
      symbol: input.symbol,
      timeframe: input.timeframe,
      requestedStart: input.requestedStart,
      requestedEnd: input.requestedEnd,
      brokerHistoryComplete: input.historyComplete === true,
      receivedCandleCount: candles.length,
      completedCandleCount: completed.length,
      excludedFormingCandleCount: candles.length - completed.length,
      candles: ready ? completed : [],
      backtestingEnabled: false,
      executionEnabled: false,
      note: 'This validates historical data only. It does not approve a strategy, validate costs or contract value, run a backtest, or enable execution.'
    };
  }
  if (!interval) return {
    ready: false, errors, source: input.source, environment: input.environment,
    symbol: input.symbol, timeframe: input.timeframe, requestedStart: input.requestedStart,
    requestedEnd: input.requestedEnd, brokerHistoryComplete: input.historyComplete === true,
    receivedCandleCount: candles.length, completedCandleCount: 0, excludedFormingCandleCount: 0,
    candles: [], backtestingEnabled: false, executionEnabled: false,
    note: 'Unsupported timeframe; no candles were released for simulation.'
  };
  return {
    ready: false, errors, source: input.source, environment: input.environment,
    symbol: input.symbol, timeframe: input.timeframe, requestedStart: input.requestedStart,
    requestedEnd: input.requestedEnd, brokerHistoryComplete: input.historyComplete === true,
    receivedCandleCount: candles.length, completedCandleCount: 0, excludedFormingCandleCount: candles.length,
    candles: [], backtestingEnabled: false, executionEnabled: false,
    note: 'Historical data checks failed; no candles were released for simulation.'
  };
}
