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
  | 'CHOCH_DOWN'
  | 'EMA_CROSS_ABOVE'
  | 'EMA_CROSS_BELOW'
  | 'RSI_ABOVE'
  | 'RSI_BELOW'
  | 'RSI_CROSS_ABOVE'
  | 'RSI_CROSS_BELOW'
  | 'MACD_CROSS_ABOVE'
  | 'MACD_CROSS_BELOW';

export type StrategyConditionSide = 'LONG' | 'SHORT' | 'ANY';
export type StrategyConditionOptions = { swingStrength?: number; fastPeriod?: number; slowPeriod?: number; indicatorPeriod?: number; threshold?: number; signalPeriod?:number };

export type StrategyConditionCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

const indicatorSeriesCache = new WeakMap<StrategyConditionCandle[], Map<string, number[]>>();

function cachedIndicatorSeries(candles: StrategyConditionCandle[], key: string, build: () => number[]) {
  let cache = indicatorSeriesCache.get(candles);
  if (!cache) { cache = new Map(); indicatorSeriesCache.set(candles, cache); }
  let series = cache.get(key);
  if (!series) { series = build(); cache.set(key, series); }
  return series;
}

function emaSeries(candles: StrategyConditionCandle[], period: number) {
  return cachedIndicatorSeries(candles, 'EMA:' + period, () => {
    const values = Array(candles.length).fill(Number.NaN);
    if (candles.length < period) return values;
    let total = 0;
    for (let i=0;i<period;i++) total += candles[i].close;
    values[period-1] = total / period;
    const alpha = 2 / (period + 1);
    for (let i=period;i<candles.length;i++) values[i] = alpha*candles[i].close + (1-alpha)*values[i-1];
    return values;
  });
}

function macdSeries(candles: StrategyConditionCandle[], fastPeriod: number, slowPeriod: number, signalPeriod: number) {
  const fastValues=emaSeries(candles,fastPeriod), slowValues=emaSeries(candles,slowPeriod);
  const macdValues=cachedIndicatorSeries(candles,'MACD:'+fastPeriod+':'+slowPeriod,()=>{
    const values=Array(candles.length).fill(Number.NaN);
    for(let i=0;i<candles.length;i++) if(Number.isFinite(fastValues[i]) && Number.isFinite(slowValues[i])) values[i]=fastValues[i]-slowValues[i];
    return values;
  });
  const signalValues=cachedIndicatorSeries(candles,'MACD-SIGNAL:'+fastPeriod+':'+slowPeriod+':'+signalPeriod,()=>{
    const values=Array(candles.length).fill(Number.NaN);
    const first=slowPeriod-1, seedEnd=first+signalPeriod-1;
    if(seedEnd>=candles.length) return values;
    let total=0;
    for(let i=first;i<=seedEnd;i++) total+=macdValues[i];
    values[seedEnd]=total/signalPeriod;
    const alpha=2/(signalPeriod+1);
    for(let i=seedEnd+1;i<candles.length;i++) values[i]=alpha*macdValues[i]+(1-alpha)*values[i-1];
    return values;
  });
  return {macd:macdValues,signal:signalValues};
}

function rsiSeries(candles: StrategyConditionCandle[], period: number) {
  return cachedIndicatorSeries(candles, 'RSI:' + period, () => {
    const values = Array(candles.length).fill(Number.NaN);
    if (candles.length <= period) return values;
    let averageGain=0, averageLoss=0;
    for (let i=1;i<=period;i++) {
      const change=candles[i].close-candles[i-1].close;
      averageGain += Math.max(change,0);
      averageLoss += Math.max(-change,0);
    }
    averageGain /= period; averageLoss /= period;
    const calculate = () => averageLoss===0 ? (averageGain===0?50:100) : 100 - 100/(1+averageGain/averageLoss);
    values[period]=calculate();
    for (let i=period+1;i<candles.length;i++) {
      const change=candles[i].close-candles[i-1].close;
      averageGain=(averageGain*(period-1)+Math.max(change,0))/period;
      averageLoss=(averageLoss*(period-1)+Math.max(-change,0))/period;
      values[i]=calculate();
    }
    return values;
  });
}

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
    'BULLISH_FVG', 'BEARISH_FVG', 'BOS_UP', 'BOS_DOWN', 'CHOCH_UP', 'CHOCH_DOWN', 'EMA_CROSS_ABOVE', 'EMA_CROSS_BELOW', 'RSI_ABOVE', 'RSI_BELOW', 'RSI_CROSS_ABOVE', 'RSI_CROSS_BELOW', 'MACD_CROSS_ABOVE', 'MACD_CROSS_BELOW'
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

  const isEma = kind === 'EMA_CROSS_ABOVE' || kind === 'EMA_CROSS_BELOW';
  const isRsi = kind === 'RSI_ABOVE' || kind === 'RSI_BELOW' || kind === 'RSI_CROSS_ABOVE' || kind === 'RSI_CROSS_BELOW';
  const isMacd = kind === 'MACD_CROSS_ABOVE' || kind === 'MACD_CROSS_BELOW';
  if (isEma || isRsi || isMacd) {
    const prefix = candles.slice(0,index+1);
    if (!prefix.every(validCandle) || prefix.some((candle,i)=>i>0 && candle.time<=prefix[i-1].time)) {
      return { supported:false, matched:false, reason:'Indicator rules require valid, strictly chronological OHLC candles.' };
    }
    let matched=false;
    if (isEma) {
      const fast=options.fastPeriod, slow=options.slowPeriod;
      if (!Number.isInteger(fast) || (fast as number)<2 || (fast as number)>50 ||
          !Number.isInteger(slow) || (slow as number)<3 || (slow as number)>200 || (fast as number)>=(slow as number) ||
          options.indicatorPeriod!==undefined || options.threshold!==undefined || options.signalPeriod!==undefined || options.swingStrength!==undefined) {
        return { supported:false, matched:false, reason:'EMA crossover requires fast period 2–50, slow period 3–200, fast below slow, and no RSI parameters.' };
      }
      const fastValues=emaSeries(candles,fast as number), slowValues=emaSeries(candles,slow as number);
      if (index<1 || !Number.isFinite(fastValues[index]) || !Number.isFinite(slowValues[index]) ||
          !Number.isFinite(fastValues[index-1]) || !Number.isFinite(slowValues[index-1])) {
        return { supported:true, matched:false, reason:'Waiting for enough closed candles to initialize both EMA periods.' };
      }
      matched = kind==='EMA_CROSS_ABOVE'
        ? fastValues[index-1] <= slowValues[index-1] && fastValues[index] > slowValues[index]
        : fastValues[index-1] >= slowValues[index-1] && fastValues[index] < slowValues[index];
      const expectedSide = kind==='EMA_CROSS_ABOVE' ? 'LONG' : 'SHORT';
      if (side!=='ANY' && side!==expectedSide) return { supported:false, matched:false, reason:'EMA crossover direction conflicts with the selected ' + side + ' side.' };
    } else {
      const period=options.indicatorPeriod, threshold=options.threshold;
      if (!Number.isInteger(period) || (period as number)<2 || (period as number)>100 ||
          !Number.isFinite(threshold) || (threshold as number)<=0 || (threshold as number)>=100 ||
          options.fastPeriod!==undefined || options.slowPeriod!==undefined || options.signalPeriod!==undefined || options.swingStrength!==undefined || side==='ANY') {
        return { supported:false, matched:false, reason:'RSI rules require period 2–100, threshold 1–99, a LONG or SHORT side, and no EMA parameters.' };
      }
      const values=rsiSeries(candles,period as number);
      if (!Number.isFinite(values[index]) || (kind.startsWith('RSI_CROSS_') && !Number.isFinite(values[index-1]))) {
        return { supported:true, matched:false, reason:'Waiting for enough closed candles to initialize the RSI period.' };
      }
      const level=threshold as number, current=values[index], previousRsi=values[index-1];
      if (kind==='RSI_ABOVE') matched=current>level;
      else if (kind==='RSI_BELOW') matched=current<level;
      else if (kind==='RSI_CROSS_ABOVE') matched=previousRsi<=level && current>level;
      else matched=previousRsi>=level && current<level;
    }
    } else if (isRsi) {
      const period=options.indicatorPeriod, threshold=options.threshold;
      if (!Number.isInteger(period) || (period as number)<2 || (period as number)>100 ||
          !Number.isFinite(threshold) || (threshold as number)<=0 || (threshold as number)>=100 ||
          options.fastPeriod!==undefined || options.slowPeriod!==undefined || options.signalPeriod!==undefined ||
          options.swingStrength!==undefined || side==='ANY') {
        return { supported:false, matched:false, reason:'RSI rules require period 2–100, threshold 1–99, a LONG or SHORT side, and no EMA/MACD parameters.' };
      }
      const values=rsiSeries(candles,period as number);
      if (!Number.isFinite(values[index]) || (kind.startsWith('RSI_CROSS_') && !Number.isFinite(values[index-1]))) {
        return { supported:true, matched:false, reason:'Waiting for enough closed candles to initialize the RSI period.' };
      }
      const level=threshold as number, current=values[index], previousRsi=values[index-1];
      if (kind==='RSI_ABOVE') matched=current>level;
      else if (kind==='RSI_BELOW') matched=current<level;
      else if (kind==='RSI_CROSS_ABOVE') matched=previousRsi<=level && current>level;
      else matched=previousRsi>=level && current<level;
    } else {
      const fast=options.fastPeriod, slow=options.slowPeriod, signal=options.signalPeriod;
      if (!Number.isInteger(fast) || (fast as number)<2 || (fast as number)>50 ||
          !Number.isInteger(slow) || (slow as number)<3 || (slow as number)>200 || (fast as number)>=(slow as number) ||
          !Number.isInteger(signal) || (signal as number)<2 || (signal as number)>50 ||
          options.indicatorPeriod!==undefined || options.threshold!==undefined || options.swingStrength!==undefined) {
        return { supported:false, matched:false, reason:'MACD crossover requires fast 2–50, slow 3–200, signal 2–50, fast below slow, and no RSI/structure parameters.' };
      }
      const values=macdSeries(candles,fast as number,slow as number,signal as number);
      if (!Number.isFinite(values.macd[index]) || !Number.isFinite(values.signal[index]) ||
          !Number.isFinite(values.macd[index-1]) || !Number.isFinite(values.signal[index-1])) {
        return { supported:true, matched:false, reason:'Waiting for enough closed candles to initialize the MACD and signal periods.' };
      }
      const expectedSide=kind==='MACD_CROSS_ABOVE'?'LONG':'SHORT';
      if (side!=='ANY' && side!==expectedSide) return { supported:false, matched:false, reason:'MACD crossover direction conflicts with the selected ' + side + ' side.' };
      matched=kind==='MACD_CROSS_ABOVE'
        ? values.macd[index-1]<=values.signal[index-1] && values.macd[index]>values.signal[index]
        : values.macd[index-1]>=values.signal[index-1] && values.macd[index]<values.signal[index];
    }
    return { supported:true, matched, reason:matched
      ? (isEma ? 'The configured EMA crossover occurred on the latest candle close.' : isRsi ? 'The configured Wilder RSI threshold condition matched on the latest candle close.' : 'The configured MACD line crossed its signal line on the latest candle close.')
      : (isEma ? 'No configured EMA crossover occurred on the latest candle close.' : isRsi ? 'The configured Wilder RSI threshold condition did not match on the latest candle close.' : 'No configured MACD crossover occurred on the latest candle close.') };
  }

  if (kind === 'BOS_UP' || kind === 'BOS_DOWN' || kind === 'CHOCH_UP' || kind === 'CHOCH_DOWN') {
    const isUp = kind === 'BOS_UP' || kind === 'CHOCH_UP';
    const expectedSide = isUp ? 'LONG' : 'SHORT';
    if (side !== 'ANY' && side !== expectedSide) return { supported:false, matched:false, reason:(expectedTypeLabel(kind) + ' direction conflicts with the selected ' + side + ' side.') };
    const strength = options.swingStrength;
    if (!Number.isInteger(strength) || (strength as number) < 2 || (strength as number) > 8 || options.fastPeriod!==undefined || options.slowPeriod!==undefined || options.indicatorPeriod!==undefined || options.threshold!==undefined) {
      return { supported:false, matched:false, reason:'Structure evaluation requires an explicit swing confirmation strength from 2 to 8 candles.' };
    }
    if (index + 1 < 12) {
      return { supported:true, matched:false, reason:'Waiting for at least 12 completed candles to confirm market structure.' };
    }
    try {
      const events = confirmedStructureEvents(candles, strength as number, index);
      if (events.length > 1) return { supported:false, matched:false, reason:'The latest candle breaks multiple confirmed structure levels; the structure event is ambiguous.' };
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
