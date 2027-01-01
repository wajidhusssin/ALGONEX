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
