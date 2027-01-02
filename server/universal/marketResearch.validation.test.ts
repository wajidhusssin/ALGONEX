import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMarketStructure } from './marketResearch.ts';

const candles = Array.from({ length: 12 }, (_, index) => ({
  time: 1000 + index * 60,
  open: 10 + index * 0.1,
  high: 10.5 + index * 0.1,
  low: 9.5 + index * 0.1,
  close: 10.2 + index * 0.1,
  volume: 100
}));

test('rejects sparse candle histories with a controlled validation error', () => {
  const sparse = [...candles];
  delete (sparse as any[])[4];
  assert.throws(() => analyzeMarketStructure(sparse), /Missing OHLC candle at index 4/);
});

test('rejects invalid analysis options rather than silently producing empty or malformed output', () => {
  assert.throws(() => analyzeMarketStructure(candles, { pivotStrength: Number.NaN }), /Pivot strength/);
  assert.throws(() => analyzeMarketStructure(candles, { profileBins: 7 }), /Volume profile bins/);
  assert.throws(() => analyzeMarketStructure(candles, { equalLevelToleranceBps: Number.POSITIVE_INFINITY }), /Equal-level tolerance/);
  assert.throws(() => analyzeMarketStructure(candles, null as any), /options must be a valid object/);
});

test('rejects volume-profile aggregation overflow instead of returning infinite totals', () => {
  const extremeVolume = candles.map(candle => ({ ...candle, volume: 1e308 }));
  assert.throws(() => analyzeMarketStructure(extremeVolume), /Volume profile aggregation overflowed/);
});

test('rejects finite prices whose combined range overflows numeric representation', () => {
  const extremePrices = candles.map(candle => ({
    ...candle,
    open: 1e308,
    high: 1e308,
    low: 1e308,
    close: 1e308
  }));
  extremePrices[11] = { ...extremePrices[11], low: -1e308, open: -1e308, high: -1e308, close: -1e308 };
  assert.throws(() => analyzeMarketStructure(extremePrices), /price range overflowed/);
});
