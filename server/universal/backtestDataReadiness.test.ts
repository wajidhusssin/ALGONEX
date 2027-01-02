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


test('allows IC Markets Sunday Forex reopening in both published server-time offsets', () => {
  const cases = [
    { friday: Date.UTC(2027, 0, 1, 20, 55, 0), sunday: Date.UTC(2027, 0, 3, 21, 0, 0), brokerName: 'IC Markets Global' },
    { friday: Date.UTC(2027, 0, 1, 21, 55, 0), sunday: Date.UTC(2027, 0, 3, 22, 0, 0), brokerName: 'IC Markets' }
  ];
  for (const item of cases) {
    const result = prepareConservativeBacktestHistory({
      source: 'cTrader Open API', environment: 'DEMO', brokerName: item.brokerName,
      symbol: 'EURUSD', instrumentType: 'FOREX', timeframe: 'M5',
      historyStart: item.friday - 300_000, historyEnd: item.sunday + 600_000, historyComplete: true,
      candles: [
        { time: item.friday / 1000, open: 10, high: 11, low: 9, close: 10.5 },
        { time: item.sunday / 1000, open: 10.5, high: 12, low: 10, close: 11 }
      ],
      requestedStart: item.friday, requestedEnd: item.sunday + 300_000,
      asOfMs: Date.UTC(2027, 0, 4, 12, 0, 0)
    });
    assert.equal(result.ready, true, result.errors.join('; '));
    assert.equal(result.candles.length, 2);
  }
});

test('does not apply IC Markets Sunday reopening to unknown or other brokers', () => {
  const friday = Date.UTC(2027, 0, 1, 20, 55, 0);
  const sunday = Date.UTC(2027, 0, 3, 21, 0, 0);
  for (const brokerName of [null, 'Other Broker']) {
    const result = prepareConservativeBacktestHistory({
      source: 'cTrader Open API', environment: 'DEMO', brokerName,
      symbol: 'EURUSD', instrumentType: 'FOREX', timeframe: 'M5',
      historyStart: friday - 300_000, historyEnd: sunday + 600_000, historyComplete: true,
      candles: [
        { time: friday / 1000, open: 10, high: 11, low: 9, close: 10.5 },
        { time: sunday / 1000, open: 10.5, high: 12, low: 10, close: 11 }
      ],
      requestedStart: friday, requestedEnd: sunday + 300_000,
      asOfMs: Date.UTC(2027, 0, 4, 12, 0, 0)
    });
    assert.equal(result.ready, false);
    assert.ok(result.errors.some(error => error.includes('unexplained gap')));
    assert.deepEqual(result.candles, []);
  }
});

test('does not treat an early Sunday candle as the IC Markets weekly reopening', () => {
  const friday = Date.UTC(2027, 0, 1, 20, 55, 0);
  const earlySunday = Date.UTC(2027, 0, 3, 19, 0, 0);
  const result = prepareConservativeBacktestHistory({
    source: 'cTrader Open API', environment: 'DEMO', brokerName: 'IC Markets Global',
    symbol: 'EURUSD', instrumentType: 'FOREX', timeframe: 'M5',
    historyStart: friday - 300_000, historyEnd: earlySunday + 600_000, historyComplete: true,
    candles: [
      { time: friday / 1000, open: 10, high: 11, low: 9, close: 10.5 },
      { time: earlySunday / 1000, open: 10.5, high: 12, low: 10, close: 11 }
    ],
    requestedStart: friday, requestedEnd: earlySunday + 300_000,
    asOfMs: Date.UTC(2027, 0, 4, 12, 0, 0)
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('unexplained gap')));
  assert.deepEqual(result.candles, []);
});


test('keeps unverified IC Markets daily M1 rollover-sized gaps blocked in both server offsets', () => {
  const cases = [
    { before: Date.UTC(2027, 0, 4, 21, 58, 0), after: Date.UTC(2027, 0, 4, 22, 2, 0) },
    { before: Date.UTC(2027, 6, 5, 20, 58, 0), after: Date.UTC(2027, 6, 5, 21, 2, 0) }
  ];
  for (const item of cases) {
    const result = prepareConservativeBacktestHistory({
      source: 'cTrader Open API', environment: 'DEMO', brokerName: 'IC Markets Global',
      symbol: 'EURUSD', instrumentType: 'FOREX', timeframe: 'M1',
      historyStart: item.before - 60_000, historyEnd: item.after + 120_000, historyComplete: true,
      candles: [
        { time: item.before / 1000, open: 10, high: 11, low: 9, close: 10.5 },
        { time: item.after / 1000, open: 10.5, high: 12, low: 10, close: 11 }
      ],
      requestedStart: item.before, requestedEnd: item.after + 60_000,
      asOfMs: Date.UTC(2027, 6, 6, 12, 0, 0)
    });
    assert.equal(result.ready, false);
    assert.ok(result.errors.some(error => error.includes('unexplained gap')));
    assert.deepEqual(result.candles, []);
  }
});


test('blocks candle timestamps outside the supported JavaScript UTC calendar range', () => {
  const first = 8_640_000_000_001;
  const second = first + 300;
  const result = prepareConservativeBacktestHistory({
    ...base,
    requestedStart: first * 1000,
    requestedEnd: (second + 300) * 1000,
    historyStart: first * 1000,
    historyEnd: (second + 600) * 1000,
    asOfMs: (second + 3600) * 1000,
    candles: [
      { time: first, open: 10, high: 11, low: 9, close: 10.5 },
      { time: second, open: 10.5, high: 12, low: 10, close: 11 }
    ]
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('supported UTC calendar range')));
  assert.deepEqual(result.candles, []);
});
