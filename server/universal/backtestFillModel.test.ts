import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBracketExit, validateBacktestCandles } from './backtestFillModel.ts';

const candle = (time: number, open: number, high: number, low: number, close: number) => ({ time, open, high, low, close });

test('requires at least two candles and strictly increasing timestamps', () => {
  assert.equal(validateBacktestCandles([candle(1, 10, 11, 9, 10), candle(2, 10, 11, 9, 10)]).valid, true);
  assert.equal(validateBacktestCandles([candle(2, 10, 11, 9, 10), candle(1, 10, 11, 9, 10)]).valid, false);
  assert.equal(validateBacktestCandles([candle(1, 10, 11, 9, 10), candle(1, 10, 11, 9, 10)]).valid, false);
  assert.equal(validateBacktestCandles([]).valid, false);
});

test('rejects malformed OHLC rather than sorting or repairing it', () => {
  assert.equal(validateBacktestCandles([candle(1, 10, 9, 8, 10), candle(2, 10, 11, 9, 10)]).valid, false);
});

test('long stop gaps fill from the worse opening price plus adverse slippage', () => {
  const result = resolveBracketExit({
    candle: candle(2, 94, 96, 93, 95), direction: 'LONG',
    stopPrice: 95, targetPrice: 110, pipSize: 0.01, slippagePips: 2
  });
  assert.equal(result?.reason, 'STOP_LOSS');
  assert.equal(result?.gapThroughStop, true);
  assert.equal(result?.fillPrice, 93.98);
});

test('short stop gaps fill from the worse opening price plus adverse slippage', () => {
  const result = resolveBracketExit({
    candle: candle(2, 106, 107, 104, 105), direction: 'SHORT',
    stopPrice: 105, targetPrice: 90, pipSize: 0.01, slippagePips: 2
  });
  assert.equal(result?.reason, 'STOP_LOSS');
  assert.equal(result?.fillPrice, 106.02);
});

test('when stop and target both trade in one bar, stop is selected conservatively', () => {
  const result = resolveBracketExit({
    candle: candle(2, 100, 112, 94, 105), direction: 'LONG',
    stopPrice: 95, targetPrice: 110, pipSize: 0.01, slippagePips: 0
  });
  assert.equal(result?.reason, 'STOP_LOSS');
  assert.equal(result?.conservativeCollision, true);
});

test('target fills at its trigger less adverse slippage for long trades', () => {
  const result = resolveBracketExit({
    candle: candle(2, 100, 111, 99, 108), direction: 'LONG',
    stopPrice: 95, targetPrice: 110, pipSize: 0.01, slippagePips: 2
  });
  assert.equal(result?.reason, 'TAKE_PROFIT');
  assert.equal(result?.fillPrice, 109.98);
});

test('returns null when neither bracket level is reached', () => {
  assert.equal(resolveBracketExit({
    candle: candle(2, 100, 104, 98, 102), direction: 'LONG',
    stopPrice: 95, targetPrice: 110, pipSize: 0.01, slippagePips: 0
  }), null);
});

test('rejects invalid pip size, slippage and directionally inverted brackets', () => {
  assert.throws(() => resolveBracketExit({
    candle: candle(2, 100, 104, 98, 102), direction: 'LONG',
    stopPrice: 95, targetPrice: 110, pipSize: 0, slippagePips: 0
  }));
  assert.throws(() => resolveBracketExit({
    candle: candle(2, 100, 104, 98, 102), direction: 'LONG',
    stopPrice: 111, targetPrice: 110, pipSize: 0.01, slippagePips: 0
  }));
});

test('rejects timestamps outside the safe integer range', () => {
  assert.equal(validateBacktestCandles([
    candle(1, 10, 11, 9, 10),
    candle(Number.MAX_SAFE_INTEGER + 1, 10, 11, 9, 10)
  ]).valid, false);
});

test('rejects non-positive prices and unsupported runtime trade directions', () => {
  assert.throws(() => resolveBracketExit({
    candle: candle(2, -100, -90, -110, -95), direction: 'LONG',
    stopPrice: -105, targetPrice: -80, pipSize: 0.01, slippagePips: 0
  }));
  assert.throws(() => resolveBracketExit({
    candle: candle(2, 100, 104, 98, 102), direction: 'SIDEWAYS' as any,
    stopPrice: 95, targetPrice: 110, pipSize: 0.01, slippagePips: 0
  }));
});
