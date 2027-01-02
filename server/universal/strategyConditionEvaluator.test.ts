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

test('blocks BOS when explicit swing confirmation strength is missing', () => {
  for (const kind of ['BOS_UP', 'BOS_DOWN'] as const) {
    const result = evaluateStrategyCondition(kind, 'ANY', candles, 1);
    assert.equal(result.supported, false);
    assert.match(result.reason, /explicit swing confirmation strength/);
  }
});

test('evaluates bullish BOS only after the pivot has right-side confirmation candles', () => {
  const highs = [11,12,13,14,15,13,12.5,13,14,14.5,14.2,16];
  const sequence = highs.map((high,index)=>({
    time:100+index*100,
    open:high-0.5,
    high,
    low:high-1,
    close:index===11?15.8:high-0.2
  }));
  const result=evaluateStrategyCondition('BOS_UP','LONG',sequence,11,{swingStrength:2});
  assert.equal(result.supported,true);
  assert.equal(result.matched,true);
  assert.match(result.reason,/confirmed swing was broken/);
  assert.equal(evaluateStrategyCondition('BOS_UP','SHORT',sequence,11,{swingStrength:2}).supported,false);
  assert.equal(evaluateStrategyCondition('BOS_UP','LONG',sequence,11,{swingStrength:1}).supported,false);
});

test('distinguishes a bullish CHoCH from a BOS after a prior bearish structure break',()=>{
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
  const choch=evaluateStrategyCondition('CHOCH_UP','LONG',chochCandles,14,{swingStrength:2});
  assert.equal(choch.supported,true);
  assert.equal(choch.matched,true);
  const bos=evaluateStrategyCondition('BOS_UP','LONG',chochCandles,14,{swingStrength:2});
  assert.equal(bos.supported,true);
  assert.equal(bos.matched,false);
});

test('evaluates EMA crossovers using explicit periods and Wilder RSI threshold crossings',()=>{
  const emaCloses=[5,4,3,4,6];
  const emaCandles=emaCloses.map((close,index)=>({time:100+index*60,open:close,high:close+0.5,low:close-0.5,close}));
  const ema=evaluateStrategyCondition('EMA_CROSS_ABOVE','LONG',emaCandles,4,{fastPeriod:2,slowPeriod:3});
  assert.equal(ema.supported,true);
  assert.equal(ema.matched,true);
  assert.equal(evaluateStrategyCondition('EMA_CROSS_ABOVE','SHORT',emaCandles,4,{fastPeriod:2,slowPeriod:3}).supported,false);
  assert.equal(evaluateStrategyCondition('EMA_CROSS_ABOVE','LONG',emaCandles,4,{fastPeriod:3,slowPeriod:2}).supported,false);

  const rsiCloses=[1,2,1,3];
  const rsiCandles=rsiCloses.map((close,index)=>({time:200+index*60,open:close,high:close+0.5,low:close-0.5,close}));
  const rsi=evaluateStrategyCondition('RSI_CROSS_ABOVE','LONG',rsiCandles,3,{indicatorPeriod:2,threshold:70});
  assert.equal(rsi.supported,true);
  assert.equal(rsi.matched,true);
  assert.equal(evaluateStrategyCondition('RSI_CROSS_ABOVE','ANY',rsiCandles,3,{indicatorPeriod:2,threshold:70}).supported,false);
  assert.equal(evaluateStrategyCondition('RSI_ABOVE','LONG',rsiCandles,3,{indicatorPeriod:2,threshold:100}).supported,false);
});

test('evaluates MACD line crossovers with explicit fast, slow and signal periods',()=>{
  const closes=[5,4,3,4,2,8,10];
  const candles=closes.map((close,index)=>({time:300+index*60,open:close,high:close+0.5,low:close-0.5,close}));
  const result=evaluateStrategyCondition('MACD_CROSS_ABOVE','LONG',candles,5,{fastPeriod:2,slowPeriod:3,signalPeriod:2});
  assert.equal(result.supported,true);
  assert.equal(result.matched,true);
  const bearish=evaluateStrategyCondition('MACD_CROSS_BELOW','SHORT',candles,4,{fastPeriod:2,slowPeriod:3,signalPeriod:2});
  assert.equal(bearish.supported,true);
  assert.equal(bearish.matched,true);
  assert.equal(evaluateStrategyCondition('MACD_CROSS_ABOVE','SHORT',candles,5,{fastPeriod:2,slowPeriod:3,signalPeriod:2}).supported,false);
  assert.equal(evaluateStrategyCondition('MACD_CROSS_ABOVE','LONG',candles,5,{fastPeriod:3,slowPeriod:2,signalPeriod:2}).supported,false);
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


test('recomputes EMA signals when an existing candle in a mutable history is revised', () => {
  const closes = [5, 4, 3, 6, 6];
  const mutableCandles = closes.map((close, index) => ({
    time: 500 + index * 60,
    open: close,
    high: close + 0.5,
    low: close - 0.5,
    close
  }));
  const beforeRevision = evaluateStrategyCondition(
    'EMA_CROSS_BELOW', 'SHORT', mutableCandles, 4, { fastPeriod: 2, slowPeriod: 3 }
  );
  assert.equal(beforeRevision.supported, true);
  assert.equal(beforeRevision.matched, false);

  mutableCandles[4] = { ...mutableCandles[4], open: 2, high: 2.5, low: 1.5, close: 2 };
  const afterRevision = evaluateStrategyCondition(
    'EMA_CROSS_BELOW', 'SHORT', mutableCandles, 4, { fastPeriod: 2, slowPeriod: 3 }
  );
  assert.equal(afterRevision.supported, true);
  assert.equal(afterRevision.matched, true);
});


test('returns an unsupported result for null or malformed candles without throwing', () => {
  const malformed = [
    { time: 100, open: 10, high: 11, low: 9, close: 10 },
    null,
    { time: 300, open: 10, high: 11, low: 9, close: 10 }
  ] as any;
  assert.doesNotThrow(() => {
    const result = evaluateStrategyCondition('CLOSE_ABOVE_PREVIOUS_HIGH', 'LONG', malformed, 1);
    assert.equal(result.supported, false);
  });
  assert.doesNotThrow(() => {
    const result = evaluateStrategyCondition('EMA_CROSS_ABOVE', 'LONG', malformed, 2, { fastPeriod: 2, slowPeriod: 3 });
    assert.equal(result.supported, false);
  });
});
