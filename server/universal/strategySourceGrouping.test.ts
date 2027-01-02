import test from 'node:test';
import assert from 'node:assert/strict';
import { groupStrategySourceLines } from './strategySourceGrouping.ts';

test('groups explicit indicator and market-structure conditions while preserving locators',()=>{
  const lines=[
    {text:'RSI 14 above 70 indicates an overbought condition.',locator:'page 3'},
    {text:'MACD crosses above its signal line for a long entry.',locator:'00:02:15'},
    {text:'Wait for a confirmed BOS after the swing high is broken.',locator:'00:04:10'},
    {text:'A bullish CHoCH confirms a possible trend reversal.',locator:'page 8'},
    {text:'The EMA 9 period is used for smoothing.',locator:'page 9'}
  ];
  const result=groupStrategySourceLines(lines);
  assert.deepEqual(result.buckets.entryRules,lines.slice(0,4).map(line=>line.text));
  assert.deepEqual(result.evidence.map(item=>item.locator),['page 3','00:02:15','00:04:10','page 8']);
  assert.equal(result.buckets.entryRules.includes(lines[4].text),false);
});

test('retains explicit exit, stop, target, position sizing and management statements verbatim',()=>{
  const lines=[
    {text:'Exit when price closes below the 20 EMA.',locator:'00:08:20'},
    {text:'Use a stop loss of 2 ATR.',locator:'page 12'},
    {text:'Take profit at 2R.',locator:'page 13'},
    {text:'Risk 1% per trade and use position sizing only when specified.',locator:'page 14'},
    {text:'Move the stop to break even after 1R.',locator:'00:11:45'}
  ];
  const result=groupStrategySourceLines(lines);
  assert.equal(result.buckets.exitRules[0],lines[0].text);
  assert.equal(result.stopLoss,lines[1].text);
  assert.equal(result.takeProfit,lines[2].text);
  assert.equal(result.positionSizing,lines[3].text);
  assert.ok(result.buckets.riskControls.includes(lines[3].text));
  assert.ok(result.buckets.managementRules.includes(lines[4].text));
});

test('deduplicates repeated quotes per locator without inventing missing trading rules',()=>{
  const lines=[
    {text:'MACD crosses below the signal line.',locator:'page 2'},
    {text:'MACD crosses below the signal line.',locator:'page 2'},
    {text:'RSI period is 14.',locator:'page 3'}
  ];
  const result=groupStrategySourceLines(lines);
  assert.equal(result.buckets.entryRules.length,1);
  assert.equal(result.evidence.length,1);
  assert.equal(result.stopLoss,null);
  assert.equal(result.takeProfit,null);
  assert.equal(result.positionSizing,null);
});

test('recognizes explicit percentage risk controls without inferring position sizing',()=>{
  const lines=[
    {text:'Risk 1% per trade.',locator:'page 4'},
    {text:'Risk 0.5% of account equity.',locator:'page 5'}
  ];
  const result=groupStrategySourceLines(lines);
  assert.deepEqual(result.buckets.riskControls,lines.map(line=>line.text));
  assert.equal(result.positionSizing,null);
  assert.equal(result.stopLoss,null);
  assert.equal(result.takeProfit,null);
});


test('explicit exit wording takes priority over indicator crossover keywords',()=>{
  const lines=[
    {text:'Exit long when RSI 14 crosses below 40.',locator:'page 2'},
    {text:'Enter long when RSI 14 crosses above 60.',locator:'page 3'},
    {text:'Exit when close below previous low.',locator:'page 4'},
    {text:'Close above previous high.',locator:'page 5'},
    {text:'Bullish engulfing.',locator:'page 6'}
  ];
  const result=groupStrategySourceLines(lines);
  assert.deepEqual(result.buckets.entryRules,[lines[1].text,lines[3].text,lines[4].text]);
  assert.deepEqual(result.buckets.exitRules,[lines[0].text,lines[2].text]);
});


test('retains maximum-position and risk-reward statements as source evidence',()=>{
  const lines=[
    {text:'Max open positions: 1.',locator:'page 7'},
    {text:'Risk reward ratio 1:2.',locator:'page 8'}
  ];
  const result=groupStrategySourceLines(lines);
  assert.ok(result.buckets.riskControls.includes(lines[0].text));
  assert.ok(result.buckets.managementRules.includes(lines[1].text));
  assert.equal(result.evidence.length,2);
});


test('fails closed for malformed, sparse, or accessor-backed source line input', () => {
  const empty = {
    buckets: { entryRules: [], exitRules: [], riskControls: [], managementRules: [] },
    evidence: [], stopLoss: null, takeProfit: null, positionSizing: null
  };
  assert.deepEqual(groupStrategySourceLines(null), empty);
  assert.deepEqual(groupStrategySourceLines({}), empty);
  assert.deepEqual(groupStrategySourceLines([null]), empty);
  assert.deepEqual(groupStrategySourceLines([{ text: 'RSI crosses above 50.' }]), empty);
  const sparse = new Array(1);
  assert.deepEqual(groupStrategySourceLines(sparse), empty);
  const accessorRow = Object.defineProperty({}, 'text', { get() { throw new Error('must not invoke getter'); } });
  Object.defineProperty(accessorRow, 'locator', { value: 'page 1' });
  assert.deepEqual(groupStrategySourceLines([accessorRow]), empty);
});

test('rejects excessive source line count, line length, locator length, and aggregate size', () => {
  const empty = {
    buckets: { entryRules: [], exitRules: [], riskControls: [], managementRules: [] },
    evidence: [], stopLoss: null, takeProfit: null, positionSizing: null
  };
  assert.deepEqual(groupStrategySourceLines(Array.from({ length: 5001 }, () => ({ text: 'entry', locator: 'page 1' }))), empty);
  assert.deepEqual(groupStrategySourceLines([{ text: 'x'.repeat(20001), locator: 'page 1' }]), empty);
  assert.deepEqual(groupStrategySourceLines([{ text: 'entry', locator: 'x'.repeat(501) }]), empty);
  assert.deepEqual(groupStrategySourceLines(Array.from({ length: 51 }, () => ({ text: 'x'.repeat(19000), locator: 'page 1' }))), empty);
});
