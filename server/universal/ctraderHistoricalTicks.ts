export const CTRADER_MAX_HISTORICAL_TICK_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const CTRADER_TICK_PRICE_SCALE = 100_000;

export type CTraderRawTick = { timestamp: unknown; tick: unknown };
export type CTraderQuoteTick = { timeMs: number; price: number };
export type CTraderQuoteSide = 'BID' | 'ASK';

function hasDenseArrayEntries(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
  }
  return true;
}

function ownDataField(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

/**
 * cTrader returns historical ticks newest-first. The first row contains
 * absolute milliseconds/price units; later timestamp and price fields are
 * signed deltas from the preceding (newer) row. Normalize to ascending time
 * for downstream processing. Prices are in 1/100000 units.
 */
export function normalizeCTraderHistoricalTickRows(value: unknown): unknown[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error('cTrader historical tick response is malformed.');
  return value;
}

export function appendCTraderHistoricalTicks<T>(target: T[], incoming: readonly T[], maxItems: number) {
  if (!Number.isSafeInteger(maxItems) || maxItems < 0 || target.length > maxItems - incoming.length) {
    throw new Error('Historical tick volume exceeds the safe per-side processing limit.');
  }
  for (const tick of incoming) target.push(tick);
  return target.length;
}

/**
 * Append newest-first response pages in chronological order. Validate the
 * complete sequence before mutation, then release each page's references as
 * soon as it has been copied into the destination buffer.
 */
export function appendCTraderHistoricalTickPages(
  target: CTraderQuoteTick[],
  newestFirstPages: CTraderQuoteTick[][],
  maxItems: number
) {
  if (!Array.isArray(newestFirstPages)) throw new Error('Historical tick pages are invalid.');
  const pageItemCount = newestFirstPages.reduce((total, page) => {
    if (!Array.isArray(page)) throw new Error('Historical tick page is invalid.');
    return total + page.length;
  }, 0);
  if (!Number.isSafeInteger(pageItemCount) || !Number.isSafeInteger(maxItems)
    || maxItems < 0 || target.length > maxItems - pageItemCount) {
    throw new Error('Historical tick volume exceeds the safe per-side processing limit.');
  }

  let previousTimestamp = target[target.length - 1]?.timeMs ?? 0;
  for (let pageIndex = newestFirstPages.length - 1; pageIndex >= 0; pageIndex -= 1) {
    for (const tick of newestFirstPages[pageIndex]) {
      if (!Number.isSafeInteger(tick.timeMs) || tick.timeMs <= previousTimestamp
        || !Number.isFinite(tick.price) || tick.price <= 0) {
        throw new Error('Historical tick pages are not strictly chronological.');
      }
      previousTimestamp = tick.timeMs;
    }
  }

  for (let pageIndex = newestFirstPages.length - 1; pageIndex >= 0; pageIndex -= 1) {
    appendCTraderHistoricalTicks(target, newestFirstPages[pageIndex], maxItems);
    newestFirstPages[pageIndex].length = 0;
  }
  return target.length;
}

export function decodeCTraderHistoricalTicks(rows: unknown, digits: number): CTraderQuoteTick[] {
  if (rows == null) return [];
  if (!Array.isArray(rows)) throw new Error('cTrader historical tick response is malformed.');
  if (!Number.isInteger(digits) || digits < 0 || digits > 8) throw new Error('Invalid cTrader symbol precision.');
  if (!rows.length) return [];
  let timestampMs = 0;
  let rawPrice = 0;
  const newestFirst: CTraderQuoteTick[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] && typeof rows[index] === 'object' ? rows[index] as CTraderRawTick : null;
    const timestamp = Number(row?.timestamp);
    const tick = Number(row?.tick);
    if (!Number.isSafeInteger(timestamp) || !Number.isSafeInteger(tick)) {
      throw new Error('cTrader historical tick contains an invalid integer value.');
    }
    if (index === 0) {
      timestampMs = timestamp;
      rawPrice = tick;
    } else {
      if (timestamp >= 0) throw new Error('cTrader historical tick timestamp delta must be negative for newest-first data.');
      timestampMs += timestamp;
      rawPrice += tick;
    }
    if (!Number.isSafeInteger(timestampMs) || !Number.isSafeInteger(rawPrice) || timestampMs <= 0 || rawPrice <= 0) {
      throw new Error('cTrader historical tick reconstruction is outside the valid range.');
    }
    if (index > 0 && timestampMs >= newestFirst[index - 1].timeMs) {
      throw new Error('cTrader historical ticks are not strictly newest-first after delta reconstruction.');
    }
    const price = Number((rawPrice / CTRADER_TICK_PRICE_SCALE).toFixed(digits));
    if (!Number.isFinite(price) || price <= 0) throw new Error('cTrader historical tick price is invalid.');
    newestFirst.push({ timeMs: timestampMs, price });
  }
  return newestFirst.reverse();
}

/** Split a requested range into API-compliant windows no longer than seven days. */
export function planCTraderHistoricalTickWindows(fromTimestampMs: number, toTimestampMs: number) {
  if (!Number.isSafeInteger(fromTimestampMs) || !Number.isSafeInteger(toTimestampMs)
    || fromTimestampMs < 0 || toTimestampMs <= fromTimestampMs) {
    throw new Error('Historical tick range is invalid.');
  }
  const windows: Array<{ fromTimestamp: number; toTimestamp: number }> = [];
  for (let start = fromTimestampMs; start <= toTimestampMs;) {
    const end = Math.min(toTimestampMs, start + CTRADER_MAX_HISTORICAL_TICK_WINDOW_MS);
    windows.push({ fromTimestamp: start, toTimestamp: end });
    if (end === toTimestampMs) break;
    start = end + 1;
  }
  return windows;
}

/** Decode one newest-first broker page and discard an inclusive pagination boundary. */
export function prepareCTraderHistoricalTickPage(
  rows: unknown,
  digits: number,
  fromTimestamp: number,
  toTimestamp: number,
  exclusiveBeforeTimestamp?: number
) {
  const decoded = decodeCTraderHistoricalTicks(rows, digits);
  const ticks = decoded.filter(tick => {
    if (tick.timeMs < fromTimestamp || tick.timeMs > toTimestamp) {
      throw new Error('cTrader returned historical ticks outside the requested time window.');
    }
    return exclusiveBeforeTimestamp === undefined || tick.timeMs < exclusiveBeforeTimestamp;
  });
  return {
    ticks,
    oldestTimestamp: ticks[0]?.timeMs ?? null
  };
}

/** Turn independently sampled bid and ask updates into observed two-sided quotes. */
export function mergeCTraderBidAskTicks(
  bidTicks: CTraderQuoteTick[],
  askTicks: CTraderQuoteTick[],
  maxSideSkewMs = 2_000
) {
  if (!Number.isSafeInteger(maxSideSkewMs) || maxSideSkewMs < 0) throw new Error('Invalid quote-side skew limit.');
  const validate = (ticks: CTraderQuoteTick[], side: CTraderQuoteSide) => {
    let previous = 0;
    for (const tick of ticks) {
      if (!Number.isSafeInteger(tick.timeMs) || tick.timeMs <= previous
        || !Number.isFinite(tick.price) || tick.price <= 0) {
        throw new Error(`cTrader ${side.toLowerCase()} tick series is invalid or not strictly chronological.`);
      }
      previous = tick.timeMs;
    }
  };
  validate(bidTicks, 'BID');
  validate(askTicks, 'ASK');
  let bidIndex = 0;
  let askIndex = 0;
  let bid: CTraderQuoteTick | null = null;
  let ask: CTraderQuoteTick | null = null;
  const quotes: Array<{ timeMs: number; bid: number; ask: number; spread: number; sideSkewMs: number; olderSide: 'BID' | 'ASK' | 'SAME_TIMESTAMP' }> = [];
  while (bidIndex < bidTicks.length || askIndex < askTicks.length) {
    const takeBid = askIndex >= askTicks.length
      || (bidIndex < bidTicks.length && bidTicks[bidIndex].timeMs <= askTicks[askIndex].timeMs);
    if (takeBid) bid = bidTicks[bidIndex++];
    else ask = askTicks[askIndex++];
    if (!bid || !ask || Math.abs(bid.timeMs - ask.timeMs) > maxSideSkewMs) continue;
    if (bid.price > ask.price) throw new Error('Historical bid exceeds ask; crossed quote data is rejected.');
    const timeMs = Math.max(bid.timeMs, ask.timeMs);
    const prior = quotes[quotes.length - 1];
    const sideSkewMs = Math.abs(bid.timeMs - ask.timeMs);
    const olderSide = bid.timeMs < ask.timeMs ? 'BID' : ask.timeMs < bid.timeMs ? 'ASK' : 'SAME_TIMESTAMP';
    if (prior?.timeMs === timeMs) {
      prior.bid = bid.price;
      prior.ask = ask.price;
      prior.spread = Number((ask.price - bid.price).toFixed(8));
      prior.sideSkewMs = sideSkewMs;
      prior.olderSide = olderSide;
    } else {
      quotes.push({ timeMs, bid: bid.price, ask: ask.price, spread: Number((ask.price - bid.price).toFixed(8)), sideSkewMs, olderSide });
    }
  }
  return quotes;
}

/** A response marked hasMore is truncated and must never be used as a full window. */
export function assertCTraderTickWindowComplete(hasMore: unknown) {
  if (hasMore !== false) throw new Error('cTrader historical tick window is incomplete; reduce the time range and retry.');
  return true;
}


/** Describe raw one-sided tick cadence; intervals are event observations, not continuous coverage. */
export function summarizeCTraderTickCadence(ticks: Array<{ timeMs: number }>) {
  if (!hasDenseArrayEntries(ticks)) throw new Error('Historical tick series is invalid.');
  let previous = 0;
  const intervals: number[] = [];
  let longestGap: { fromTimestamp: number; toTimestamp: number; durationMs: number } | null = null;
  const longGapCounts = { over1Second: 0, over5Seconds: 0, over30Seconds: 0, over60Seconds: 0 };
  let sum = 0;
  for (let index = 0; index < ticks.length; index += 1) {
    const tick = ticks[index];
    const timeMs = ownDataField(tick, 'timeMs');
    if (!Number.isSafeInteger(timeMs) || (timeMs as number) <= previous) {
      throw new Error('Historical tick series is invalid or not strictly chronological.');
    }
    if (index > 0) {
      const durationMs = (timeMs as number) - previous;
      intervals.push(durationMs);
      sum += durationMs;
      if (!longestGap || durationMs > longestGap.durationMs) longestGap = { fromTimestamp: previous, toTimestamp: timeMs as number, durationMs };
      if (durationMs > 1_000) longGapCounts.over1Second += 1;
      if (durationMs > 5_000) longGapCounts.over5Seconds += 1;
      if (durationMs > 30_000) longGapCounts.over30Seconds += 1;
      if (durationMs > 60_000) longGapCounts.over60Seconds += 1;
    }
    previous = timeMs as number;
  }
  intervals.sort((a, b) => a - b);
  const percentile = (p: number) => intervals.length ? intervals[Math.max(0, Math.ceil(p * intervals.length) - 1)] : null;
  return {
    tickCount: ticks.length,
    firstTickTimestamp: ticks.length ? ownDataField(ticks[0], 'timeMs') as number : null,
    lastTickTimestamp: ticks.length ? ownDataField(ticks[ticks.length - 1], 'timeMs') as number : null,
    observationSpanMs: ticks.length > 1 ? (ownDataField(ticks[ticks.length - 1], 'timeMs') as number) - (ownDataField(ticks[0], 'timeMs') as number) : 0,
    intervalMs: {
      median: percentile(0.5),
      p90: percentile(0.9),
      maximum: intervals.length ? intervals[intervals.length - 1] : null,
      mean: intervals.length ? Number((sum / intervals.length).toFixed(2)) : null
    },
    longGapCounts,
    longestGap,
    method: 'RAW_SIDE_EVENT_INTERVALS_NOT_TIME_WEIGHTED',
    note: 'Raw one-sided tick intervals describe observed event cadence only. They do not prove continuous quote coverage, expected trading hours, or executable liquidity.'
  };
}

/** Summarize observed historical quote spreads without returning or persisting raw ticks. */
export function summarizeCTraderHistoricalSpreads(
  quotes: Array<{ timeMs: number; bid: number; ask: number; spread: number; sideSkewMs: number; olderSide: 'BID' | 'ASK' | 'SAME_TIMESTAMP' }>
) {
  if (!Array.isArray(quotes) || quotes.length === 0) {
    throw new Error('No synchronized historical bid/ask quotes are available for spread analysis.');
  }
  let previousTime = 0;
  const spreads = quotes.map((quote) => {
    if (!Number.isSafeInteger(quote.timeMs) || quote.timeMs <= previousTime
      || !Number.isFinite(quote.bid) || !Number.isFinite(quote.ask)
      || !Number.isFinite(quote.spread) || !Number.isSafeInteger(quote.sideSkewMs) || quote.sideSkewMs < 0
      || !['BID', 'ASK', 'SAME_TIMESTAMP'].includes(quote.olderSide)
      || (quote.sideSkewMs === 0) !== (quote.olderSide === 'SAME_TIMESTAMP')
      || quote.bid <= 0 || quote.ask < quote.bid || quote.spread < 0
      || Math.abs((quote.ask - quote.bid) - quote.spread) > 1e-8) {
      throw new Error('Historical quote series is invalid; spread statistics were not calculated.');
    }
    previousTime = quote.timeMs;
    return quote.spread;
  }).sort((a, b) => a - b);
  const percentile = (p: number) => spreads[Math.max(0, Math.ceil(p * spreads.length) - 1)];
  const sum = spreads.reduce((total, value) => total + value, 0);
  const intervals = quotes.slice(1).map((quote, index) => quote.timeMs - quotes[index].timeMs).sort((a, b) => a - b);
  const intervalSum = intervals.reduce((total, value) => total + value, 0);
  const intervalPercentile = (p: number) => intervals.length ? intervals[Math.max(0, Math.ceil(p * intervals.length) - 1)] : null;
  const sideSkews = quotes.map(quote => quote.sideSkewMs).sort((a, b) => a - b);
  const sideSkewPercentile = (p: number) => sideSkews[Math.max(0, Math.ceil(p * sideSkews.length) - 1)];
  const sideSkewSum = sideSkews.reduce((total, value) => total + value, 0);
  return {
    quoteCount: quotes.length,
    firstQuoteTimestamp: quotes[0].timeMs,
    lastQuoteTimestamp: quotes[quotes.length - 1].timeMs,
    observationSpanMs: quotes[quotes.length - 1].timeMs - quotes[0].timeMs,
    quoteIntervalMs: {
      median: intervalPercentile(0.5),
      p90: intervalPercentile(0.9),
      maximum: intervals.length ? intervals[intervals.length - 1] : null,
      mean: intervals.length ? Number((intervalSum / intervals.length).toFixed(2)) : null
    },
    samplingMethod: 'EVENT_WEIGHTED_QUOTE_OBSERVATIONS_NOT_TIME_WEIGHTED',
    spreadPriceUnits: {
      minimum: spreads[0],
      mean: Number((sum / spreads.length).toFixed(10)),
      median: percentile(0.5),
      p90: percentile(0.9),
      p95: percentile(0.95),
      maximum: spreads[spreads.length - 1]
    },
    utcBandSpread: summarizeCTraderSpreadsByUtcBand(quotes),
    olderSideCounts: quotes.reduce((counts, quote) => { counts[quote.olderSide] += 1; return counts; }, { BID: 0, ASK: 0, SAME_TIMESTAMP: 0 }),
    sideSkewMs: {
      median: sideSkewPercentile(0.5),
      p90: sideSkewPercentile(0.9),
      maximum: sideSkews[sideSkews.length - 1],
      mean: Number((sideSkewSum / sideSkews.length).toFixed(2))
    },
    maxObservedSideSkewMs: sideSkews[sideSkews.length - 1],
    statisticMethod: 'NEAREST_RANK_PERCENTILES',
    note: 'Spread values are ask minus bid in broker symbol price units, not pips. Statistics are event-weighted synchronized quote observations, not time-weighted spread exposure. Quote frequency and gaps are descriptive diagnostics only; they do not establish continuous market coverage or executable fills, and do not model latency, liquidity, market impact, or broker fill rules.'
  };
}

/** Fixed UTC clock bands are broad session proxies, not DST-aware exchange sessions. */
/**
 * Summarize reconstructed quotes and release the large temporary quote buffer.
 * The caller must not use the input array after this call.
 */
export function summarizeAndReleaseCTraderHistoricalQuotes(
  quotes: Parameters<typeof summarizeCTraderHistoricalSpreads>[0]
) {
  const summary = summarizeCTraderHistoricalSpreads(quotes);
  quotes.length = 0;
  return summary;
}

export function summarizeCTraderSpreadsByUtcBand(
  quotes: Array<{ timeMs: number; spread: number }>
) {
  if (!Array.isArray(quotes) || quotes.length === 0) {
    throw new Error('Historical quotes are required for UTC band analysis.');
  }
  const bands = [
    { id: 'ASIA_PROXY', label: '00:00–06:59 UTC · Asia proxy', startHour: 0, endHour: 7 },
    { id: 'EUROPE_PROXY', label: '07:00–12:59 UTC · Europe proxy', startHour: 7, endHour: 13 },
    { id: 'US_PROXY', label: '13:00–20:59 UTC · US proxy', startHour: 13, endHour: 21 },
    { id: 'LATE_UTC', label: '21:00–23:59 UTC · late UTC', startHour: 21, endHour: 24 }
  ];
  // Bucket observations in one pass rather than filtering the complete history
  // once per band. Keep only spread values and distinct UTC dates per bucket.
  const buckets = bands.map(() => ({
    values: [] as number[],
    dates: new Set<string>(),
    firstQuoteTimestamp: null as number | null,
    lastQuoteTimestamp: null as number | null
  }));
  let previousTimestamp = 0;
  for (const quote of quotes) {
    if (!Number.isSafeInteger(quote.timeMs) || quote.timeMs <= previousTimestamp
      || !Number.isFinite(quote.spread) || quote.spread < 0) {
      throw new Error('Historical quote data is invalid or not strictly chronological for UTC band analysis.');
    }
    previousTimestamp = quote.timeMs;
    const hour = new Date(quote.timeMs).getUTCHours();
    const bandIndex = bands.findIndex(band => hour >= band.startHour && hour < band.endHour);
    if (bandIndex < 0) throw new Error('Historical quote timestamp is invalid for UTC band analysis.');
    const bucket = buckets[bandIndex];
    bucket.values.push(quote.spread);
    bucket.dates.add(new Date(quote.timeMs).toISOString().slice(0, 10));
    if (bucket.firstQuoteTimestamp === null || quote.timeMs < bucket.firstQuoteTimestamp) {
      bucket.firstQuoteTimestamp = quote.timeMs;
    }
    if (bucket.lastQuoteTimestamp === null || quote.timeMs > bucket.lastQuoteTimestamp) {
      bucket.lastQuoteTimestamp = quote.timeMs;
    }
  }
  const groups = bands.map((band, index) => {
    const bucket = buckets[index];
    const values = bucket.values.sort((a, b) => a - b);
    const percentile = (p: number) => values.length ? values[Math.max(0, Math.ceil(p * values.length) - 1)] : null;
    return {
      id: band.id,
      label: band.label,
      quoteCount: values.length,
      observedUtcDateCount: bucket.dates.size,
      firstQuoteTimestamp: bucket.firstQuoteTimestamp,
      lastQuoteTimestamp: bucket.lastQuoteTimestamp,
      spreadPriceUnits: values.length ? {
        minimum: values[0],
        median: percentile(0.5),
        p90: percentile(0.9),
        p95: percentile(0.95),
        maximum: values[values.length - 1]
      } : null
    };
  });
  return {
    timezone: 'UTC',
    method: 'FIXED_UTC_CLOCK_BANDS_EVENT_WEIGHTED_NOT_TIME_WEIGHTED',
    bands: groups,
    note: 'Bands are fixed UTC clock windows and rough session proxies only. They do not adjust for daylight-saving changes, holidays, broker session schedules or liquidity. Counts and percentiles are event-weighted observations, not time-weighted spread exposure or executable fills.'
  };
}

/** Convert observed price-unit spreads into broker pip units using resolved pip size. */
export function convertCTraderSpreadPriceUnitsToPips(
  spreadPriceUnits: { minimum: number; mean: number; median: number; p90: number; p95: number; maximum: number },
  pipSize: number
) {
  if (!Number.isFinite(pipSize) || pipSize <= 0) throw new Error('Broker pip-size metadata is unresolved.');
  const values = Object.values(spreadPriceUnits);
  if (values.length !== 6 || values.some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error('Historical spread price-unit statistics are invalid.');
  }
  return Object.fromEntries(Object.entries(spreadPriceUnits).map(([key, value]) => [
    key, Number((value / pipSize).toFixed(4))
  ])) as { minimum: number; mean: number; median: number; p90: number; p95: number; maximum: number };
}
