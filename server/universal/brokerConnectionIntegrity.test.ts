import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectBrokerConnectionIntegrity } from './brokerConnectionIntegrity.ts';

const now=Date.UTC(2027,0,2,12);
const time=new Date(now-1000).toISOString();
const base={
 terminal:{terminalId:'term_1',accountId:'acct_1',status:'CONNECTED',terminalConnected:true,pingMs:45,lastHeartbeatUtc:time,lastSyncUtc:time,tradeAllowed:true},
 account:{accountId:'acct_1',terminalId:'term_1',currency:'USD',balance:10000,equity:10100,margin:1000,freeMargin:9100,marginLevel:1010,profit:100,updatedAtUtc:time},
 symbols:[{accountId:'acct_1',terminalId:'term_1',symbol:'EURUSD',digits:5,point:0.00001,tickSize:0.00001,tickValue:1,contractSize:100000,volumeMin:0.01,volumeMax:100,volumeStep:0.01,bid:1.1,ask:1.1001,tickTimeUtc:time,updatedAtUtc:time}],
 positions:[{accountId:'acct_1',terminalId:'term_1',ticket:'1001',symbol:'EURUSD',side:'BUY',volume:0.1,openPrice:1.09,currentPrice:1.1,updatedAtUtc:time}],
 orders:[{accountId:'acct_1',terminalId:'term_1',ticket:'2001',symbol:'EURUSD',volume:0.1,state:'PLACED',updatedAtUtc:time}]
};
test('validates a consistent broker snapshot but never marks it trading ready',()=>{
 const r=inspectBrokerConnectionIntegrity(base,now);
 assert.equal(r.status,'WARNING' === r.status ? 'DEGRADED':'DEGRADED'); // broker trade permission is informational warning
 assert.equal(r.tradingReady,false); assert.equal(r.executionEnabled,false);
 assert.equal(r.warningCount,1); assert.equal(r.errorCount,0);
});
test('detects account and terminal identity mismatches',()=>{
 const r=inspectBrokerConnectionIntegrity({...base,account:{...base.account,terminalId:'other'}},now);
 assert.ok(r.issues.some(x=>x.code==='TERMINAL_ID_MISMATCH'));
});
test('detects stale heartbeat and account synchronization',()=>{
 const old=new Date(now-600000).toISOString();
 const r=inspectBrokerConnectionIntegrity({...base,terminal:{...base.terminal,lastHeartbeatUtc:old,lastSyncUtc:old}},now);
 assert.ok(r.issues.some(x=>x.code==='HEARTBEAT_STALE'));
 assert.ok(r.issues.some(x=>x.code==='SYNC_STALE'));
 assert.equal(r.status,'DEGRADED');
});
test('detects duplicate tickets and malformed position values',()=>{
 const r=inspectBrokerConnectionIntegrity({...base,positions:[...base.positions,{...base.positions[0],volume:-1}]},now);
 assert.ok(r.issues.some(x=>x.code==='DUPLICATE_ROW_ID'));
 assert.ok(r.issues.some(x=>x.code==='POSITION_VALUE_INVALID'));
 assert.equal(r.status,'INVALID');
});
test('detects invalid symbol quotes and cross-account rows',()=>{
 const r=inspectBrokerConnectionIntegrity({...base,symbols:[{...base.symbols[0],ask:1.09,accountId:'other'}]},now);
 assert.ok(r.issues.some(x=>x.code==='ROW_IDENTITY_MISMATCH'));
 assert.ok(r.issues.some(x=>x.code==='SYMBOL_SPEC_INVALID'));
});
test('fails closed on missing timestamps and non-finite account values',()=>{
 const r=inspectBrokerConnectionIntegrity({...base,account:{...base.account,equity:Number.NaN,updatedAtUtc:'bad'},terminal:{...base.terminal,lastHeartbeatUtc:null}},now);
 assert.ok(r.issues.some(x=>x.code==='ACCOUNT_VALUE_INVALID'));
 assert.ok(r.issues.some(x=>x.code==='ACCOUNT_TIMESTAMP_INVALID'));
 assert.ok(r.issues.some(x=>x.code==='HEARTBEAT_TIMESTAMP_INVALID'));
 assert.equal(r.status,'INVALID');
});
test('detects margin totals inconsistent with equity and rejects future timestamps',()=>{
 const future=new Date(now+120000).toISOString();
 const r=inspectBrokerConnectionIntegrity({...base,account:{...base.account,margin:9000,freeMargin:9000},terminal:{...base.terminal,lastHeartbeatUtc:future}},now);
 assert.ok(r.issues.some(x=>x.code==='MARGIN_TOTAL_EXCEEDS_EQUITY'));
 assert.ok(r.issues.some(x=>x.code==='HEARTBEAT_FROM_FUTURE'));
});
