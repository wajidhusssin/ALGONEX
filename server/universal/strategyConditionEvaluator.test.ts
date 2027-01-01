import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStrategyCondition, type StrategyConditionCandle } from './strategyConditionEvaluator.ts';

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

test('blocks ambiguous BOS and FVG semantics instead of guessing', () => {
  for (const kind of ['BOS_UP', 'BOS_DOWN', 'BULLISH_FVG', 'BEARISH_FVG'] as const) {
    const result = evaluateStrategyCondition(kind, 'ANY', candles, 1);
    assert.equal(result.supported, false);
    assert.match(result.reason, /explicit strategy parameters/);
  }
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
