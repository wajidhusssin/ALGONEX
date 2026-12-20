/**
 * Pure, non-repainting technical indicator calculations for CABNEXA's
 * Professional Trading Chart System.
 *
 * Every value at index `i` is computed strictly from bars `[0..i]`.
 * Zero future-data leakage (no lookahead).
 */

export type PriceSource = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3';

export type IndicatorKind = 'ema' | 'sma' | 'rsi' | 'bb' | 'volume';

export interface ChartBar {
  timeUtc: string;
  timestampMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  volumeKind: 'TICK' | 'REAL';
}

export interface IndicatorConfig {
  id: string;
  kind: IndicatorKind;
  label: string;
  enabled: boolean;
  color: string;
  period: number;
  stdDev?: number;
  source: PriceSource;
}

export const DEFAULT_INDICATORS: IndicatorConfig[] = [
  {
    id: 'ema-20',
    kind: 'ema',
    label: 'EMA 20',
    enabled: true,
    color: '#2563EB',
    period: 20,
    source: 'close',
  },
  {
    id: 'ema-50',
    kind: 'ema',
    label: 'EMA 50',
    enabled: true,
    color: '#64748B',
    period: 50,
    source: 'close',
  },
  {
    id: 'volume',
    kind: 'volume',
    label: 'Volume',
    enabled: true,
    color: '#94A3B8',
    period: 1,
    source: 'close',
  },
  {
    id: 'rsi-14',
    kind: 'rsi',
    label: 'RSI 14',
    enabled: true,
    color: '#059669',
    period: 14,
    source: 'close',
  },
];

export const INDICATOR_CATALOG: Array<{
  kind: IndicatorKind;
  name: string;
  shortName: string;
  defaultPeriod: number;
  defaultStdDev?: number;
  defaultColor: string;
  description: string;
}> = [
  {
    kind: 'ema',
    name: 'Exponential Moving Average',
    shortName: 'EMA',
    defaultPeriod: 20,
    defaultColor: '#2563EB',
    description: 'Overlay weighted toward recent candles.',
  },
  {
    kind: 'sma',
    name: 'Simple Moving Average',
    shortName: 'SMA',
    defaultPeriod: 50,
    defaultColor: '#D97706',
    description: 'Equal-weight average price overlay.',
  },
  {
    kind: 'bb',
    name: 'Bollinger Bands',
    shortName: 'BB',
    defaultPeriod: 20,
    defaultStdDev: 2,
    defaultColor: '#7C3AED',
    description: 'SMA middle band with ±k standard deviation envelope.',
  },
  {
    kind: 'rsi',
    name: 'Relative Strength Index',
    shortName: 'RSI',
    defaultPeriod: 14,
    defaultColor: '#059669',
    description: 'Wilder-smoothed momentum oscillator (30 / 70 levels).',
  },
  {
    kind: 'volume',
    name: 'Volume',
    shortName: 'VOL',
    defaultPeriod: 1,
    defaultColor: '#94A3B8',
    description: 'Per-candle volume histogram (Tick vs. Real labeled).',
  },
];

export function getSourcePrice(bar: ChartBar, source: PriceSource = 'close'): number {
  switch (source) {
    case 'open':
      return bar.open;
    case 'high':
      return bar.high;
    case 'low':
      return bar.low;
    case 'hl2':
      return (bar.high + bar.low) / 2;
    case 'hlc3':
      return (bar.high + bar.low + bar.close) / 3;
    case 'close':
    default:
      return bar.close;
  }
}

/**
 * Simple Moving Average.
 * Returns null for indices `< period - 1`.
 */
export function computeSMA(
  bars: ChartBar[],
  period: number,
  source: PriceSource = 'close'
): Array<number | null> {
  const p = Math.max(1, Math.floor(period));
  const out: Array<number | null> = new Array(bars.length).fill(null);
  let sum = 0;

  for (let i = 0; i < bars.length; i++) {
    sum += getSourcePrice(bars[i], source);
    if (i >= p) {
      sum -= getSourcePrice(bars[i - p], source);
    }
    if (i >= p - 1) {
      out[i] = sum / p;
    }
  }
  return out;
}

/**
 * Exponential Moving Average seeded with the initial SMA of the first `period` bars.
 * Returns null for indices `< period - 1`.
 */
export function computeEMA(
  bars: ChartBar[],
  period: number,
  source: PriceSource = 'close'
): Array<number | null> {
  const p = Math.max(1, Math.floor(period));
  const out: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length < p) return out;

  const k = 2 / (p + 1);
  let seedSum = 0;
  for (let i = 0; i < p; i++) {
    seedSum += getSourcePrice(bars[i], source);
  }
  let ema = seedSum / p;
  out[p - 1] = ema;

  for (let i = p; i < bars.length; i++) {
    const val = getSourcePrice(bars[i], source);
    ema = val * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * True Wilder's Relative Strength Index (0..100 bounded).
 * Returns null for indices `< period`.
 */
export function computeRSI(
  bars: ChartBar[],
  period: number,
  source: PriceSource = 'close'
): Array<number | null> {
  const p = Math.max(2, Math.floor(period));
  const out: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length <= p) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= p; i++) {
    const diff = getSourcePrice(bars[i], source) - getSourcePrice(bars[i - 1], source);
    if (diff > 0) gainSum += diff;
    else lossSum += -diff;
  }

  let avgGain = gainSum / p;
  let avgLoss = lossSum / p;
  out[p] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = p + 1; i < bars.length; i++) {
    const diff = getSourcePrice(bars[i], source) - getSourcePrice(bars[i - 1], source);
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (p - 1) + gain) / p;
    avgLoss = (avgLoss * (p - 1) + loss) / p;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }

  return out;
}

export interface BollingerPoint {
  middle: number;
  upper: number;
  lower: number;
}

/**
 * Bollinger Bands using population standard deviation (standard charting convention).
 * Returns null for indices `< period - 1`.
 */
export function computeBollingerBands(
  bars: ChartBar[],
  period: number,
  stdDevMult: number = 2,
  source: PriceSource = 'close'
): Array<BollingerPoint | null> {
  const p = Math.max(2, Math.floor(period));
  const mult = Math.max(0.5, stdDevMult);
  const out: Array<BollingerPoint | null> = new Array(bars.length).fill(null);
  if (bars.length < p) return out;

  for (let i = p - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - p + 1; j <= i; j++) {
      sum += getSourcePrice(bars[j], source);
    }
    const mean = sum / p;

    let sqSum = 0;
    for (let j = i - p + 1; j <= i; j++) {
      const d = getSourcePrice(bars[j], source) - mean;
      sqSum += d * d;
    }
    const sd = Math.sqrt(sqSum / p);
    out[i] = {
      middle: mean,
      upper: mean + mult * sd,
      lower: mean - mult * sd,
    };
  }
  return out;
}

export interface ChartTechnicalSnapshot {
  symbol: string;
  timeframe: string;
  dataSource: 'MT5_AUTHENTICATED' | 'PREVIEW_DISCONNECTED';
  generatedAtUtc: string;
  barCount: number;
  lastClose: number;
  trendBias: 'Bullish' | 'Bearish' | 'Neutral';
  emaAlignment: string;
  rsiValue: number | null;
  rsiCondition: string;
  bollingerState: string;
  volumeState: string;
  supportLevel: number;
  resistanceLevel: number;
  summary: string;
}

/**
 * Deterministic technical summary derived strictly from the active chart candles.
 * Never creates drawings or executes trades. Always stamps data source & UTC time.
 */
export function analyzeChartSnapshot(
  bars: ChartBar[],
  symbol: string,
  timeframe: string,
  decimals: number,
  isLiveAuthenticated: boolean
): ChartTechnicalSnapshot | null {
  if (bars.length === 0) return null;

  const last = bars[bars.length - 1];
  const ema20 = computeEMA(bars, Math.min(20, bars.length));
  const ema50 = computeEMA(bars, Math.min(50, bars.length));
  const rsi14 = computeRSI(bars, 14);
  const bb20 = computeBollingerBands(bars, Math.min(20, Math.max(2, bars.length)), 2);

  const e20 = ema20[ema20.length - 1];
  const e50 = ema50[ema50.length - 1];
  const rsiVal = rsi14[rsi14.length - 1];
  const bbVal = bb20[bb20.length - 1];

  let trendBias: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
  let emaAlignment = 'Insufficient bars for EMA 20/50 alignment.';
  if (e20 !== null && e50 !== null) {
    if (last.close > e20 && e20 > e50) {
      trendBias = 'Bullish';
      emaAlignment = `Price (${last.close.toFixed(decimals)}) above EMA 20 (${e20.toFixed(decimals)}) > EMA 50 (${e50.toFixed(decimals)}).`;
    } else if (last.close < e20 && e20 < e50) {
      trendBias = 'Bearish';
      emaAlignment = `Price (${last.close.toFixed(decimals)}) below EMA 20 (${e20.toFixed(decimals)}) < EMA 50 (${e50.toFixed(decimals)}).`;
    } else {
      emaAlignment = `Mixed structure: EMA 20 (${e20.toFixed(decimals)}) vs EMA 50 (${e50.toFixed(decimals)}).`;
    }
  }

  let rsiCondition = 'Insufficient bars for Wilder RSI(14).';
  if (rsiVal !== null) {
    if (rsiVal >= 70) rsiCondition = `Overbought zone (${rsiVal.toFixed(1)} ≥ 70).`;
    else if (rsiVal <= 30) rsiCondition = `Oversold zone (${rsiVal.toFixed(1)} ≤ 30).`;
    else if (rsiVal >= 55) rsiCondition = `Bullish momentum (${rsiVal.toFixed(1)}).`;
    else if (rsiVal <= 45) rsiCondition = `Bearish momentum (${rsiVal.toFixed(1)}).`;
    else rsiCondition = `Neutral momentum (${rsiVal.toFixed(1)}).`;
  }

  let bollingerState = 'Insufficient bars for Bollinger Bands(20, 2).';
  if (bbVal !== null) {
    if (last.close >= bbVal.upper) bollingerState = `Testing upper band (${bbVal.upper.toFixed(decimals)}).`;
    else if (last.close <= bbVal.lower) bollingerState = `Testing lower band (${bbVal.lower.toFixed(decimals)}).`;
    else bollingerState = `Inside envelope (${bbVal.lower.toFixed(decimals)} – ${bbVal.upper.toFixed(decimals)}).`;
  }

  const recentSlice = bars.slice(-20);
  const avgVol = recentSlice.reduce((s, b) => s + b.volume, 0) / recentSlice.length;
  const volRatio = avgVol > 0 ? last.volume / avgVol : 1;
  const volLabel = last.volumeKind === 'REAL' ? 'Real volume' : 'Tick volume';
  const volumeState =
    volRatio >= 1.35
      ? `${volLabel} elevated (${volRatio.toFixed(2)}× 20-bar avg).`
      : volRatio <= 0.65
      ? `${volLabel} subdued (${volRatio.toFixed(2)}× 20-bar avg).`
      : `${volLabel} normal (${volRatio.toFixed(2)}× 20-bar avg).`;

  const supportLevel = Math.min(...recentSlice.map((b) => b.low));
  const resistanceLevel = Math.max(...recentSlice.map((b) => b.high));

  const sourceTag = isLiveAuthenticated ? 'authenticated MT5 candles' : 'disconnected preview candles';
  const summary = `${symbol} (${timeframe}) reads ${trendBias.toLowerCase()} across ${bars.length} ${sourceTag}. Recent range spans ${supportLevel.toFixed(decimals)} support to ${resistanceLevel.toFixed(decimals)} resistance.`;

  return {
    symbol,
    timeframe,
    dataSource: isLiveAuthenticated ? 'MT5_AUTHENTICATED' : 'PREVIEW_DISCONNECTED',
    generatedAtUtc: new Date().toISOString(),
    barCount: bars.length,
    lastClose: last.close,
    trendBias,
    emaAlignment,
    rsiValue: rsiVal,
    rsiCondition,
    bollingerState,
    volumeState,
    supportLevel,
    resistanceLevel,
    summary,
  };
}
