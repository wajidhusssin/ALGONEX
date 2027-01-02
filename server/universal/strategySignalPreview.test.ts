import test from 'node:test';
import assert from 'node:assert/strict';
import { createApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';
import { previewApprovedStrategySignal } from './strategySignalPreview.ts';

const ownerUserId = 'owner-1';
const nowMs = Date.parse('2027-01-01T12:30:00.000Z');
const strategy = {
  id:'signal-test', name:'Close breakout', instrument:'EURUSD', timeframe:'M5',
  executionSpec:{
    entryConditions:[{id:'entry',kind:'CLOSE_ABOVE_PREVIOUS_HIGH',side:'LONG',provenance:'MANUAL'}],
    exitConditions:[{id:'exit',kind:'CLOSE_BELOW_PREVIOUS_LOW',side:'SHORT',provenance:'MANUAL'}],
    entryMatchMode:'ALL',exitMatchMode:'ALL'
  }
};
const approved = createApprovedStrategySnapshot({
  strategy, ownerUserId, approvedByOwner:true, approvedAtUtc:'2027-01-01T10:00:00.000Z',
  readinessStatus:'RULES_REVIEW_REQUIRED'
});
assert.equal(approved.ready,true);
if (!approved.ready) throw new Error('Test fixture snapshot failed.');
const candles = [
  {time:Date.parse('2027-01-01T12:10:00Z')/1000,open:1.1,high:1.101,low:1.099,close:1.100},
  {time:Date.parse('2027-01-01T12:15:00Z')/1000,open:1.100,high:1.101,low:1.0995,close:1.1005},
  {time:Date.parse('2027-01-01T12:20:00Z')/1000,open:1.1005,high:1.102,low:1.1004,close:1.1015}
];
const run = (overrides: Record<string,unknown> = {}) => previewApprovedStrategySignal({
  ownerUserId,strategyId:strategy.id,snapshotId:approved.snapshot.snapshotId,snapshot:approved.snapshot,
  currentStrategy:strategy,candles,timeframe:'M5',nowMs,...overrides
});

test('returns a read-only long entry signal from the latest completed candle',()=>{
  const result=run();
  assert.equal(result.ready,true);
  assert.equal(result.signal,'ENTRY_LONG');
  assert.equal(result.direction,'LONG');
  assert.equal(result.candleTime,candles[2].time);
  assert.equal(result.executionEnabled,false);
  assert.equal(result.backtestingEnabled,false);
});

test('excludes a still-forming final candle',()=>{
  const result=run({nowMs:Date.parse('2027-01-01T12:22:00Z')});
  assert.equal(result.ready,true);
  assert.equal(result.signal,'NO_SIGNAL');
  assert.notEqual(result.candleTime,candles[2].time);
});

test('blocks snapshots belonging to another owner or strategy version',()=>{
  assert.equal(run({ownerUserId:'other-owner'}).ready,false);
  assert.equal(run({currentStrategy:{...strategy,name:'Changed'}}).ready,false);
});

test('blocks a signal when the latest completed broker candles are not consecutive',()=>{
  const gap=[...candles.slice(0,2),{...candles[2],time:candles[2].time+600}];
  assert.equal(run({candles:gap,nowMs:nowMs+600000}).ready,false);
  assert.equal(run({candles:gap,nowMs:nowMs+600000}).signal,'BLOCKED');
});

test('returns a broker-candle BOS entry only after the selected swing has been confirmed',()=>{
  const bosStrategy={...strategy,executionSpec:{
    entryConditions:[{id:'bos-entry',kind:'BOS_UP',side:'LONG',provenance:'MANUAL',swingStrength:2}],
    exitConditions:[{id:'exit',kind:'CLOSE_BELOW_PREVIOUS_LOW',side:'SHORT',provenance:'MANUAL'}],
    entryMatchMode:'ALL',exitMatchMode:'ALL'
  }};
  const snap=createApprovedStrategySnapshot({strategy:bosStrategy,ownerUserId,approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(snap.ready,true);
  if (!snap.ready) return;
  const highs=[11,12,13,14,15,13,12.5,13,14,14.5,14.2,16];
  const bosCandles=highs.map((high,index)=>({time:Date.parse('2027-01-01T12:00:00Z')/1000+index*300,open:high-0.5,high,low:high-1,close:index===11?15.8:high-0.2}));
  const result=previewApprovedStrategySignal({ownerUserId,strategyId:bosStrategy.id,snapshotId:snap.snapshot.snapshotId,snapshot:snap.snapshot,currentStrategy:bosStrategy,candles:bosCandles,timeframe:'M5',nowMs:Date.parse('2027-01-01T13:00:00Z')});
  assert.equal(result.ready,true);
  assert.equal(result.signal,'ENTRY_LONG');
});

test('returns a CHoCH signal only when the confirmed event is a change of character',()=>{
  const chochStrategy={...strategy,executionSpec:{
    entryConditions:[{id:'choch-entry',kind:'CHOCH_UP',side:'LONG',provenance:'MANUAL',swingStrength:2}],
    exitConditions:[{id:'exit',kind:'CLOSE_BELOW_PREVIOUS_LOW',side:'SHORT',provenance:'MANUAL'}],
    entryMatchMode:'ALL',exitMatchMode:'ALL'
  }};
  const snap=createApprovedStrategySnapshot({strategy:chochStrategy,ownerUserId,approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(snap.ready,true);
  if (!snap.ready) return;
  const rows=[
    [9.5,10,9,9.5],[9.3,9.8,8.8,9],[9.3,9.5,8.7,9.1],[9.1,9.4,8.5,8.9],[8.3,9,8,8.2],
    [8.7,9.3,8.5,8.9],[8.9,9.2,8.8,9],[8.1,8.2,7.5,7.8],[7.9,8.8,7.7,8.5],[8.5,9.5,8.4,9.2],
    [9.2,10,9,9.8],[9.5,9.5,8.9,9],[9,9.2,8.7,8.9],[9,9.8,8.9,9.6],[9.7,10.3,9.6,10.2]
  ];
  const start=Date.parse('2027-01-01T12:00:00Z')/1000;
  const brokerCandles=rows.map((row,index)=>({time:start+index*300,open:row[0],high:row[1],low:row[2],close:row[3]}));
  const result=previewApprovedStrategySignal({ownerUserId,strategyId:chochStrategy.id,snapshotId:snap.snapshot.snapshotId,snapshot:snap.snapshot,currentStrategy:chochStrategy,candles:brokerCandles,timeframe:'M5',nowMs:Date.parse('2027-01-01T13:15:00Z')});
  assert.equal(result.ready,true);
  assert.equal(result.signal,'ENTRY_LONG');
});

test('returns a broker-backed EMA crossover signal using the approved indicator parameters',()=>{
  const indicatorStrategy={...strategy,executionSpec:{
    entryConditions:[{id:'ema-entry',kind:'EMA_CROSS_ABOVE',side:'LONG',provenance:'MANUAL',fastPeriod:2,slowPeriod:3}],
    exitConditions:[{id:'rsi-exit',kind:'RSI_BELOW',side:'SHORT',provenance:'MANUAL',indicatorPeriod:2,threshold:30}],
    entryMatchMode:'ALL',exitMatchMode:'ALL'
  }};
  const snap=createApprovedStrategySnapshot({strategy:indicatorStrategy,ownerUserId,approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(snap.ready,true);
  if (!snap.ready) return;
  const closes=[5,4,3,4,6];
  const start=Date.parse('2027-01-01T12:00:00Z')/1000;
  const brokerCandles=closes.map((close,index)=>({time:start+index*300,open:close,high:close+0.5,low:close-0.5,close}));
  const result=previewApprovedStrategySignal({ownerUserId,strategyId:indicatorStrategy.id,snapshotId:snap.snapshot.snapshotId,snapshot:snap.snapshot,currentStrategy:indicatorStrategy,candles:brokerCandles,timeframe:'M5',nowMs:Date.parse('2027-01-01T12:25:00Z')});
  assert.equal(result.ready,true);
  assert.equal(result.signal,'ENTRY_LONG');
});

test('returns a broker-backed MACD crossover signal from fully closed candles only',()=>{
  const macdStrategy={...strategy,executionSpec:{
    entryConditions:[{id:'macd-entry',kind:'MACD_CROSS_ABOVE',side:'LONG',provenance:'MANUAL',fastPeriod:2,slowPeriod:3,signalPeriod:2}],
    exitConditions:[{id:'rsi-exit',kind:'RSI_BELOW',side:'SHORT',provenance:'MANUAL',indicatorPeriod:2,threshold:20}],
    entryMatchMode:'ALL',exitMatchMode:'ALL'
  }};
  const snap=createApprovedStrategySnapshot({strategy:macdStrategy,ownerUserId,approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(snap.ready,true);
  if (!snap.ready) return;
  const closes=[5,4,3,4,2,8,10];
  const start=Date.parse('2027-01-01T12:00:00Z')/1000;
  const brokerCandles=closes.map((close,index)=>({time:start+index*300,open:close,high:close+0.5,low:close-0.5,close}));
  const result=previewApprovedStrategySignal({ownerUserId,strategyId:macdStrategy.id,snapshotId:snap.snapshot.snapshotId,snapshot:snap.snapshot,currentStrategy:macdStrategy,candles:brokerCandles,timeframe:'M5',nowMs:Date.parse('2027-01-01T12:30:00Z')});
  assert.equal(result.ready,true);
  assert.equal(result.signal,'ENTRY_LONG');
  assert.equal(result.candleTime,brokerCandles[5].time);
});

test('blocks malformed and out-of-order candles instead of silently reordering them',()=>{
  assert.equal(run({candles:[...candles,{...candles[2],time:candles[1].time}]}).ready,false);
  assert.equal(run({candles:[...candles,{...candles[2],low:2}]}).ready,false);
});

test('blocks an ambiguous candle where entry and exit both match',()=>{
  const both = {...strategy,executionSpec:{
    ...strategy.executionSpec,
    exitConditions:[{id:'exit',kind:'CLOSE_ABOVE_PREVIOUS_HIGH',side:'LONG',provenance:'MANUAL'}]
  }};
  const snap=createApprovedStrategySnapshot({strategy:both,ownerUserId,approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(snap.ready,true);
  if (!snap.ready) return;
  const result=previewApprovedStrategySignal({ownerUserId,strategyId:both.id,snapshotId:snap.snapshot.snapshotId,snapshot:snap.snapshot,currentStrategy:both,candles,timeframe:'M5',nowMs});
  assert.equal(result.ready,false);
  assert.equal(result.signal,'BLOCKED');
});


test('blocks stale latest completed candles instead of presenting old signals as current',()=>{
  const staleNow=Date.parse('2027-01-01T12:40:00Z');
  const result=run({nowMs:staleNow});
  assert.equal(result.ready,false);
  assert.equal(result.signal,'BLOCKED');
  assert.ok(result.reasons[0].includes('stale'));
});

test('honors explicit ANY and ALL entry semantics on completed broker candles',()=>{
  const makeStrategy=(mode:'ANY'|'ALL')=>({...strategy,executionSpec:{
    entryConditions:[
      {id:'price-entry',kind:'CLOSE_ABOVE_PREVIOUS_HIGH',side:'LONG',provenance:'MANUAL'},
      {id:'rsi-entry',kind:'RSI_BELOW',side:'LONG',provenance:'MANUAL',indicatorPeriod:2,threshold:1}
    ],
    exitConditions:[{id:'exit',kind:'CLOSE_BELOW_PREVIOUS_LOW',side:'SHORT',provenance:'MANUAL'}],
    entryMatchMode:mode,exitMatchMode:'ALL'
  }});
  for(const mode of ['ANY','ALL'] as const){
    const selected=makeStrategy(mode);
    const snap=createApprovedStrategySnapshot({strategy:selected,ownerUserId,approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
    assert.equal(snap.ready,true);
    if(!snap.ready) continue;
    const result=previewApprovedStrategySignal({ownerUserId,strategyId:selected.id,snapshotId:snap.snapshot.snapshotId,snapshot:snap.snapshot,currentStrategy:selected,candles,timeframe:'M5',nowMs});
    assert.equal(result.ready,true);
    assert.equal(result.signal,mode==='ANY'?'ENTRY_LONG':'NO_SIGNAL');
  }
});

test('blocks ANY entry groups when matched conditions imply conflicting directions',()=>{
  const selected={...strategy,executionSpec:{
    entryConditions:[
      {id:'long-entry',kind:'CLOSE_ABOVE_PREVIOUS_HIGH',side:'LONG',provenance:'MANUAL'},
      {id:'short-entry',kind:'RSI_ABOVE',side:'SHORT',provenance:'MANUAL',indicatorPeriod:2,threshold:99}
    ],
    exitConditions:[{id:'exit',kind:'CLOSE_BELOW_PREVIOUS_LOW',side:'SHORT',provenance:'MANUAL'}],
    entryMatchMode:'ANY',exitMatchMode:'ALL'
  }};
  const snap=createApprovedStrategySnapshot({strategy:selected,ownerUserId,approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(snap.ready,true);
  if(!snap.ready) return;
  const result=previewApprovedStrategySignal({ownerUserId,strategyId:selected.id,snapshotId:snap.snapshot.snapshotId,snapshot:snap.snapshot,currentStrategy:selected,candles,timeframe:'M5',nowMs});
  assert.equal(result.ready,false);
  assert.equal(result.signal,'BLOCKED');
  assert.ok(result.reasons.some(reason=>reason.includes('one unambiguous trade direction')),JSON.stringify(result.reasons));
});

test('returns EXIT when only the approved exit group matches',()=>{
  const selected={...strategy,executionSpec:{
    entryConditions:[{id:'entry',kind:'RSI_BELOW',side:'LONG',provenance:'MANUAL',indicatorPeriod:2,threshold:1}],
    exitConditions:[{id:'exit',kind:'CLOSE_ABOVE_PREVIOUS_HIGH',side:'LONG',provenance:'MANUAL'}],
    entryMatchMode:'ALL',exitMatchMode:'ALL'
  }};
  const snap=createApprovedStrategySnapshot({strategy:selected,ownerUserId,approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(snap.ready,true);
  if(!snap.ready) return;
  const result=previewApprovedStrategySignal({ownerUserId,strategyId:selected.id,snapshotId:snap.snapshot.snapshotId,snapshot:snap.snapshot,currentStrategy:selected,candles,timeframe:'M5',nowMs});
  assert.equal(result.ready,true);
  assert.equal(result.signal,'EXIT');
  assert.equal(result.direction,null);
});



test('blocks malformed runtime inputs and malformed approved conditions without throwing', () => {
  const baseline = run();
  assert.equal(baseline.ready, true);
  assert.equal(previewApprovedStrategySignal(null as never).signal, 'BLOCKED');
  assert.equal(run({ nowMs: 1.5 }).signal, 'BLOCKED');
  assert.equal(run({ candles: [{ ...candles[0], time: 1.25 }, ...candles.slice(1)] }).signal, 'BLOCKED');

  const malformed = {
    ...strategy,
    executionSpec: {
      ...strategy.executionSpec,
      entryConditions: [null]
    }
  };
  const snap = createApprovedStrategySnapshot({
    strategy: malformed,
    ownerUserId,
    approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z',
    readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  if (snap.ready) {
    const result = previewApprovedStrategySignal({
      ownerUserId, strategyId: malformed.id, snapshotId: snap.snapshot.snapshotId,
      snapshot: snap.snapshot, currentStrategy: malformed, candles, timeframe: 'M5', nowMs
    });
    assert.equal(result.ready, false);
    assert.equal(result.signal, 'BLOCKED');
  }
});

test('blocks sparse condition arrays instead of treating missing rules as matched', () => {
  const sparseConditions = new Array(1);
  const malformed = {
    ...strategy,
    executionSpec: {
      ...strategy.executionSpec,
      entryConditions: sparseConditions
    }
  };
  const snap = createApprovedStrategySnapshot({
    strategy: malformed,
    ownerUserId,
    approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z',
    readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  if (snap.ready) {
    const result = previewApprovedStrategySignal({
      ownerUserId, strategyId: malformed.id, snapshotId: snap.snapshot.snapshotId,
      snapshot: snap.snapshot, currentStrategy: malformed, candles, timeframe: 'M5', nowMs
    });
    assert.equal(result.ready, false);
    assert.equal(result.signal, 'BLOCKED');
  }
});
