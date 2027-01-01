import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateConditionGroup } from './strategyConditionGroupEvaluator.ts';

const candles = [
  { time: 100, open: 10, high: 11, low: 9, close: 9.5 },
  { time: 200, open: 10.5, high: 12, low: 9.2, close: 11.5 }
];

test('requires explicit ALL or ANY grouping', () => {
  const base = { conditions: [{ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH' as const, side: 'LONG' as const }], candles, index: 1 };
  assert.equal(evaluateConditionGroup({ ...base, matchMode: undefined }).supported, false);
  assert.equal(evaluateConditionGroup({ ...base, matchMode: 'ALL' }).matched, true);
});

test('ALL and ANY produce distinct deterministic group results', () => {
  const conditions = [
    { kind: 'CLOSE_ABOVE_PREVIOUS_HIGH' as const, side: 'LONG' as const },
    { kind: 'BULLISH_ENGULFING' as const, side: 'LONG' as const }
  ];
  assert.equal(evaluateConditionGroup({ conditions, matchMode: 'ALL', candles, index: 1 }).matched, false);
  assert.equal(evaluateConditionGroup({ conditions, matchMode: 'ANY', candles, index: 1 }).matched, true);
});

test('unsupported condition blocks entire group instead of being ignored', () => {
  const result = evaluateConditionGroup({
    conditions: [{ kind: 'BOS_UP', side: 'LONG' }, { kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG' }],
    matchMode: 'ANY', candles, index: 1
  });
  assert.equal(result.supported, false);
  assert.equal(result.matched, false);
});

test('rejects empty and oversized groups', () => {
  assert.equal(evaluateConditionGroup({ conditions: [], matchMode: 'ALL', candles, index: 1 }).supported, false);
  const many = Array.from({ length: 51 }, () => ({ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH' as const, side: 'LONG' as const }));
  assert.equal(evaluateConditionGroup({ conditions: many, matchMode: 'ANY', candles, index: 1 }).supported, false);
});
