import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBrokerSyncHealth, type BrokerSyncHealthSample } from './brokerSyncHealthTrends.ts';
const now=Date.UTC(2027,0,2,12);
const sample=(minute:number,extra:Partial<Pick<BrokerSyncHealthSample,'latencyMs'|'recordCount'>>={})=>({provider:'MT5' as const,canonicalAccountRef:'acct_1',stream:'POSITIONS' as const,
 observedAtUtc:new Date(now-minute*60000).toISOString(),latencyMs:100,recordCount:10,...extra});
test('summarizes healthy stream freshness and latency trends',()=>{
 const r=analyzeBrokerSyncHealth([sample(2),sample(1),sample(0)],{nowMs:now});
 assert.equal(r.status,'HEALTHY');assert.equal(r.streams[0].sampleCount,3);assert.equal(r.streams[0].averageIntervalMs,60000);
 assert.equal(r.streams[0].p95LatencyMs,100);assert.equal(r.executionEnabled,false);assert.equal(r.persistenceEnabled,false);
});
test('detects stale streams, long gaps and latency spikes',()=>{
 const r=analyzeBrokerSyncHealth([sample(20),sample(0,{latencyMs:7000})],{nowMs:now,expectedIntervalMs:60000,staleAfterMs:300000});
 const codes=r.anomalies.map(x=>x.code);assert.ok(codes.includes('STALE_STREAM'));assert.ok(codes.includes('SYNC_GAP'));assert.ok(codes.includes('LATENCY_SPIKE'));
});
test('detects large synchronized record count changes',()=>{
 const r=analyzeBrokerSyncHealth([sample(2,{recordCount:100}),sample(1,{recordCount:40}),sample(0,{recordCount:90})],{nowMs:now});
 assert.ok(r.anomalies.some(x=>x.code==='RECORD_COUNT_DROP'));assert.ok(r.anomalies.some(x=>x.code==='RECORD_COUNT_SURGE'));
});
test('flags duplicate timestamps and invalid or future samples',()=>{
 const duplicate=sample(1);
 const future=sample(-1);
 const bad={...sample(0),observedAtUtc:'not-a-date'};
 const r=analyzeBrokerSyncHealth([sample(1),duplicate,future,bad],{nowMs:now});
 const codes=r.anomalies.map(x=>x.code);assert.ok(codes.includes('DUPLICATE_SAMPLE'));assert.ok(codes.includes('FUTURE_SAMPLE'));assert.ok(codes.includes('INVALID_SAMPLE'));
});
test('keeps provider and account streams isolated',()=>{
 const ctrader={...sample(0),provider:'CTRADER' as const,canonicalAccountRef:'acct_2'};
 const r=analyzeBrokerSyncHealth([sample(0),ctrader],{nowMs:now});
 assert.equal(r.streams.length,2);assert.notEqual(r.streams[0].canonicalAccountRef,r.streams[1].canonicalAccountRef);
});
test('fails closed on malformed thresholds and oversized input',()=>{
 assert.equal(analyzeBrokerSyncHealth([], {nowMs:now,expectedIntervalMs:0}).status,'INVALID_INPUT');
 assert.equal(analyzeBrokerSyncHealth([sample(0),sample(1)],{nowMs:now,maxSamples:1}).status,'INVALID_INPUT');
});
