import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CTRADER_MAX_HISTORICAL_TICK_WINDOW_MS,
  appendCTraderHistoricalTicks,
  appendCTraderHistoricalTickPages,
  normalizeCTraderHistoricalTickRows,
  decodeCTraderHistoricalTicks,
  planCTraderHistoricalTickWindows,
  prepareCTraderHistoricalTickPage,
  mergeCTraderBidAskTicks,
  assertCTraderTickWindowComplete,
  summarizeCTraderHistoricalSpreads,
  summarizeAndReleaseCTraderHistoricalQuotes,
  summarizeCTraderSpreadsByUtcBand,
  summarizeCTraderTickCadence,
  convertCTraderSpreadPriceUnitsToPips
} from './ctraderHistoricalTicks.ts';

test('paginates newest-first tick pages using the oldest timestamp and removes inclusive boundary duplicates', () => {
  const newestPage = prepareCTraderHistoricalTickPage([
    { timestamp: 1_800_000_000_030, tick: 1_100_003 },
    { timestamp: -20, tick: -2 },
    { timestamp: -10, tick: 5 }
  ], 5, 1_800_000_000_000, 1_800_000_000_030);
  assert.equal(newestPage.oldestTimestamp, 1_800_000_000_000);
  assert.deepEqual(newestPage.ticks.map(t => t.timeMs), [
    1_800_000_000_000, 1_800_000_000_010, 1_800_000_000_030
  ]);

  const olderPage = prepareCTraderHistoricalTickPage([
    { timestamp: 1_800_000_000_000, tick: 1_100_006 },
    { timestamp: -10, tick: -1 },
    { timestamp: -10, tick: 2 }
  ], 5, 1_799_999_999_900, 1_800_000_000_000, 1_800_000_000_000);
  assert.equal(olderPage.oldestTimestamp, 1_799_999_999_980);
  assert.deepEqual(olderPage.ticks.map(t => t.timeMs), [
    1_799_999_999_980, 1_799_999_999_990
  ]);
  assert.throws(() => prepareCTraderHistoricalTickPage([
    { timestamp: 1_800_000_000_100, tick: 1_100_000 }
  ], 5, 1_800_000_000_000, 1_800_000_000_050), /outside the requested time window/);
});

test('rejects malformed tick-page windows and pagination boundaries before decoding', () => {
  const validRows = [{ timestamp: 1_800_000_000_000, tick: 1_100_000 }];
  for (const [from, to] of [[0, 10], [-1, 10], [1.5, 10], [10, 9], [1, Number.MAX_SAFE_INTEGER + 1]] as number[][]) {
    assert.throws(() => prepareCTraderHistoricalTickPage(validRows, 5, from, to), /time window is invalid/);
  }
  for (const boundary of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, 1_799_999_999_999, 1_800_000_000_001]) {
    assert.throws(() => prepareCTraderHistoricalTickPage(
      validRows, 5, 1_800_000_000_000, 1_800_000_000_000, boundary
    ), /pagination boundary is invalid/);
  }
  assert.deepEqual(prepareCTraderHistoricalTickPage(
    validRows, 5, 1_800_000_000_000, 1_800_000_000_000, 1_800_000_000_000
  ).ticks.map(tick => tick.timeMs), [1_800_000_000_000]);
});

test('accepts empty tick payloads but rejects malformed non-array payloads', () => {
  assert.deepEqual(normalizeCTraderHistoricalTickRows(undefined), []);
  assert.deepEqual(normalizeCTraderHistoricalTickRows(null), []);
  const rows = [{ timestamp: 1_800_000_000_000, tick: 1 }];
  assert.equal(normalizeCTraderHistoricalTickRows(rows), rows);
  assert.throws(() => normalizeCTraderHistoricalTickRows({ tick: 1 }), /response is malformed/);
  assert.throws(() => normalizeCTraderHistoricalTickRows('[]'), /response is malformed/);
});

test('appends large historical tick batches without spread-argument limits', () => {
  const target: number[] = [];
  const incoming = Array.from({ length: 200_000 }, (_, index) => index);
  assert.equal(appendCTraderHistoricalTicks(target, incoming, 300_000), 200_000);
  assert.equal(target[199_999], 199_999);
  assert.throws(() => appendCTraderHistoricalTicks(target, incoming, 300_000), /safe per-side processing limit/);
});

test('appends newest-first pages chronologically and releases page buffers', () => {
  const pages = [
    [{ timeMs: 5, price: 1.5 }, { timeMs: 6, price: 1.6 }],
    [{ timeMs: 2, price: 1.2 }, { timeMs: 3, price: 1.3 }, { timeMs: 4, price: 1.4 }],
    [{ timeMs: 1, price: 1.1 }]
  ];
  const target = [{ timeMs: 0, price: 1.0 }];
  assert.equal(appendCTraderHistoricalTickPages(target, pages, 10), 7);
  assert.deepEqual(target.map(tick => tick.timeMs), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(pages.map(page => page.length), [0, 0, 0]);

  const invalidPages = [
    [{ timeMs: 4, price: 1.4 }],
    [{ timeMs: 3, price: 1.3 }, { timeMs: 5, price: 1.5 }]
  ];
  const unchanged = [{ timeMs: 0, price: 1.0 }];
  assert.throws(() => appendCTraderHistoricalTickPages(unchanged, invalidPages, 10), /strictly chronological/);
  assert.deepEqual(unchanged.map(tick => tick.timeMs), [0]);
  assert.equal(invalidPages[0].length, 1);
  assert.throws(() => appendCTraderHistoricalTickPages(unchanged, [[{ timeMs: 1, price: 1.1 }]], 1), /safe per-side processing limit/);
  assert.deepEqual(unchanged.map(tick => tick.timeMs), [0]);
});

test('reconstructs newest-first cTrader signed deltas into ascending absolute ticks', () => {
  assert.deepEqual(decodeCTraderHistoricalTicks([
    { timestamp: 1_800_000_000_030, tick: 1_100_003 },
    { timestamp: -20, tick: -2 },
    { timestamp: -10, tick: 5 }
  ], 5), [
    { timeMs: 1_800_000_000_000, price: 11.00006 },
    { timeMs: 1_800_000_000_010, price: 11.00001 },
    { timeMs: 1_800_000_000_030, price: 11.00003 }
  ]);
});

test('rejects malformed, unsafe, non-monotonic and non-positive reconstructed ticks', () => {
  assert.throws(() => decodeCTraderHistoricalTicks([{ timestamp: 'bad', tick: 1 }], 5));
  assert.throws(() => decodeCTraderHistoricalTicks([{ timestamp: 1_800_000_000_000, tick: 1 }, { timestamp: 0, tick: 1 }], 5));
  assert.throws(() => decodeCTraderHistoricalTicks([{ timestamp: 1_800_000_000_000, tick: 1 }, { timestamp: 1, tick: 1 }], 5));
  assert.throws(() => decodeCTraderHistoricalTicks([{ timestamp: 1_800_000_000_000, tick: 1 }, { timestamp: 1, tick: -2 }], 5));
  assert.throws(() => decodeCTraderHistoricalTicks([{ timestamp: Number.MAX_SAFE_INTEGER + 1, tick: 1 }], 5));
});

test('splits long history into non-overlapping windows of at most seven days', () => {
  const from = 1_800_000_000_000;
  const to = from + CTRADER_MAX_HISTORICAL_TICK_WINDOW_MS * 2 + 100;
  const windows = planCTraderHistoricalTickWindows(from, to);
  assert.equal(windows.length, 3);
  assert.equal(windows[0].fromTimestamp, from);
  assert.equal(windows[0].toTimestamp + 1, windows[1].fromTimestamp);
  assert.ok(windows.every(w => w.toTimestamp - w.fromTimestamp <= CTRADER_MAX_HISTORICAL_TICK_WINDOW_MS));
  assert.equal(windows[2].toTimestamp, to);
});

test('rejects invalid tick history ranges', () => {
  assert.throws(() => planCTraderHistoricalTickWindows(10, 10));
  assert.throws(() => planCTraderHistoricalTickWindows(-1, 20));
  assert.throws(() => planCTraderHistoricalTickWindows(1.2, 20));
});

test('covers exact tick-window boundaries without overlap or millisecond gaps', () => {
  const from = 1_800_000_000_000;
  const dayWindow = CTRADER_MAX_HISTORICAL_TICK_WINDOW_MS;

  const singleMillisecond = planCTraderHistoricalTickWindows(from, from + 1);
  assert.deepEqual(singleMillisecond, [
    { fromTimestamp: from, toTimestamp: from + 1 }
  ]);

  const exactMaximum = planCTraderHistoricalTickWindows(from, from + dayWindow);
  assert.deepEqual(exactMaximum, [
    { fromTimestamp: from, toTimestamp: from + dayWindow }
  ]);

  const oneMillisecondBeyond = planCTraderHistoricalTickWindows(from, from + dayWindow + 1);
  assert.equal(oneMillisecondBeyond.length, 2);
  assert.equal(oneMillisecondBeyond[0].fromTimestamp, from);
  assert.equal(oneMillisecondBeyond[0].toTimestamp, from + dayWindow);
  assert.equal(oneMillisecondBeyond[1].fromTimestamp, from + dayWindow + 1);
  assert.equal(oneMillisecondBeyond[1].toTimestamp, from + dayWindow + 1);

  for (let index = 1; index < oneMillisecondBeyond.length; index += 1) {
    assert.equal(oneMillisecondBeyond[index - 1].toTimestamp + 1, oneMillisecondBeyond[index].fromTimestamp);
  }
});

test('merges large chronological bid and ask histories in linear time', () => {
  const start = 1_800_000_000_000;
  const bid = Array.from({ length: 100_000 }, (_, index) => ({ timeMs: start + index * 2, price: 1.1 }));
  const ask = Array.from({ length: 100_000 }, (_, index) => ({ timeMs: start + index * 2 + 1, price: 1.1002 }));
  const quotes = mergeCTraderBidAskTicks(bid, ask, 2);
  assert.equal(quotes.length, 199_999);
  assert.equal(quotes[0].timeMs, start + 1);
  assert.equal(quotes[quotes.length - 1].timeMs, start + 199_999);
  assert.equal(quotes[0].olderSide, 'BID');
});

test('merges bid and ask updates only while both quote sides are sufficiently fresh', () => {
  const quotes = mergeCTraderBidAskTicks(
    [{ timeMs: 1_000, price: 1.1 }, { timeMs: 2_000, price: 1.1001 }],
    [{ timeMs: 1_500, price: 1.1002 }, { timeMs: 10_000, price: 1.1003 }],
    1_000
  );
  assert.deepEqual(quotes, [
    { timeMs: 1_500, bid: 1.1, ask: 1.1002, spread: 0.0002, sideSkewMs: 500, olderSide: 'BID' },
    { timeMs: 2_000, bid: 1.1001, ask: 1.1002, spread: 0.0001, sideSkewMs: 500, olderSide: 'ASK' }
  ]);
});

test('rejects crossed quotes and invalid side ordering', () => {
  assert.throws(() => mergeCTraderBidAskTicks(
    [{ timeMs: 1_000, price: 1.101 }], [{ timeMs: 1_000, price: 1.1 }]
  ), /crossed quote/);
  assert.throws(() => mergeCTraderBidAskTicks(
    [{ timeMs: 2_000, price: 1.1 }, { timeMs: 1_000, price: 1.1 }], []
  ), /chronological/);
});

test('does not accept a truncated historical tick response', () => {
  assert.equal(assertCTraderTickWindowComplete(false), true);
  assert.throws(() => assertCTraderTickWindowComplete(true), /incomplete/);
  assert.throws(() => assertCTraderTickWindowComplete(undefined), /incomplete/);
});


test('summarizes observed spreads using nearest-rank percentiles and price units', () => {
  const result = summarizeCTraderHistoricalSpreads([
    { timeMs: 1_000, bid: 1.1, ask: 1.1001, spread: 0.0001, sideSkewMs: 10, olderSide: 'BID' },
    { timeMs: 2_000, bid: 1.1, ask: 1.1002, spread: 0.0002, sideSkewMs: 20, olderSide: 'ASK' },
    { timeMs: 3_000, bid: 1.1, ask: 1.1003, spread: 0.0003, sideSkewMs: 5, olderSide: 'ASK' },
    { timeMs: 4_000, bid: 1.1, ask: 1.1004, spread: 0.0004, sideSkewMs: 15, olderSide: 'BID' }
  ]);
  assert.equal(result.quoteCount, 4);
  assert.equal(result.spreadPriceUnits.minimum, 0.0001);
  assert.equal(result.spreadPriceUnits.median, 0.0002);
  assert.equal(result.spreadPriceUnits.p90, 0.0004);
  assert.equal(result.spreadPriceUnits.p95, 0.0004);
  assert.equal(result.spreadPriceUnits.maximum, 0.0004);
  assert.equal(result.maxObservedSideSkewMs, 20);
  assert.deepEqual(result.olderSideCounts, { BID: 2, ASK: 2, SAME_TIMESTAMP: 0 });
  assert.deepEqual(result.sideSkewMs, { median: 10, p90: 20, maximum: 20, mean: 12.5 });
  assert.equal(result.observationSpanMs, 3_000);
  assert.equal(result.quoteIntervalMs.median, 1_000);
  assert.equal(result.quoteIntervalMs.p90, 1_000);
  assert.equal(result.quoteIntervalMs.maximum, 1_000);
  assert.equal(result.quoteIntervalMs.mean, 1_000);
  assert.equal(result.samplingMethod, 'EVENT_WEIGHTED_QUOTE_OBSERVATIONS_NOT_TIME_WEIGHTED');
});

test('releases reconstructed quote buffers after producing a detached spread summary', () => {
  const quotes = [
    { timeMs: 1_800_000_000_000, bid: 1.1, ask: 1.1002, spread: 0.0002, sideSkewMs: 0, olderSide: 'SAME_TIMESTAMP' as const },
    { timeMs: 1_800_000_001_000, bid: 1.1001, ask: 1.1003, spread: 0.0002, sideSkewMs: 100, olderSide: 'BID' as const }
  ];
  const summary = summarizeAndReleaseCTraderHistoricalQuotes(quotes);
  assert.equal(quotes.length, 0);
  assert.equal(summary.quoteCount, 2);
  assert.equal(summary.spreadPriceUnits.median, 0.0002);
});

test('rejects empty, crossed, inconsistent and unordered quote series for spread summary', () => {
  assert.throws(() => summarizeCTraderHistoricalSpreads([]), /No synchronized/);
  assert.throws(() => summarizeCTraderHistoricalSpreads([
    { timeMs: 1_000, bid: 1.2, ask: 1.1, spread: -0.1, sideSkewMs: 0, olderSide: 'SAME_TIMESTAMP' }
  ]), /invalid/);
  assert.throws(() => summarizeCTraderHistoricalSpreads([
    { timeMs: 1_000, bid: 1.1, ask: 1.1002, spread: 0.0001, sideSkewMs: 0, olderSide: 'SAME_TIMESTAMP' }
  ]), /invalid/);
  assert.throws(() => summarizeCTraderHistoricalSpreads([
    { timeMs: 2_000, bid: 1.1, ask: 1.1001, spread: 0.0001, sideSkewMs: 0, olderSide: 'SAME_TIMESTAMP' },
    { timeMs: 1_000, bid: 1.1, ask: 1.1001, spread: 0.0001, sideSkewMs: 0, olderSide: 'SAME_TIMESTAMP' }
  ]), /invalid/);
});

test('aggregates large UTC bands without spreading broker-sized arrays into function arguments', () => {
  const count = 200_000;
  const quotes = Array.from({ length: count }, (_, index) => ({
    timeMs: Date.UTC(2027, 0, 1, 1, 0) + index,
    spread: 0.0001
  }));
  const result = summarizeCTraderSpreadsByUtcBand(quotes);
  assert.equal(result.bands[0].quoteCount, count);
  assert.equal(result.bands[0].firstQuoteTimestamp, quotes[0].timeMs);
  assert.equal(result.bands[0].lastQuoteTimestamp, quotes[count - 1].timeMs);
});

test('converts observed spread price units to pips only with valid broker pip size', () => {
  const result = convertCTraderSpreadPriceUnitsToPips({
    minimum: 0.0001, mean: 0.0002, median: 0.0002, p90: 0.0004, p95: 0.0005, maximum: 0.0006
  }, 0.0001);
  assert.deepEqual(result, { minimum: 1, mean: 2, median: 2, p90: 4, p95: 5, maximum: 6 });
  assert.throws(() => convertCTraderSpreadPriceUnitsToPips({
    minimum: 0, mean: 0, median: 0, p90: 0, p95: 0, maximum: 0
  }, 0), /pip-size/);
  assert.throws(() => convertCTraderSpreadPriceUnitsToPips({
    minimum: 0, mean: 0, median: 0, p90: 0, p95: 0, maximum: -1
  }, 0.0001), /statistics are invalid/);
});


test('reports one-observation spread coverage without inventing quote intervals', () => {
  const result = summarizeCTraderHistoricalSpreads([
    { timeMs: 1_000, bid: 1.1, ask: 1.1001, spread: 0.0001, sideSkewMs: 0, olderSide: 'SAME_TIMESTAMP' }
  ]);
  assert.equal(result.observationSpanMs, 0);
  assert.deepEqual(result.quoteIntervalMs, { median: null, p90: null, maximum: null, mean: null });
});


test('groups historical spread observations into fixed UTC proxy bands without DST claims', () => {
  const result = summarizeCTraderSpreadsByUtcBand([
    { timeMs: Date.UTC(2027, 0, 1, 6, 59), spread: 0.0001 },
    { timeMs: Date.UTC(2027, 0, 1, 7, 0), spread: 0.0002 },
    { timeMs: Date.UTC(2027, 0, 1, 13, 0), spread: 0.0003 },
    { timeMs: Date.UTC(2027, 0, 1, 21, 0), spread: 0.0004 },
    { timeMs: Date.UTC(2027, 0, 2, 7, 0), spread: 0.0002 }
  ]);
  assert.equal(result.timezone, 'UTC');
  assert.equal(result.method, 'FIXED_UTC_CLOCK_BANDS_EVENT_WEIGHTED_NOT_TIME_WEIGHTED');
  assert.deepEqual(result.bands.map(band => band.quoteCount), [1, 2, 1, 1]);
  assert.deepEqual(result.bands.map(band => band.observedUtcDateCount), [1, 2, 1, 1]);
  assert.deepEqual(result.bands.map(band => band.spreadPriceUnits?.median), [0.0001, 0.0002, 0.0003, 0.0004]);
  assert.equal(result.bands[1].firstQuoteTimestamp, Date.UTC(2027, 0, 1, 7, 0));
  assert.equal(result.bands[1].lastQuoteTimestamp, Date.UTC(2027, 0, 2, 7, 0));
  assert.match(result.note, /daylight-saving/);
  assert.deepEqual(summarizeCTraderSpreadsByUtcBand([
    { timeMs: Date.UTC(2027, 0, 1, 12, 0), spread: 0.0001 }
  ]).bands.map(band => band.quoteCount), [0, 1, 0, 0]);
  assert.throws(() => summarizeCTraderSpreadsByUtcBand([]), /required/);
});


test('summarizes large tick cadence series with bounded intermediate allocations', () => {
  const start = 1_800_000_000_000;
  const ticks = Array.from({ length: 200_000 }, (_, index) => ({
    timeMs: start + index * 1_000 + (index >= 100_000 ? 69_000 : 0)
  }));
  const summary = summarizeCTraderTickCadence(ticks);
  assert.equal(summary.tickCount, 200_000);
  assert.equal(summary.longGapCounts.over60Seconds, 1);
  assert.deepEqual(summary.longestGap, {
    fromTimestamp: start + 99_999 * 1_000,
    toTimestamp: start + 100_000 * 1_000 + 69_000,
    durationMs: 70_000
  });
});

test('summarizes raw one-sided bid and ask tick cadence independently', () => {
  const result = summarizeCTraderTickCadence([
    { timeMs: 1_000 }, { timeMs: 1_100 }, { timeMs: 1_500 }, { timeMs: 3_000 }
  ]);
  assert.equal(result.tickCount, 4);
  assert.equal(result.observationSpanMs, 2_000);
  assert.deepEqual(result.intervalMs, { median: 400, p90: 1_500, maximum: 1_500, mean: 666.67 });
  assert.equal(result.method, 'RAW_SIDE_EVENT_INTERVALS_NOT_TIME_WEIGHTED');
  assert.deepEqual(result.longGapCounts, { over1Second: 1, over5Seconds: 0, over30Seconds: 0, over60Seconds: 0 });
  const longGaps = summarizeCTraderTickCadence([
    { timeMs: 1_000 }, { timeMs: 2_001 }, { timeMs: 7_002 }, { timeMs: 37_003 }, { timeMs: 97_004 }
  ]);
  assert.deepEqual(longGaps.longGapCounts, { over1Second: 4, over5Seconds: 3, over30Seconds: 2, over60Seconds: 1 });
  assert.deepEqual(longGaps.longestGap, { fromTimestamp: 37_003, toTimestamp: 97_004, durationMs: 60_001 });
  assert.equal(summarizeCTraderTickCadence([]).longestGap, null);
  assert.equal(summarizeCTraderTickCadence([{ timeMs: 1_000 }]).longestGap, null);
  assert.deepEqual(summarizeCTraderTickCadence([]).intervalMs, { median: null, p90: null, maximum: null, mean: null });
  assert.deepEqual(summarizeCTraderTickCadence([{ timeMs: 1_000 }]).intervalMs, { median: null, p90: null, maximum: null, mean: null });
  assert.throws(() => summarizeCTraderTickCadence([{ timeMs: 1_000 }, { timeMs: 1_000 }]), /chronological/);
});

test('UTC spread-band analysis rejects non-positive and unordered timestamps', () => {
  assert.throws(() => summarizeCTraderSpreadsByUtcBand([
    { timeMs: 0, spread: 0.0001 }
  ]), /strictly chronological/);
  assert.throws(() => summarizeCTraderSpreadsByUtcBand([
    { timeMs: 2_000, spread: 0.0001 },
    { timeMs: 1_000, spread: 0.0001 }
  ]), /strictly chronological/);
  assert.throws(() => summarizeCTraderSpreadsByUtcBand([
    { timeMs: 1_000, spread: 0.0001 },
    { timeMs: 1_000, spread: 0.0001 }
  ]), /strictly chronological/);
});
