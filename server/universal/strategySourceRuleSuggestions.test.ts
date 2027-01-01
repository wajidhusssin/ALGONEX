import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestStructuredStrategyRules } from './strategySourceRuleSuggestions.ts';
import { groupStrategySourceLines } from './strategySourceGrouping.ts';

test('maps only exact supported source patterns into structured, cited conditions',()=>{
  const lines=[
    'Enter long when EMA 9 crosses above EMA 21.',
    'Buy when MACD (12,26,9) crosses above signal line.',
    'Enter long on bullish BOS with swing strength 3.',
    'RSI 14 above 70.',
    'MACD crosses above signal line.',
    'Exit long when RSI 14 crosses below 40.',
    'Exit when close below previous low.'
  ];
  const evidence=lines.map((line,index)=>({rule:line,quote:line,locator:index<5?'00:0'+index+':00':'page '+(index+1)}));
  const result=suggestStructuredStrategyRules({
    entryRules:lines.slice(0,5),
    exitRules:lines.slice(5)
  },evidence);
  assert.deepEqual(result.entryConditions.map(item=>item.kind),['EMA_CROSS_ABOVE','MACD_CROSS_ABOVE','BOS_UP']);
  assert.equal(result.entryConditions[0].side,'LONG');
  assert.equal(result.entryConditions[0].fastPeriod,9);
  assert.equal(result.entryConditions[0].slowPeriod,21);
  assert.equal(result.entryConditions[1].fastPeriod,12);
  assert.equal(result.entryConditions[1].slowPeriod,26);
  assert.equal(result.entryConditions[1].signalPeriod,9);
  assert.equal(result.entryConditions[2].swingStrength,3);
  assert.equal(result.entryConditions[0].sourceEvidenceRef,'source-evidence-1');
  assert.deepEqual(result.exitConditions.map(item=>item.kind),['RSI_CROSS_BELOW','CLOSE_BELOW_PREVIOUS_LOW']);
  assert.equal(result.exitConditions[0].side,'LONG');
  assert.equal(result.exitConditions[0].indicatorPeriod,14);
  assert.equal(result.exitConditions[0].threshold,40);
  assert.equal(result.exitConditions[1].side,'SHORT');
  assert.equal(result.exitConditions[0].sourceEvidenceRef,'source-evidence-6');
  assert.equal(result.ambiguities.length,2);
  assert.ok(result.ambiguities.some(item=>item.reason.includes('RSI direction is ambiguous')));
  assert.ok(result.ambiguities.some(item=>item.reason.includes('periods are not all explicit')));
});

test('recognizes common parenthesized indicator-period notation',()=>{
  const lines=['Buy when EMA(9) crosses above EMA(21).','Sell when RSI(14) crosses below 30.'];
  const result=suggestStructuredStrategyRules({
    entryRules:[lines[0]],
    exitRules:[lines[1]]
  },lines.map((line,index)=>({rule:line,quote:line,locator:'page '+(index+1)})));
  assert.equal(result.entryConditions[0].kind,'EMA_CROSS_ABOVE');
  assert.equal(result.entryConditions[0].fastPeriod,9);
  assert.equal(result.entryConditions[0].slowPeriod,21);
  assert.equal(result.exitConditions[0].kind,'RSI_CROSS_BELOW');
  assert.equal(result.exitConditions[0].indicatorPeriod,14);
  assert.equal(result.exitConditions[0].threshold,30);
  assert.equal(result.ambiguities.length,0);
});

test('keeps conflicting or entry-and-exit source statements for manual review',()=>{
  const lines=['EMA 9 crosses above EMA 21 for a short entry.','Exit when RSI 14 crosses below 40 and enter long on the same rule.'];
  const result=suggestStructuredStrategyRules({
    entryRules:lines,
    exitRules:[lines[1]]
  },lines.map((line,index)=>({rule:line,quote:line,locator:'page '+(index+1)})));
  assert.equal(result.entryConditions.length,0);
  assert.equal(result.exitConditions.length,0);
  assert.equal(result.ambiguities.length,2);
  assert.ok(result.ambiguities.some(item=>item.reason.includes('conflicts')));
  assert.ok(result.ambiguities.some(item=>item.reason.includes('both entry and exit')));
});

test('extracts explicit risk settings with source references and validates supported bounds',()=>{
  const lines=[
    'Risk 1% per trade.',
    'Stop loss: 25 pips.',
    'Take profit at 2R.',
    'Daily loss limit 3%.',
    'Maximum drawdown 10%.',
    'Max open positions: 1.'
  ];
  const evidence=lines.map((line,index)=>({rule:line,quote:line,locator:'page '+(index+1)}));
  const result=suggestStructuredStrategyRules({entryRules:[],exitRules:[]},evidence);
  assert.deepEqual(result.riskSettings.map(item=>item.field),[
    'riskPercent','manualStopLossPips','autoRiskRewardRatio','dailyLossLimitPercent','maxDrawdownPercent','maxOpenPositions'
  ]);
  assert.deepEqual(result.riskSettings.map(item=>item.value),[1,25,2,3,10,1]);
  assert.equal(result.riskSettings[0].target,'strategy');
  assert.equal(result.riskSettings[1].target,'bot');
  assert.equal(result.riskSettings[0].sourceEvidenceRef,'source-evidence-1');
  assert.equal(result.ambiguities.length,0);
});

test('does not choose between conflicting take-profit modes or infer unsupported ATR stop settings',()=>{
  const lines=['Take profit 40 pips.','Take profit at 2R.','Stop loss 2 ATR.','Risk 5% per trade.','Position sizing uses fixed lots.'];
  const evidence=lines.map((line,index)=>({rule:line,quote:line,locator:'page '+(index+1)}));
  const result=suggestStructuredStrategyRules({entryRules:[],exitRules:[]},evidence);
  assert.equal(result.riskSettings.some(item=>item.field==='manualTakeProfitPips'),false);
  assert.equal(result.riskSettings.some(item=>item.field==='autoRiskRewardRatio'),false);
  assert.equal(result.riskSettings.some(item=>item.field==='manualStopLossPips'),false);
  assert.equal(result.riskSettings.some(item=>item.field==='riskPercent'),false);
  assert.ok(result.ambiguities.some(item=>item.reason.includes('fixed-pip and R-multiple')));
  assert.ok(result.ambiguities.some(item=>item.reason.includes('fixed pip distance')));
  assert.ok(result.ambiguities.some(item=>item.reason.includes('outside supported bounds')));
  assert.ok(result.ambiguities.some(item=>item.reason.includes('Position-sizing method')));
});


test('connects source grouping to evidence-linked risk-setting suggestions',()=>{
  const lines=[
    'Risk 1% per trade.',
    'Stop loss 25 pips.',
    'Take profit at 2R.',
    'Daily loss limit 3%.',
    'Max drawdown 10%.',
    'Max open positions 1.'
  ].map((text,index)=>({text,locator:'page '+(index+1)}));
  const grouped=groupStrategySourceLines(lines);
  const result=suggestStructuredStrategyRules(grouped.buckets,grouped.evidence);
  assert.equal(grouped.buckets.exitRules.length,0);
  assert.deepEqual(result.riskSettings.map(item=>item.field),[
    'riskPercent','manualStopLossPips','autoRiskRewardRatio','dailyLossLimitPercent','maxDrawdownPercent','maxOpenPositions'
  ]);
  assert.equal(result.riskSettings.length,6);
  assert.equal(result.ambiguities.length,0);
});

