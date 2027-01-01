import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStrategyCondition, buildStrategyStructureEventIndexes, type StrategyConditionCandle } from './strategyConditionEvaluator.ts';

const candles: StrategyConditionCandle[] = [
  { time: 100, open: 10, high: 11, low: 9, close: 9.5 },
  { time: 200, open: 9.4, high: 12, low: 9.2, close: 11.5 },
  { time: 300, open: 11.4, high: 11.8, low: 8.8, close: 9.0 }
];

test('evaluates close above previous high and below previous low only after candle close', () => {
  assert.deepEqual(evaluateStrategyCondition('CLOSE_ABOVE_PREVIOUS_HIGH', 'LONG', candles, 1), {
    supported: true, matched: true, reason: 'The completed candle pattern matched its documented definition.'
  });
  assert.equal(evaluateStrategyCondition('CLOSE_BELOW_PREVIOUS_LOW', 'SHORT', candles, 2).matched, true);
});

test('evaluates bullish and bearish engulfing with explicit body rules', () => {
  const pair = [
    { time: 100, open: 10, high: 10.5, low: 9, close: 9.5 },
    { time: 200, open: 9.4, high: 10.2, low: 9.2, close: 10.1 }
  ];
  assert.equal(evaluateStrategyCondition('BULLISH_ENGULFING', 'LONG', pair, 1).matched, true);
  const bearish = [
    { time: 100, open: 9.5, high: 10.5, low: 9, close: 10 },
    { time: 200, open: 10.1, high: 10.2, low: 9.4, close: 9.4 }
  ];
  assert.equal(evaluateStrategyCondition('BEARISH_ENGULFING', 'SHORT', bearish, 1).matched, true);
});

test('requires explicit pivot strength and precomputed confirmed BOS events', () => {
  const missingStrength = evaluateStrategyCondition('BOS_UP', 'LONG', candles, 1);
  assert.equal(missingStrength.supported, false);
  assert.match(missingStrength.reason, /pivot strength from 2 to 8/);
  const missingEvents = evaluateStrategyCondition('BOS_UP', 'LONG', candles, 1, { pivotStrength: 2 });
  assert.equal(missingEvents.supported, false);
  assert.match(missingEvents.reason, /not precomputed/);
});

test('builds BOS events only after a pivot is confirmed and price breaks its level', () => {
  const structureCandles = Array.from({ length: 12 }, (_, index) => ({
    time: 100 + index * 100,
    open: 10,
    high: 11,
    low: 9,
    close: 10.5
  }));
  structureCandles[2] = { ...structureCandles[2], high: 15, low: 9.5 };
  structureCandles[5] = { ...structureCandles[5], open: 15.2, high: 16, low: 14.5, close: 15.5 };
  const events = buildStrategyStructureEventIndexes(structureCandles, [2]).get(2)!;
  assert.equal(events.bosUp.has(3), false);
  assert.equal(events.bosUp.has(4), false);
  assert.equal(events.bosUp.has(5), true);
  const result = evaluateStrategyCondition('BOS_UP', 'LONG', structureCandles, 5, {
    pivotStrength: 2,
    structureEvents: events
  });
  assert.equal(result.supported, true);
  assert.equal(result.matched, true);
});

test('evaluates bullish and bearish fair value gaps using three completed candles', () => {
  const bullish = [
    { time: 100, open: 9.5, high: 10, low: 9, close: 9.8 },
    { time: 200, open: 10, high: 11, low: 9.8, close: 10.8 },
    { time: 300, open: 10.6, high: 11.2, low: 10.5, close: 10.9 }
  ];
  const bearish = [
    { time: 100, open: 10.5, high: 11, low: 10, close: 10.2 },
    { time: 200, open: 10.2, high: 10.5, low: 9, close: 9.2 },
    { time: 300, open: 9.4, high: 9.5, low: 8.8, close: 9.0 }
  ];
  assert.equal(evaluateStrategyCondition('BULLISH_FVG', 'LONG', bullish, 2).matched, true);
  assert.equal(evaluateStrategyCondition('BEARISH_FVG', 'SHORT', bearish, 2).matched, true);
  assert.equal(evaluateStrategyCondition('BULLISH_FVG', 'SHORT', bullish, 2).supported, false);
});

test('FVG conditions require three valid chronological candles and only detect gap formation', () => {
  const bullish = [
    { time: 100, open: 9.5, high: 10, low: 9, close: 9.8 },
    { time: 200, open: 10, high: 11, low: 9.8, close: 10.8 },
    { time: 300, open: 10.6, high: 11.2, low: 10.5, close: 10.9 }
  ];
  const warmup = evaluateStrategyCondition('BULLISH_FVG', 'LONG', bullish, 1);
  assert.equal(warmup.supported, true);
  assert.equal(warmup.matched, false);
  assert.match(warmup.reason, /Waiting for three completed candles/);
  const noGap = [...bullish];
  noGap[2] = { ...noGap[2], low: 9.9 };
  assert.equal(evaluateStrategyCondition('BULLISH_FVG', 'LONG', noGap, 2).matched, false);
  const invalid = [...bullish];
  invalid[0] = { ...invalid[0], high: 8 };
  assert.equal(evaluateStrategyCondition('BULLISH_FVG', 'LONG', invalid, 2).supported, false);
  const reversed = [...bullish];
  reversed[1] = { ...reversed[1], time: 90 };
  assert.equal(evaluateStrategyCondition('BULLISH_FVG', 'LONG', reversed, 2).supported, false);
});

test('rejects direction conflicts, malformed candles, non-chronological data and invalid indexes', () => {
  assert.equal(evaluateStrategyCondition('CLOSE_ABOVE_PREVIOUS_HIGH', 'SHORT', candles, 1).supported, false);
  const malformed = [...candles];
  malformed[1] = { ...malformed[1], high: 8 };
  assert.equal(evaluateStrategyCondition('BULLISH_ENGULFING', 'LONG', malformed, 1).supported, false);
  const reversed = [...candles];
  reversed[1] = { ...reversed[1], time: 90 };
  assert.equal(evaluateStrategyCondition('CLOSE_ABOVE_PREVIOUS_HIGH', 'LONG', reversed, 1).supported, false);
  assert.equal(evaluateStrategyCondition('CLOSE_ABOVE_PREVIOUS_HIGH', 'LONG', candles, 0).supported, false);
});
