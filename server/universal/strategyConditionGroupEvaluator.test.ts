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

test('evaluates BOS conditions only when an explicit confirmed swing strength is supplied',()=>{
  const highs=[11,12,13,14,15,13,12.5,13,14,14.5,14.2,16];
  const sequence=highs.map((high,index)=>({time:100+index*100,open:high-0.5,high,low:high-1,close:index===11?15.8:high-0.2}));
  const missing=evaluateConditionGroup({conditions:[{kind:'BOS_UP',side:'LONG'}],matchMode:'ALL',candles:sequence,index:11});
  assert.equal(missing.supported,false);
  const valid=evaluateConditionGroup({conditions:[{kind:'BOS_UP',side:'LONG',swingStrength:2}],matchMode:'ALL',candles:sequence,index:11});
  assert.equal(valid.supported,true);
  assert.equal(valid.matched,true);
});

test('evaluates CHoCH as a distinct confirmed structure condition',()=>{
  const chochCandles = [
  {time:100,open:9.5,high:10,low:9,close:9.5},
  {time:200,open:9.3,high:9.8,low:8.8,close:9.0},
  {time:300,open:9.3,high:9.5,low:8.7,close:9.1},
  {time:400,open:9.1,high:9.4,low:8.5,close:8.9},
  {time:500,open:8.3,high:9.0,low:8.0,close:8.2},
  {time:600,open:8.7,high:9.3,low:8.5,close:8.9},
  {time:700,open:8.9,high:9.2,low:8.8,close:9.0},
  {time:800,open:8.1,high:8.2,low:7.5,close:7.8},
  {time:900,open:7.9,high:8.8,low:7.7,close:8.5},
  {time:1000,open:8.5,high:9.5,low:8.4,close:9.2},
  {time:1100,open:9.2,high:10.0,low:9.0,close:9.8},
  {time:1200,open:9.5,high:9.5,low:8.9,close:9.0},
  {time:1300,open:9.0,high:9.2,low:8.7,close:8.9},
  {time:1400,open:9.0,high:9.8,low:8.9,close:9.6},
  {time:1500,open:9.7,high:10.3,low:9.6,close:10.2}
];
  const result=evaluateConditionGroup({conditions:[{kind:'CHOCH_UP',side:'LONG',swingStrength:2}],matchMode:'ALL',candles:chochCandles,index:14});
  assert.equal(result.supported,true);
  assert.equal(result.matched,true);
});

test('evaluates EMA and RSI conditions inside deterministic condition groups',()=>{
  const closes=[5,4,3,4,6];
  const candles=closes.map((close,index)=>({time:100+index*60,open:close,high:close+0.5,low:close-0.5,close}));
  const result=evaluateConditionGroup({
    conditions:[{kind:'EMA_CROSS_ABOVE',side:'LONG',fastPeriod:2,slowPeriod:3}],
    matchMode:'ALL',candles,index:4
  });
  assert.equal(result.supported,true);
  assert.equal(result.matched,true);
});

test('evaluates MACD crossovers inside deterministic condition groups',()=>{
  const closes=[5,4,3,4,2,8,10];
  const candles=closes.map((close,index)=>({time:300+index*60,open:close,high:close+0.5,low:close-0.5,close}));
  const result=evaluateConditionGroup({
    conditions:[{kind:'MACD_CROSS_ABOVE',side:'LONG',fastPeriod:2,slowPeriod:3,signalPeriod:2}],
    matchMode:'ALL',candles,index:5
  });
  assert.equal(result.supported,true);
  assert.equal(result.matched,true);
});

test('rejects empty and oversized groups', () => {
  assert.equal(evaluateConditionGroup({ conditions: [], matchMode: 'ALL', candles, index: 1 }).supported, false);
  const many = Array.from({ length: 51 }, () => ({ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH' as const, side: 'LONG' as const }));
  assert.equal(evaluateConditionGroup({ conditions: many, matchMode: 'ANY', candles, index: 1 }).supported, false);
});


test('malformed and invalid conditions fail closed without throwing', () => {
  const malformed = evaluateConditionGroup({
    conditions: [null as any], matchMode: 'ANY', candles, index: 1
  });
  assert.equal(malformed.supported, false);
  assert.equal(malformed.matched, false);
  assert.equal(malformed.evaluated, 0);

  const invalidKind = evaluateConditionGroup({
    conditions: [{ kind: 'MAGIC_SIGNAL' as any, side: 'LONG' as const }], matchMode: 'ANY', candles, index: 1
  });
  assert.equal(invalidKind.supported, false);
  assert.equal(invalidKind.matched, false);
});

test('direct condition evaluator rejects invalid kind and side values', async () => {
  const { evaluateStrategyCondition } = await import('./strategyConditionEvaluator.ts');
  assert.equal(evaluateStrategyCondition('MAGIC_SIGNAL' as any, 'LONG', candles, 1).supported, false);
  assert.equal(evaluateStrategyCondition('CLOSE_ABOVE_PREVIOUS_HIGH', 'BOTH' as any, candles, 1).supported, false);
});


test('supports completed three-candle fair value gap conditions inside explicit groups', () => {
  const fvgCandles = [
    { time: 100, open: 9.5, high: 10, low: 9, close: 9.8 },
    { time: 200, open: 10, high: 11, low: 9.8, close: 10.8 },
    { time: 300, open: 10.6, high: 11.2, low: 10.5, close: 10.9 }
  ];
  const result = evaluateConditionGroup({
    conditions: [{ kind: 'BULLISH_FVG', side: 'LONG' }],
    matchMode: 'ALL',
    candles: fvgCandles,
    index: 2
  });
  assert.equal(result.supported, true);
  assert.equal(result.matched, true);
});


test('rejects sparse condition arrays instead of treating missing rules as matches', () => {
  const sparse = new Array(1) as any[];
  const result = evaluateConditionGroup({ conditions: sparse, matchMode: 'ALL', candles, index: 1 });
  assert.equal(result.supported, false);
  assert.equal(result.matched, false);
  assert.equal(result.evaluated, 0);
  assert.match(result.reason, /dense array/);
});
