import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileBrokerDataSnapshots } from './brokerDataSyncReconciliation.ts';
const now=Date.UTC(2027,0,2,12);
const at=new Date(now-1000).toISOString();
const left={provider:'MT5' as const,canonicalAccountRef:'owner-account-1',capturedAtUtc:at,records:[
 {kind:'POSITION' as const,identity:'position-1',values:{symbol:'EURUSD',side:'BUY',volume:0.2,stopLoss:null},updatedAtUtc:at},
 {kind:'ORDER' as const,identity:'order-1',values:{symbol:'GBPUSD',volume:0.1,state:'PENDING'},updatedAtUtc:at},
 {kind:'SYMBOL' as const,identity:'EURUSD',values:{digits:5,bid:1.1,ask:1.1001},updatedAtUtc:at}
]};
const right={provider:'CTRADER' as const,canonicalAccountRef:'owner-account-1',capturedAtUtc:at,records:left.records.map(row=>({...row,values:{...row.values}}))};
test('reports consistent snapshots without enabling trading or applying reconciliation',()=>{
 const r=reconcileBrokerDataSnapshots({left,right,nowMs:now});
 assert.equal(r.status,'CONSISTENT');assert.equal(r.matchedRecords,3);
 assert.equal(r.reconciliationApplied,false);assert.equal(r.tradingReady,false);assert.equal(r.executionEnabled,false);
});
test('detects missing and extra broker records',()=>{
 const r=reconcileBrokerDataSnapshots({left,right:{...right,records:right.records.slice(0,2).concat([{kind:'POSITION',identity:'position-extra',values:{symbol:'USDJPY'},updatedAtUtc:at}])},nowMs:now});
 assert.equal(r.status,'DIVERGENT');assert.equal(r.missingOnMirror,1);assert.equal(r.extraOnMirror,1);
});
test('detects normalized field mismatches with field-level diagnostics',()=>{
 const r=reconcileBrokerDataSnapshots({left,right:{...right,records:right.records.map(row=>row.identity==='position-1'?{...row,values:{...row.values,volume:0.3}}:row)},nowMs:now});
 assert.equal(r.mismatchedFields,1);assert.ok(r.issues.some(x=>x.code==='FIELD_MISMATCH'&&x.field==='volume'));
});
test('detects duplicate identities and invalid or stale timestamps',()=>{
 const duplicate={...left.records[0]};
 const r=reconcileBrokerDataSnapshots({left:{...left,records:[...left.records,duplicate]},right,nowMs:now});
 assert.ok(r.issues.some(x=>x.code==='DUPLICATE_IDENTITY'));
 const stale=new Date(now-600000).toISOString();
 const s=reconcileBrokerDataSnapshots({left:{...left,records:left.records.map(row=>({...row,updatedAtUtc:stale}))},right,nowMs:now});
 assert.ok(s.issues.some(x=>x.code==='ROW_STALE'));
});
test('fails closed for account scope mismatch, same provider and excessive rows',()=>{
 assert.equal(reconcileBrokerDataSnapshots({left,right:{...right,canonicalAccountRef:'other'},nowMs:now}).status,'INVALID_INPUT');
 assert.equal(reconcileBrokerDataSnapshots({left,right:{...right,provider:'MT5'},nowMs:now}).status,'INVALID_INPUT');
 assert.equal(reconcileBrokerDataSnapshots({left:{...left,records:Array(11).fill(left.records[0])},right,nowMs:now,maxRows:10}).status,'INVALID');
});
test('warns when snapshots are too far apart in time',()=>{
 const later=new Date(now+300000).toISOString();
 const r=reconcileBrokerDataSnapshots({left,right:{...right,capturedAtUtc:later},nowMs:now,maxSnapshotSkewMs:60000});
 assert.ok(r.issues.some(x=>x.code==='SNAPSHOT_TIME_SKEW'));
});
