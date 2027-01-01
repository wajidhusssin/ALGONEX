import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMarketSignal } from './marketSignalEngine.ts';

const now = Date.parse('2027-01-01T12:00:00.000Z');
const makeCandles = () => Array.from({ length: 100 }, (_, index) => {
  const close = 1.1 + index * 0.00001 + Math.sin(index / 3) * 0.00008;
  const open = close - (index % 2 === 0 ? 0.00002 : -0.00002);
  return {
    timeUtc: new Date(now - 60_000 - (99 - index) * 300_000).toISOString(),
    open,
    high: Math.max(open, close) + 0.00005,
    low: Math.min(open, close) - 0.00005,
    close,
    volume: 100 + index
  };
});
const makeInput = (candles = makeCandles()) => ({
  symbol: 'EURUSD',
  timeframe: 'M5',
  candles,
  source: 'MT5_AUTHENTICATED',
  updatedAtUtc: new Date(now - 10_000).toISOString(),
  news: [],
  events: [],
  calendarFresh: true,
  now
});

test('market signal engine accepts strictly chronological authenticated candles', () => {
  const result = buildMarketSignal(makeInput());
  assert.equal(result.symbol, 'EURUSD');
  assert.equal(result.timeframe, 'M5');
  assert.notEqual(result.reason, 'Candle sequence is not strictly chronological. Data was not reordered.');
});

test('market signal engine does not silently sort out-of-order source candles', () => {
  const candles = makeCandles();
  [candles[70], candles[71]] = [candles[71], candles[70]];
  const result = buildMarketSignal(makeInput(candles));
  assert.equal(result.status, 'WAIT');
  assert.equal(result.reason, 'Candle sequence is not strictly chronological. Data was not reordered.');
  assert.ok(result.warnings.some(warning => warning.includes('duplicated or out of order')));
});

test('market signal engine rejects duplicate source candle timestamps', () => {
  const candles = makeCandles();
  candles[80] = { ...candles[80], timeUtc: candles[79].timeUtc };
  const result = buildMarketSignal(makeInput(candles));
  assert.equal(result.status, 'WAIT');
  assert.match(result.reason, /not strictly chronological/);
});

test('market signal engine rejects invalid bars instead of silently dropping them', () => {
  const candles = makeCandles();
  candles[50] = { ...candles[50], high: 0 };
  const result = buildMarketSignal(makeInput(candles));
  assert.equal(result.status, 'WAIT');
  assert.match(result.reason, /invalid bars/);
});

test('market signal engine rejects unsupported timeframes instead of assuming M15 freshness', () => {
  const result = buildMarketSignal({ ...makeInput(), timeframe: 'M2' });
  assert.equal(result.status, 'WAIT');
  assert.match(result.reason, /timeframe is unsupported/);
});
