import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareConservativeBacktestHistory } from './backtestDataReadiness.ts';

const asOfMs = Date.UTC(2027, 0, 1, 12, 0, 0);
const start = asOfMs - 3600_000;
const end = start + 1_200_000;
const candles = [
  { time: start / 1000, open: 10, high: 11, low: 9, close: 10.5 },
  { time: (start + 300_000) / 1000, open: 10.5, high: 12, low: 10, close: 11 },
  { time: (start + 600_000) / 1000, open: 11, high: 12, low: 10.5, close: 11.5 },
  { time: (start + 900_000) / 1000, open: 11.5, high: 12, low: 11, close: 11.7 }
];
const base = {
  source: 'cTrader Open API', environment: 'DEMO', symbol: 'EURUSD', instrumentType: 'FOREX', timeframe: 'M5',
  historyStart: start - 60_000, historyEnd: asOfMs, historyComplete: true,
  candles, requestedStart: start, requestedEnd: end, asOfMs
};

test('releases only completed candles after full range and chronology checks', () => {
  const result = prepareConservativeBacktestHistory(base);
  assert.equal(result.ready, true);
  assert.equal(result.candles.length, 4);
  assert.equal(result.backtestingEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('excludes a forming final candle from the simulation input', () => {
  const result = prepareConservativeBacktestHistory({
    ...base,
    candles: [...candles, { time: end / 1000, open: 11.7, high: 12, low: 11.6, close: 11.8 }],
    asOfMs: end + 60_000
  });
  assert.equal(result.ready, true);
  assert.equal(result.excludedFormingCandleCount, 1);
  assert.equal(result.candles.length, 4);
});

test('blocks future-dated broker candles instead of silently excluding them', () => {
  const futureCandle = {
    time: Math.floor(asOfMs / 1000) + 300,
    open: 11.7, high: 12, low: 11.6, close: 11.8
  };
  const result = prepareConservativeBacktestHistory({
    ...base,
    historyEnd: asOfMs + 600_000,
    requestedEnd: asOfMs,
    candles: [...candles, futureCandle]
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('timestamp in the future')));
  assert.deepEqual(result.candles, []);
});

test('blocks incomplete broker pagination', () => {
  const result = prepareConservativeBacktestHistory({ ...base, historyComplete: false });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('not confirmed')));
  assert.deepEqual(result.candles, []);
});

test('blocks invalid, duplicate or unordered candle history', () => {
  const result = prepareConservativeBacktestHistory({ ...base, candles: [...candles, candles[2]] });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => /strictly later|duplicate/i.test(error)));
  assert.deepEqual(result.candles, []);
});

test('blocks requested ranges outside broker window and insufficient coverage', () => {
  const outside = prepareConservativeBacktestHistory({ ...base, requestedStart: start - 600_000 });
  assert.equal(outside.ready, false);
  const truncated = prepareConservativeBacktestHistory({ ...base, requestedEnd: end + 900_000 });
  assert.equal(truncated.ready, false);
});

test('blocks unsupported timeframes, sources and environments', () => {
  const result = prepareConservativeBacktestHistory({ ...base, timeframe: 'TICK', source: 'manual upload', environment: 'UNKNOWN', instrumentType: 'CFD' });
  assert.equal(result.ready, false);
  assert.deepEqual(result.candles, []);
});

test('blocks malformed OHLC and fewer than two completed bars', () => {
  const malformed = prepareConservativeBacktestHistory({ ...base, candles: [{ ...candles[0], high: 1 }, candles[1]] });
  assert.equal(malformed.ready, false);
  const tooFew = prepareConservativeBacktestHistory({ ...base, candles: [candles[0]] });
  assert.equal(tooFew.ready, false);
});

test('blocks unexplained missing broker candles inside a requested trading session', () => {
  const result = prepareConservativeBacktestHistory({
    ...base,
    candles: [candles[0], candles[1], candles[3]]
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('unexplained gap')));
  assert.deepEqual(result.candles, []);
});

test('allows a bounded Friday-to-Monday Forex market closure gap', () => {
  const friday = Date.UTC(2027, 0, 1, 20, 0, 0);
  const monday = Date.UTC(2027, 0, 4, 2, 0, 0);
  const weekendCandles = [
    { time: friday / 1000, open: 10, high: 11, low: 9, close: 10.5 },
    { time: monday / 1000, open: 10.5, high: 12, low: 10, close: 11 }
  ];
  const result = prepareConservativeBacktestHistory({
    source: 'cTrader Open API', environment: 'DEMO', symbol: 'EURUSD', instrumentType: 'FOREX', timeframe: 'M5',
    historyStart: friday - 300_000, historyEnd: monday + 300_000, historyComplete: true,
    candles: weekendCandles, requestedStart: friday, requestedEnd: monday,
    asOfMs: Date.UTC(2027, 0, 4, 12, 0, 0)
  });
  assert.equal(result.ready, true);
  assert.equal(result.candles.length, 2);
});

test('does not apply Forex weekend closures to non-Forex instruments', () => {
  const friday = Date.UTC(2027, 0, 1, 20, 0, 0);
  const monday = Date.UTC(2027, 0, 4, 2, 0, 0);
  const result = prepareConservativeBacktestHistory({
    source: 'cTrader Open API', environment: 'DEMO', symbol: 'BTCUSD', instrumentType: 'CFD', timeframe: 'M5',
    historyStart: friday - 300_000, historyEnd: monday + 300_000, historyComplete: true,
    candles: [
      { time: friday / 1000, open: 10, high: 11, low: 9, close: 10.5 },
      { time: monday / 1000, open: 10.5, high: 12, low: 10, close: 11 }
    ],
    requestedStart: friday, requestedEnd: monday,
    asOfMs: Date.UTC(2027, 0, 4, 12, 0, 0)
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('Only explicitly classified Forex')));
  assert.deepEqual(result.candles, []);
});

test('allows the normal Friday-to-Monday gap in daily Forex candles', () => {
  const friday = Date.UTC(2027, 0, 1, 0, 0, 0);
  const monday = Date.UTC(2027, 0, 4, 0, 0, 0);
  const result = prepareConservativeBacktestHistory({
    source: 'cTrader Open API', environment: 'DEMO', symbol: 'EURUSD', instrumentType: 'FOREX', timeframe: 'D1',
    historyStart: friday - 86_400_000, historyEnd: monday + 86_400_000, historyComplete: true,
    candles: [
      { time: friday / 1000, open: 10, high: 11, low: 9, close: 10.5 },
      { time: monday / 1000, open: 10.5, high: 12, low: 10, close: 11 }
    ],
    requestedStart: friday, requestedEnd: monday,
    asOfMs: Date.UTC(2027, 0, 5, 12, 0, 0)
  });
  assert.equal(result.ready, true);
  assert.equal(result.candles.length, 2);
});


test('blocks invalid fixed simulation clock timestamps', () => {
  for (const invalidClock of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 'not-a-time']) {
    const result = prepareConservativeBacktestHistory({ ...base, asOfMs: invalidClock as number });
    assert.equal(result.ready, false);
    assert.ok(result.errors.some(error => error.includes('fixed simulation clock')));
    assert.deepEqual(result.candles, []);
  }
});
