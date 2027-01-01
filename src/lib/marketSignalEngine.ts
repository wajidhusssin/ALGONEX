import type { MT5CandleBar } from './mt5Client';

export type SignalNewsItem = { title: string; source: string; publishedAt?: string; summary?: string; link?: string; imageUrl?: string };
export type SignalCalendarEvent = { title: string; country: string; date: string; impact: string; actual?: string; forecast?: string; previous?: string };
export type MarketSignal = {
  status: 'BUY' | 'SELL' | 'WAIT';
  reason: string;
  symbol: string;
  timeframe: string;
  setupStrength: number;
  lastPrice: number;
  ema20: number;
  ema50: number;
  rsi14: number;
  atr14: number;
  entry: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  updatedAtUtc: string;
  news: SignalNewsItem[];
  events: SignalCalendarEvent[];
  warnings: string[];
};

const timeframeMs: Record<string, number> = {
  M1: 60_000, M5: 300_000, M15: 900_000, M30: 1_800_000,
  H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
  W1: 604_800_000, MN1: 2_678_400_000
};

const ema = (values: number[], period: number) => {
  const k = 2 / (period + 1);
  let value = values.slice(0, period).reduce((sum, n) => sum + n, 0) / period;
  for (let i = period; i < values.length; i++) value = values[i] * k + value * (1 - k);
  return value;
};

const rsi = (values: number[], period = 14) => {
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    gain += Math.max(change, 0);
    loss += Math.max(-change, 0);
  }
  let avgGain = gain / period, avgLoss = loss / period;
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(change, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-change, 0)) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
};

const atr = (candles: MT5CandleBar[], period = 14) => {
  const ranges = candles.slice(1).map((c, i) => Math.max(
    c.high - c.low,
    Math.abs(c.high - candles[i].close),
    Math.abs(c.low - candles[i].close)
  ));
  if (ranges.length < period) return NaN;
  let value = ranges.slice(0, period).reduce((sum, n) => sum + n, 0) / period;
  for (let i = period; i < ranges.length; i++) value = (value * (period - 1) + ranges[i]) / period;
  return value;
};

const currencyTokens = (symbol: string) => {
  const base = symbol.toUpperCase().replace(/[^A-Z]/g, '');
  if (base.startsWith('XAU') || base.startsWith('XAG')) return ['USD', 'GOLD', 'SILVER', 'FED', 'FOMC', 'FEDERAL RESERVE'];
  if (base.length >= 6) {
    const currencies = [base.slice(0, 3), base.slice(3, 6)];
    if (currencies.includes('USD')) currencies.push('FED', 'FOMC', 'FEDERAL RESERVE', 'US DOLLAR');
    if (currencies.includes('EUR')) currencies.push('ECB', 'EUROPEAN CENTRAL BANK', 'EURO');
    if (currencies.includes('GBP')) currencies.push('BANK OF ENGLAND', 'BOE', 'POUND');
    if (currencies.includes('JPY')) currencies.push('BANK OF JAPAN', 'BOJ', 'YEN');
    if (currencies.includes('AUD')) currencies.push('RESERVE BANK OF AUSTRALIA', 'RBA', 'AUSSIE');
    if (currencies.includes('CAD')) currencies.push('BANK OF CANADA', 'BOC', 'LOONIE');
    if (currencies.includes('CHF')) currencies.push('SWISS NATIONAL BANK', 'SNB', 'FRANC');
    if (currencies.includes('NZD')) currencies.push('RESERVE BANK OF NEW ZEALAND', 'RBNZ', 'KIWI');
    if (currencies.includes('CNY')) currencies.push('PEOPLE\'S BANK OF CHINA', 'PBOC', 'YUAN');
    return currencies;
  }
  if (base.includes('BTC') || base.includes('ETH')) return ['USD', 'USDT', 'CRYPTO', 'BITCOIN', 'ETHEREUM', 'FED', 'FOMC'];
  return [base];
};

export function buildMarketSignal(input: {
  symbol: string;
  timeframe: string;
  candles: MT5CandleBar[];
  source: string;
  updatedAtUtc: string | null;
  news: SignalNewsItem[];
  events: SignalCalendarEvent[];
  calendarFresh?: boolean;
  now?: number;
}): MarketSignal {
  const { symbol, timeframe } = input;
  const warnings: string[] = [];
  const sourceCandles = Array.isArray(input.candles) ? input.candles : [];
  const candles = sourceCandles.filter(c =>
    c && Number.isFinite(Date.parse(c.timeUtc)) &&
    [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
    c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0 &&
    c.high >= Math.max(c.open, c.close, c.low) &&
    c.low <= Math.min(c.open, c.close, c.high)
  );
  const latest = candles[candles.length - 1];
  const updated = input.updatedAtUtc ? Date.parse(input.updatedAtUtc) : NaN;
  const now = input.now ?? Date.now();
  const interval = timeframeMs[timeframe] || 0;
  const quoteAge = Number.isFinite(updated) ? now - updated : Infinity;
  const candleAge = latest ? now - Date.parse(latest.timeUtc) : Infinity;
  const newsTokens = currencyTokens(symbol);
  const relevantNews = (input.news || []).filter(item => {
    const text = (item.title + ' ' + (item.summary || '') + ' ' + item.source).toUpperCase();
    return newsTokens.some(token => token.length > 2 && text.includes(token));
  }).slice(0, 5);
  const relevantEvents = (input.events || []).filter(event => {
    const code = String(event.country || '').toUpperCase();
    return newsTokens.some(token => token === code || (token === 'USD' && ['US', 'USA'].includes(code)));
  }).slice(0, 8);

  const empty = (reason: string): MarketSignal => ({
    status: 'WAIT', reason, symbol, timeframe, setupStrength: 0,
    lastPrice: latest?.close || 0, ema20: 0, ema50: 0, rsi14: 0, atr14: 0,
    entry: null, stopLoss: null, takeProfit: null,
    updatedAtUtc: input.updatedAtUtc || '', news: relevantNews, events: relevantEvents, warnings
  });

  if (input.source !== 'MT5_AUTHENTICATED') return empty('No authenticated MT5 price-history source is available for this instrument.');
  if (!interval) return empty('The selected timeframe is unsupported; choose a timeframe with an explicit freshness interval.');
  if (sourceCandles.length !== candles.length) {
    warnings.push('One or more source candles contain invalid timestamps or OHLC values.');
    return empty('Broker candle history contains invalid bars. Waiting for a clean chronological data set.');
  }
  if (candles.some((candle, index) => index > 0 &&
      Date.parse(candle.timeUtc) <= Date.parse(candles[index - 1].timeUtc))) {
    warnings.push('Source candle timestamps are duplicated or out of order; input order was preserved.');
    return empty('Candle sequence is not strictly chronological. Data was not reordered.');
  }
  if (input.calendarFresh === false) {
    warnings.push('The economic calendar is unavailable or stale; scheduled-event risk cannot be checked reliably.');
    return empty('Waiting for a fresh economic calendar before publishing a new signal.');
  }
  if (candles.length < 60) return empty(`Only ${candles.length} valid candles received. At least 60 are required for a reliable multi-indicator check.`);
  if (!Number.isFinite(updated) || quoteAge > Math.max(90_000, interval * 2) || quoteAge < -30_000) {
    warnings.push('The MT5 market-data update timestamp is missing, stale or in the future.');
    return empty('Price history is not fresh enough to publish a signal.');
  }
  if (!Number.isFinite(candleAge) || candleAge > interval * 2.5 || candleAge < -30_000) {
    warnings.push('The latest candle timestamp is stale or invalid for the selected timeframe.');
    return empty('The latest candle is stale. Waiting for a fresh MT5 candle.');
  }
  if (candles.length < 60) return empty('Insufficient candles remain after chronological validation.');

  const closes = candles.map(c => c.close);
  const ema20 = ema(closes.slice(-Math.max(60, 20 * 3)), 20);
  const ema50 = ema(closes.slice(-Math.max(100, 50 * 3)), 50);
  const rsi14 = rsi(closes.slice(-80), 14);
  const atr14 = atr(candles.slice(-80), 14);
  const last = candles[candles.length - 1];
  const prior = candles.slice(-21, -1);
  const priorHigh = Math.max(...prior.map(c => c.high));
  const priorLow = Math.min(...prior.map(c => c.low));
  const bullish = [
    ema20 > ema50,
    last.close > ema20,
    rsi14 >= 52 && rsi14 <= 70,
    last.close > last.open,
    last.close > priorHigh
  ];
  const bearish = [
    ema20 < ema50,
    last.close < ema20,
    rsi14 <= 48 && rsi14 >= 30,
    last.close < last.open,
    last.close < priorLow
  ];
  const bullScore = bullish.filter(Boolean).length;
  const bearScore = bearish.filter(Boolean).length;

  const upcomingHighImpact = relevantEvents.find(event => {
    if (!/high/i.test(event.impact)) return false;
    const eventTime = Date.parse(event.date);
    return Number.isFinite(eventTime) && eventTime >= now - 10 * 60_000 && eventTime <= now + 30 * 60_000;
  });
  if (upcomingHighImpact) {
    warnings.push(`High-impact ${upcomingHighImpact.country} event near release: ${upcomingHighImpact.title}.`);
    return {
      ...empty('High-impact economic news is imminent or just released. Signal paused to avoid event-driven volatility.'),
      lastPrice: last.close, ema20, ema50, rsi14, atr14
    };
  }
  if (!Number.isFinite(atr14) || atr14 <= 0 || !Number.isFinite(rsi14)) return empty('Indicator calculations are incomplete.');

  const direction = bullScore >= 4 && bullScore > bearScore ? 'BUY'
    : bearScore >= 4 && bearScore > bullScore ? 'SELL' : 'WAIT';
  const strength = direction === 'WAIT' ? Math.max(bullScore, bearScore) * 15 : Math.min(85, 60 + (Math.max(bullScore, bearScore) - 4) * 12);
  const entry = last.close;
  const stopLoss = direction === 'BUY' ? entry - atr14 * 1.5 : direction === 'SELL' ? entry + atr14 * 1.5 : null;
  const takeProfit = direction === 'BUY' ? entry + atr14 * 3 : direction === 'SELL' ? entry - atr14 * 3 : null;
  const reason = direction === 'BUY'
    ? 'Bullish trend, price position, momentum and candle confirmation align.'
    : direction === 'SELL'
      ? 'Bearish trend, price position, momentum and candle confirmation align.'
      : 'Technical conditions are mixed or breakout confirmation is missing. Wait for clearer alignment.';
  return {
    status: direction, reason, symbol, timeframe, setupStrength: strength,
    lastPrice: last.close, ema20, ema50, rsi14, atr14,
    entry: direction === 'WAIT' ? null : entry,
    stopLoss, takeProfit, updatedAtUtc: input.updatedAtUtc || '',
    news: relevantNews, events: relevantEvents, warnings
  };
}
