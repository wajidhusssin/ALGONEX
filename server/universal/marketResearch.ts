/**
 * Deterministic, source-data-only market research primitives for ALGONEX.
 *
 * This module analyses supplied OHLC candles. Candle volume is treated as a
 * broker-provided activity proxy (often tick volume), never as exchange-wide
 * traded volume. Bid/ask delta, footprint and absorption require tick/depth
 * streams and are deliberately not inferred from candle volume.
 */
export type ResearchCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

export type SwingPoint = { index: number; time: number; price: number; kind: 'HIGH' | 'LOW' };
export type StructureEvent = {
  index: number;
  time: number;
  direction: 'BULLISH' | 'BEARISH';
  type: 'BOS' | 'CHoCH';
  level: number;
};
export type FairValueGap = {
  startIndex: number;
  endIndex: number;
  direction: 'BULLISH' | 'BEARISH';
  low: number;
  high: number;
};
export type LiquidityPool = {
  kind: 'EQUAL_HIGHS' | 'EQUAL_LOWS';
  level: number;
  touches: number;
  indices: number[];
};
export type VolumeProfile = {
  method: 'CANDLE_TYPICAL_PRICE_ALLOCATION';
  volumeType: 'BROKER_CANDLE_VOLUME_OR_TICK_VOLUME' | 'UNAVAILABLE';
  bins: Array<{ low: number; high: number; volume: number }>;
  pointOfControl: number | null;
  valueAreaHigh: number | null;
  valueAreaLow: number | null;
};

export type MarketResearchReport = {
  candleCount: number;
  dataQuality: {
    hasVolume: boolean;
    volumeType: 'BROKER_CANDLE_VOLUME_OR_TICK_VOLUME' | 'UNAVAILABLE';
    orderFlowDelta: 'UNAVAILABLE_REQUIRES_BID_ASK_TICKS';
    depthOfMarket: 'UNAVAILABLE_REQUIRES_LEVEL_II_STREAM';
  };
  swings: SwingPoint[];
  structure: StructureEvent[];
  fairValueGaps: FairValueGap[];
  liquidityPools: LiquidityPool[];
  volumeProfile: VolumeProfile;
  limitations: string[];
};

const finite = (value: number) => Number.isFinite(value);
const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : sorted[mid - 1] / 2 + sorted[mid] / 2;
};

/** Analyse only verified, ordered OHLC input. No prices or volume are fabricated. */
export function analyzeMarketStructure(
  candles: ResearchCandle[],
  options: { pivotStrength?: number; profileBins?: number; equalLevelToleranceBps?: number } = {}
): MarketResearchReport {
  if (!Array.isArray(candles) || candles.length < 12 || candles.length > 10000) {
    throw new Error('Provide between 12 and 10,000 historical candles.');
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error('Market research options must be a valid object.');
  }
  const pivotStrength = options.pivotStrength ?? 2;
  const profileBins = options.profileBins ?? 24;
  const equalLevelToleranceBps = options.equalLevelToleranceBps ?? 3;
  if (!Number.isInteger(pivotStrength) || pivotStrength < 2 || pivotStrength > 8) {
    throw new Error('Pivot strength must be an integer between 2 and 8.');
  }
  if (!Number.isInteger(profileBins) || profileBins < 8 || profileBins > 100) {
    throw new Error('Volume profile bins must be an integer between 8 and 100.');
  }
  if (!finite(equalLevelToleranceBps) || equalLevelToleranceBps < 0 || equalLevelToleranceBps > 10000) {
    throw new Error('Equal-level tolerance must be between 0 and 10,000 basis points.');
  }
  let previousTime = -Infinity;
  for (let index = 0; index < candles.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(candles, index)) {
      throw new Error(`Missing OHLC candle at index ${index}; sparse history is not supported.`);
    }
    const candle = candles[index];
    if (!candle || typeof candle !== 'object' ||
      ![candle.time, candle.open, candle.high, candle.low, candle.close].every(finite) ||
      candle.time <= previousTime || candle.high < candle.low ||
      candle.high < Math.max(candle.open, candle.close) ||
      candle.low > Math.min(candle.open, candle.close) ||
      (candle.volume !== undefined && (!finite(candle.volume) || candle.volume < 0))) {
      throw new Error(`Invalid or unordered OHLC candle at index ${index}.`);
    }
    previousTime = candle.time;
  }

  const strength = pivotStrength;
  const swings: SwingPoint[] = [];
  for (let i = strength; i < candles.length - strength; i++) {
    const c = candles[i];
    const window = candles.slice(i - strength, i + strength + 1);
    if (window.every((item, j) => j === strength || c.high > item.high)) {
      swings.push({ index: i, time: c.time, price: c.high, kind: 'HIGH' });
    }
    if (window.every((item, j) => j === strength || c.low < item.low)) {
      swings.push({ index: i, time: c.time, price: c.low, kind: 'LOW' });
    }
  }

  let lastHigh: SwingPoint | undefined;
  let lastLow: SwingPoint | undefined;
  let prevailing: 'BULLISH' | 'BEARISH' | null = null;
  const broken = new Set<string>();
  const structure: StructureEvent[] = [];
  // A pivot at index N is only knowable after its right-hand confirmation
  // window has closed. Keep the original pivot index for reporting, but do not
  // expose it to BOS/CHoCH evaluation until N + strength.
  const swingsByConfirmationIndex = new Map<number, SwingPoint[]>();
  for (const swing of swings) {
    const confirmationIndex = swing.index + strength;
    const group = swingsByConfirmationIndex.get(confirmationIndex) || [];
    group.push(swing);
    swingsByConfirmationIndex.set(confirmationIndex, group);
  }
  for (let i = 0; i < candles.length; i++) {
    for (const swing of swingsByConfirmationIndex.get(i) || []) {
      if (swing.kind === 'HIGH') lastHigh = swing;
      else lastLow = swing;
    }
    const candle = candles[i];
    if (lastHigh && candle.close > lastHigh.price && !broken.has(`H${lastHigh.index}`)) {
      const direction = 'BULLISH' as const;
      structure.push({ index: i, time: candle.time, direction, type: prevailing && prevailing !== direction ? 'CHoCH' : 'BOS', level: lastHigh.price });
      prevailing = direction;
      broken.add(`H${lastHigh.index}`);
    }
    if (lastLow && candle.close < lastLow.price && !broken.has(`L${lastLow.index}`)) {
      const direction = 'BEARISH' as const;
      structure.push({ index: i, time: candle.time, direction, type: prevailing && prevailing !== direction ? 'CHoCH' : 'BOS', level: lastLow.price });
      prevailing = direction;
      broken.add(`L${lastLow.index}`);
    }
  }

  const fairValueGaps: FairValueGap[] = [];
  for (let i = 2; i < candles.length; i++) {
    const left = candles[i - 2];
    const right = candles[i];
    if (right.low > left.high) {
      fairValueGaps.push({ startIndex: i - 2, endIndex: i, direction: 'BULLISH', low: left.high, high: right.low });
    } else if (right.high < left.low) {
      fairValueGaps.push({ startIndex: i - 2, endIndex: i, direction: 'BEARISH', low: right.high, high: left.low });
    }
  }

  const priceScale = median(candles.map((c) => Math.abs(c.close)).filter((v) => v > 0)) || 1;
  const tolerance = priceScale * (equalLevelToleranceBps / 10000);
  if (!finite(priceScale) || !finite(tolerance)) throw new Error('Market research price tolerance overflowed; input range is unsupported.');
  const pools: LiquidityPool[] = [];
  for (const kind of ['HIGH', 'LOW'] as const) {
    const points = swings.filter((s) => s.kind === kind);
    const clusters: SwingPoint[][] = [];
    for (const point of points) {
      const cluster = clusters.find((items) => Math.abs(median(items.map((x) => x.price)) - point.price) <= tolerance);
      if (cluster) cluster.push(point);
      else clusters.push([point]);
    }
    for (const cluster of clusters.filter((items) => items.length >= 2)) {
      pools.push({
        kind: kind === 'HIGH' ? 'EQUAL_HIGHS' : 'EQUAL_LOWS',
        level: median(cluster.map((x) => x.price)),
        touches: cluster.length,
        indices: cluster.map((x) => x.index)
      });
    }
  }

  const volumes = candles.map((c) => c.volume).filter((v): v is number => v !== undefined);
  const hasVolume = volumes.length === candles.length && volumes.some((v) => v > 0);
  const binCount = profileBins;
  const minPrice = Math.min(...candles.map((c) => c.low));
  const maxPrice = Math.max(...candles.map((c) => c.high));
  const priceRange = maxPrice - minPrice;
  if (!finite(priceRange)) throw new Error('Market research price range overflowed; input range is unsupported.');
  const binSize = priceRange / binCount;
  const bins = Array.from({ length: binCount }, (_, i) => ({
    low: minPrice + i * binSize,
    high: i === binCount - 1 ? maxPrice : minPrice + (i + 1) * binSize,
    volume: 0
  }));
  if (hasVolume && binSize > 0) {
    for (const candle of candles) {
      const typical = (candle.high + candle.low + candle.close) / 3;
      const bin = Math.max(0, Math.min(binCount - 1, Math.floor((typical - minPrice) / binSize)));
      bins[bin].volume += candle.volume || 0;
      if (!finite(bins[bin].volume)) throw new Error('Volume profile aggregation overflowed; volume totals are unavailable.');
    }
  }
  const totalVolume = bins.reduce((sum, bin) => sum + bin.volume, 0);
  if (!finite(totalVolume)) throw new Error('Total volume profile aggregation overflowed; volume totals are unavailable.');
  const pocIndex = hasVolume ? bins.reduce((best, bin, i) => bin.volume > bins[best].volume ? i : best, 0) : -1;
  let valueAreaLow: number | null = null;
  let valueAreaHigh: number | null = null;
  if (hasVolume && totalVolume > 0) {
    let low = pocIndex;
    let high = pocIndex;
    let included = bins[pocIndex].volume;
    while (included < totalVolume * 0.7 && (low > 0 || high < bins.length - 1)) {
      const below = low > 0 ? bins[low - 1].volume : -1;
      const above = high < bins.length - 1 ? bins[high + 1].volume : -1;
      if (above >= below && high < bins.length - 1) { high++; included += bins[high].volume; }
      else if (low > 0) { low--; included += bins[low].volume; }
      else break;
    }
    valueAreaLow = bins[low].low;
    valueAreaHigh = bins[high].high;
  }

  return {
    candleCount: candles.length,
    dataQuality: {
      hasVolume,
      volumeType: hasVolume ? 'BROKER_CANDLE_VOLUME_OR_TICK_VOLUME' : 'UNAVAILABLE',
      orderFlowDelta: 'UNAVAILABLE_REQUIRES_BID_ASK_TICKS',
      depthOfMarket: 'UNAVAILABLE_REQUIRES_LEVEL_II_STREAM'
    },
    swings,
    structure,
    fairValueGaps,
    liquidityPools: pools,
    volumeProfile: {
      method: 'CANDLE_TYPICAL_PRICE_ALLOCATION',
      volumeType: hasVolume ? 'BROKER_CANDLE_VOLUME_OR_TICK_VOLUME' : 'UNAVAILABLE',
      bins,
      pointOfControl: hasVolume && pocIndex >= 0 ? (bins[pocIndex].low + bins[pocIndex].high) / 2 : null,
      valueAreaHigh,
      valueAreaLow
    },
    limitations: [
      'SMC swing, BOS and CHoCH labels are rule-based approximations; validate pivot strength and close-break rules per strategy.',
      'Candle volume is allocated to each candle typical price; this is an approximation, not exchange-traded volume-at-price.',
      'Bid/ask delta, footprint imbalance, absorption and Level II liquidity are not inferred without corresponding tick/depth data.',
      'A detected structure or liquidity feature is research evidence, not a trade signal or profit forecast.'
    ]
  };
}
