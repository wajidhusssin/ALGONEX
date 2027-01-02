import test from 'node:test';
import assert from 'node:assert/strict';
import type { StrategyCondition } from '../../src/types/trading.ts';
import { buildSourceSignalIndicator } from './strategySourcePineScript.ts';

const condition=(overrides:Partial<StrategyCondition>):StrategyCondition=>({
  id:'source-rule',kind:'CLOSE_ABOVE_PREVIOUS_HIGH',side:'LONG',provenance:'SOURCE',
  sourceEvidenceRef:'source-evidence-1',...overrides
});

test('generates a non-executing indicator for EMA, RSI and MACD suggestions',()=>{
  const result=buildSourceSignalIndicator([
    condition({id:'ema',kind:'EMA_CROSS_ABOVE',fastPeriod:9,slowPeriod:21}),
    condition({id:'rsi',kind:'RSI_ABOVE',indicatorPeriod:14,threshold:70})
  ],[
    condition({id:'macd',kind:'MACD_CROSS_BELOW',side:'SHORT',fastPeriod:12,slowPeriod:26,signalPeriod:9})
  ]);
  assert.equal(result.mode,'SIGNAL_INDICATOR');
  assert.equal(result.unsupportedConditions.length,0);
  assert.ok(result.script.includes('indicator("ALGONEX source-derived signal markers"'));
  assert.ok(result.script.includes('ta.ema(close, 9)'));
  assert.ok(result.script.includes('ta.rsi(close, 14)'));
  assert.ok(result.script.includes('ta.macd(close, 12, 26, 9)'));
  assert.ok(result.script.includes('plotshape('));
  assert.ok(result.script.includes('barstate.isconfirmed'));
  assert.ok(result.script.includes('alertcondition('));
  assert.ok(result.script.includes('source-evidence-1'));
  assert.equal(/strategy\.(entry|exit|order)\s*\(/.test(result.script),false);
  assert.equal(result.script.includes('strategy('),false);
});

test('uses confirmed pivots for BOS and CHoCH without future-bar references',()=>{
  const result=buildSourceSignalIndicator([
    condition({id:'bos',kind:'BOS_UP',swingStrength:3}),
    condition({id:'choch',kind:'CHOCH_DOWN',side:'SHORT',swingStrength:3})
  ],[]);
  assert.equal(result.mode,'SIGNAL_INDICATOR');
  assert.ok(result.script.includes('ta.pivothigh(high, 3, 3)'));
  assert.ok(result.script.includes('ta.pivotlow(low, 3, 3)'));
  assert.ok(result.script.includes('bosUp_s3'));
  assert.ok(result.script.includes('chochDown_s3'));
  assert.ok(result.script.includes('structureDirection_s3'));
  assert.ok(result.script.includes('if barstate.isconfirmed and not na(pivotHigh_s3)'));
  assert.equal(/\[[ -]\d+\]/.test(result.script),false);
  assert.equal(/strategy\.(entry|exit|order)\s*\(/.test(result.script),false);
});

test('maps price-action and candle-pattern suggestions independently',()=>{
  const result=buildSourceSignalIndicator([
    condition({id:'breakout',kind:'CLOSE_ABOVE_PREVIOUS_HIGH'}),
    condition({id:'engulf',kind:'BULLISH_ENGULFING'}),
    condition({id:'fvg',kind:'BULLISH_FVG'})
  ],[
    condition({id:'breakdown',kind:'CLOSE_BELOW_PREVIOUS_LOW',side:'SHORT'}),
    condition({id:'bear-engulf',kind:'BEARISH_ENGULFING',side:'SHORT'}),
    condition({id:'bear-fvg',kind:'BEARISH_FVG',side:'SHORT'})
  ]);
  assert.equal(result.unsupportedConditions.length,0);
  assert.ok(result.script.includes('close > high[1]'));
  assert.ok(result.script.includes('close < low[1]'));
  assert.ok(result.script.includes('low > high[2]'));
  assert.ok(result.script.includes('high < low[2]'));
  assert.ok(result.script.includes('close > open and close[1] < open[1]'));
  assert.ok(result.script.includes('close < open and close[1] > open[1]'));
});

test('returns a clearly non-executable placeholder when no source conditions were mapped',()=>{
  const result=buildSourceSignalIndicator([],[]);
  assert.equal(result.mode,'PLACEHOLDER');
  assert.ok(result.script.includes('indicator('));
  assert.ok(result.script.includes('No entry, exit or order commands'));
  assert.equal(/strategy\.(entry|exit|order)\s*\(/.test(result.script),false);
});

test('does not silently generate a condition when required indicator parameters are missing',()=>{
  const result=buildSourceSignalIndicator([condition({kind:'EMA_CROSS_ABOVE',fastPeriod:undefined,slowPeriod:undefined})],[]);
  assert.equal(result.mode,'PLACEHOLDER');
  assert.equal(result.unsupportedConditions.length,1);
  assert.ok(result.unsupportedConditions[0].includes('missing required parameters'));
});

test('fails closed on malformed and sparse Pine Script condition arrays', () => {
  const empty = buildSourceSignalIndicator(null as unknown as StrategyCondition[], []);
  assert.equal(empty.mode, 'PLACEHOLDER');
  assert.equal(empty.unsupportedConditions.length, 1);
  assert.equal(buildSourceSignalIndicator([null as unknown as StrategyCondition], []).mode, 'PLACEHOLDER');
  const sparse = new Array(1) as StrategyCondition[];
  assert.equal(buildSourceSignalIndicator(sparse, []).mode, 'PLACEHOLDER');
  assert.equal(buildSourceSignalIndicator([], {} as unknown as StrategyCondition[]).mode, 'PLACEHOLDER');
});

test('rejects unsafe numeric parameters and oversized condition arrays', () => {
  const invalidPeriod = buildSourceSignalIndicator([
    condition({ kind: 'EMA_CROSS_ABOVE', fastPeriod: 1e9, slowPeriod: 21 })
  ], []);
  assert.equal(invalidPeriod.mode, 'PLACEHOLDER');
  const invalidThreshold = buildSourceSignalIndicator([
    condition({ kind: 'RSI_ABOVE', indicatorPeriod: 14, threshold: Number.POSITIVE_INFINITY })
  ], []);
  assert.equal(invalidThreshold.mode, 'PLACEHOLDER');
  assert.equal(buildSourceSignalIndicator(
    Array.from({ length: 101 }, (_, index) => condition({ id: 'c' + index })), []
  ).mode, 'PLACEHOLDER');
});

test('sanitizes source evidence references before placing them in Pine Script comments', () => {
  const result = buildSourceSignalIndicator([
    condition({ sourceEvidenceRef: 'page-2 */\\nstrategy.entry("unsafe", strategy.long)' })
  ], []);
  assert.equal(result.mode, 'SIGNAL_INDICATOR');
  assert.equal(result.script.includes('strategy.entry("unsafe"'), false);
  assert.ok(result.script.includes('// Source: page-2 _/_nstrategy.entry__unsafe_, strategy.long_'));
});
