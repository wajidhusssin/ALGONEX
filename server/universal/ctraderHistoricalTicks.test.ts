import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CTRADER_MAX_HISTORICAL_TICK_WINDOW_MS,
  decodeCTraderHistoricalTicks,
  planCTraderHistoricalTickWindows,
  mergeCTraderBidAskTicks,
  assertCTraderTickWindowComplete
} from './ctraderHistoricalTicks.ts';

test('reconstructs cTrader timestamp and price deltas into absolute ticks', () => {
  assert.deepEqual(decodeCTraderHistoricalTicks([
    { timestamp: 1_800_000_000_000, tick: 1_100_000 },
    { timestamp: 10, tick: 5 },
    { timestamp: 20, tick: -2 }
  ], 5), [
    { timeMs: 1_800_000_000_000, price: 11 },
    { timeMs: 1_800_000_000_010, price: 11.00005 },
    { timeMs: 1_800_000_000_030, price: 11.00003 }
  ]);
});

test('rejects malformed, unsafe, non-monotonic and non-positive reconstructed ticks', () => {
  assert.throws(() => decodeCTraderHistoricalTicks([{ timestamp: 'bad', tick: 1 }], 5));
  assert.throws(() => decodeCTraderHistoricalTicks([{ timestamp: 1_800_000_000_000, tick: 1 }, { timestamp: 0, tick: 1 }], 5));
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

test('merges bid and ask updates only while both quote sides are sufficiently fresh', () => {
  const quotes = mergeCTraderBidAskTicks(
    [{ timeMs: 1_000, price: 1.1 }, { timeMs: 2_000, price: 1.1001 }],
    [{ timeMs: 1_500, price: 1.1002 }, { timeMs: 10_000, price: 1.1003 }],
    1_000
  );
  assert.deepEqual(quotes, [
    { timeMs: 1_500, bid: 1.1, ask: 1.1002, spread: 0.0002, sideSkewMs: 500 },
    { timeMs: 2_000, bid: 1.1001, ask: 1.1002, spread: 0.0001, sideSkewMs: 500 }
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
