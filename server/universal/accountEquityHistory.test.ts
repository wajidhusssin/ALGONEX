import test from 'node:test';
import assert from 'node:assert/strict';
import { assessAccountEquityHistory, assessAccountEquityCapitalCoherence, buildAccountEquityHistoryRecord, buildCTraderAccountEquityHistoryRecord } from './accountEquityHistory.ts';

const now = Date.parse('2027-01-02T00:02:00.000Z');
const rows = [
 { userId:'owner', accountId:'acct', terminalId:'term', currency:'USD', source:'MT5_AUTHENTICATED', capturedAt:'2027-01-02T00:00:00.000Z', equity:10000 },
 { userId:'owner', accountId:'acct', terminalId:'term', currency:'USD', source:'MT5_AUTHENTICATED', capturedAt:'2027-01-02T00:01:00.000Z', equity:9900 },
 { userId:'owner', accountId:'acct', terminalId:'term', currency:'USD', source:'MT5_AUTHENTICATED', capturedAt:'2027-01-02T00:02:00.000Z', equity:9800 }
];
const integrityFor = (snapshots: Array<{capturedAt:string}>) => ({ total:snapshots.length, verified:snapshots.length, legacyUnverified:0, invalid:0, verifiedCapturedAt:snapshots.map((row)=>row.capturedAt) });
const base = { ownerUserId:'owner', accountId:'acct', terminalId:'term', accountCurrency:'USD', accountUpdatedAtUtc:'2027-01-02T00:02:00.000Z', terminalRegisteredAtUtc:'2027-01-02T00:00:00.000Z', snapshots:rows, nowMs:now, integrity:integrityFor(rows) };
test('verifies daily loss and lifetime drawdown with continuous authenticated snapshots', () => {
 const result=assessAccountEquityHistory(base);
 assert.equal(result.dailyLossVerified,true);
 assert.equal(result.maxDrawdownVerified,true);
 assert.equal(result.dailyLossPercent,2);
 assert.equal(result.observedMaxDrawdownPercent,2);
});
test('measures worst observed intraday equity loss rather than only the latest recovery', () => {
 const result=assessAccountEquityHistory({...base,snapshots:[
  {...rows[0],equity:10000},
  {...rows[1],equity:9700},
  {...rows[2],equity:9900}
 ]});
 assert.equal(result.dailyLossPercent,3);
});
test('blocks daily baseline when first UTC-day snapshot is late', () => {
 const lateRows = [
  {...rows[0],capturedAt:'2027-01-02T00:01:30.000Z'},
  {...rows[1],capturedAt:'2027-01-02T00:02:30.000Z'},
  {...rows[2],capturedAt:'2027-01-02T00:03:30.000Z'}
 ];
 const result=assessAccountEquityHistory({...base,nowMs:Date.parse('2027-01-02T00:03:30.000Z'),accountUpdatedAtUtc:'2027-01-02T00:03:30.000Z',snapshots:lateRows,integrity:integrityFor(lateRows)});
 assert.equal(result.dailyLossVerified,false);
});
test('blocks large sampling gaps and stale latest samples', () => {
 assert.equal(assessAccountEquityHistory({...base,snapshots:[rows[0],{...rows[2],capturedAt:'2027-01-02T00:02:00.000Z'}],integrity:integrityFor([rows[0],{...rows[2],capturedAt:'2027-01-02T00:02:00.000Z'}])}).dailyLossVerified,false);
 assert.equal(assessAccountEquityHistory({...base,nowMs:now+180000}).dailyLossVerified,false);
});
test('blocks mismatched owner, account, source and currency', () => {
 for(const patch of [{userId:'other'},{accountId:'other'},{source:'OWNER_SUBMITTED'},{currency:'EUR'}]){
  const result=assessAccountEquityHistory({...base,snapshots:rows.map((r,i)=>i===1?{...r,...patch}:r),integrity:integrityFor(rows)});
  assert.equal(result.dailyLossVerified,false);
 }
});
test('allows daily checks after a legacy prefix only when every current-day sample is hashed', () => {
 const integrity = { total:3, verified:2, legacyUnverified:1, invalid:0, verifiedCapturedAt:[rows[1].capturedAt,rows[2].capturedAt] };
 const result=assessAccountEquityHistory({...base,integrity});
 assert.equal(result.dailyLossVerified,true);
 assert.equal(result.maxDrawdownVerified,false);
 const incomplete = { ...integrity, verified:1, verifiedCapturedAt:[rows[2].capturedAt] };
 assert.equal(assessAccountEquityHistory({...base,integrity:incomplete}).dailyLossVerified,false);
});
test('blocks risk when the durable hash chain reports tampering', () => {
 const result=assessAccountEquityHistory({...base,integrity:{...integrityFor(rows),invalid:1}});
 assert.equal(result.dailyLossVerified,false);
 assert.equal(result.maxDrawdownVerified,false);
});
test('requires equity history to begin at terminal registration for drawdown', () => {
 const result=assessAccountEquityHistory({...base,terminalRegisteredAtUtc:'2027-01-01T00:00:00.000Z'});
 assert.equal(result.dailyLossVerified,true);
 assert.equal(result.maxDrawdownVerified,false);
});
test('rejects duplicate timestamps, invalid values and oversized history', () => {
 assert.equal(assessAccountEquityHistory({...base,snapshots:[rows[0],rows[0],rows[2]],integrity:integrityFor([rows[0],rows[0],rows[2]])}).dailyLossVerified,false);
 assert.equal(assessAccountEquityHistory({...base,snapshots:rows.map((r,i)=>i===1?{...r,equity:0}:r),integrity:integrityFor(rows)}).dailyLossVerified,false);
 assert.equal(assessAccountEquityHistory({...base,snapshots:Array(100001).fill(rows[0]),integrity:integrityFor(Array(100001).fill(rows[0]))}).dailyLossVerified,false);
});
test('builds cTrader equity records with owner, environment and authenticated provenance', () => {
 const record=buildCTraderAccountEquityHistoryRecord({
  ownerUserId:'owner',accountId:'123456',environment:'DEMO',currency:'USD',
  balance:10000,equity:9900,capturedAt:now
 });
 assert.equal(record?.terminalId,'CTRADER_DEMO');
 assert.equal(record?.source,'CTRADER_OAUTH_AUTHENTICATED');
 assert.equal(record?.bucketAt,'2027-01-02T00:02:00.000Z');
 assert.equal(buildCTraderAccountEquityHistoryRecord({ownerUserId:'owner',accountId:'x',environment:'DEMO',currency:'USD',balance:10000,equity:9900,capturedAt:now}),null);
});
test('assesses cTrader equity history only when the expected authenticated source matches', () => {
 const ctraderRows=rows.map((row)=>({...row,terminalId:'CTRADER_DEMO',source:'CTRADER_OAUTH_AUTHENTICATED'}));
 const result=assessAccountEquityHistory({...base,terminalId:'CTRADER_DEMO',snapshots:ctraderRows,source:'CTRADER_OAUTH_AUTHENTICATED',integrity:integrityFor(ctraderRows)});
 assert.equal(result.dailyLossVerified,true);
 assert.equal(result.maxDrawdownVerified,true);
 assert.equal(result.source,'CTRADER_OAUTH_AUTHENTICATED_EQUITY_HISTORY');
 assert.equal(assessAccountEquityHistory({...base,terminalId:'CTRADER_DEMO',snapshots:ctraderRows,source:'MT5_AUTHENTICATED',integrity:integrityFor(ctraderRows)}).dailyLossVerified,false);
});
test('builds persistence records only from matching authenticated account snapshots', () => {
 const snapshot={accountId:'acct',terminalId:'term',userId:'owner',maskedLogin:'***',broker:'Broker',server:'Server',accountMode:'DEMO',currency:'USD',leverage:100,balance:10000,equity:9900,margin:1,freeMargin:9899,marginLevel:0,profit:-100,tradeAllowed:false,brokerOffsetSec:0,source:'MT5_AUTHENTICATED',updatedAtUtc:'2027-01-02T00:01:10.000Z'};
 const terminal={terminalId:'term',userId:'owner',accountId:null,registeredAtUtc:'2027-01-02T00:00:00.000Z'};
 assert.equal(buildAccountEquityHistoryRecord(snapshot as any,terminal as any)?.bucketAt,'2027-01-02T00:01:00.000Z');
 assert.equal(buildAccountEquityHistoryRecord({...snapshot,source:'OWNER_SUBMITTED'} as any,terminal as any),null);
});


test('rejects future-dated cTrader and MT5 durable equity records', () => {
 const future = Date.now() + 60_000;
 assert.equal(buildCTraderAccountEquityHistoryRecord({
  ownerUserId:'owner',accountId:'123456',environment:'DEMO',currency:'USD',
  balance:10000,equity:9900,capturedAt:future
 }), null);
 const snapshot={accountId:'acct',terminalId:'term',userId:'owner',maskedLogin:'***',broker:'Broker',server:'Server',accountMode:'DEMO',currency:'USD',leverage:100,balance:10000,equity:9900,margin:1,freeMargin:9899,marginLevel:0,profit:-100,tradeAllowed:false,brokerOffsetSec:0,source:'MT5_AUTHENTICATED',updatedAtUtc:new Date(future).toISOString()};
 const terminal={terminalId:'term',userId:'owner',accountId:null,registeredAtUtc:'2027-01-02T00:00:00.000Z'};
 assert.equal(buildAccountEquityHistoryRecord(snapshot as any,terminal as any),null);
});

test('blocks equity-history verification when the latest sample or account timestamp is in the future', () => {
 const futureRows = rows.map((row, index) => index === 2
  ? { ...row, capturedAt:new Date(now + 1).toISOString() }
  : row);
 const futureTime = new Date(now + 1).toISOString();
 assert.equal(assessAccountEquityHistory({
  ...base, snapshots:futureRows, accountUpdatedAtUtc:futureTime, integrity:integrityFor(futureRows)
 }).dailyLossVerified, false);
 assert.equal(assessAccountEquityHistory({
  ...base, terminalRegisteredAtUtc:futureTime
 }).maxDrawdownVerified, false);
});

const coherentCapital = {
 current: { userId:'owner', accountId:'acct', terminalId:'CTRADER_DEMO', source:'CTRADER_OAUTH_AUTHENTICATED', currency:'USD', balance:10000, equity:9950, capturedAt:now },
 durable: { userId:'owner', accountId:'acct', terminalId:'CTRADER_DEMO', source:'CTRADER_OAUTH_AUTHENTICATED', currency:'USD', balance:10000, equity:9950, capturedAt:new Date(now).toISOString() },
 nowMs:now
};
test('accepts coherent live and durable capital for the same account scope', () => {
 const result=assessAccountEquityCapitalCoherence(coherentCapital);
 assert.equal(result.ready,true);
 assert.equal(result.balanceDriftPercent,0);
 assert.equal(result.equityDriftPercent,0);
});
test('blocks balance or equity drift beyond the strict tolerance', () => {
 const result=assessAccountEquityCapitalCoherence({...coherentCapital,durable:{...coherentCapital.durable,equity:9800}});
 assert.equal(result.ready,false);
 assert.match(result.reason,/differs/);
});
test('blocks cross-account, currency, source and future-dated capital evidence', () => {
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,durable:{...coherentCapital.durable,accountId:'other'}}).ready,false);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,durable:{...coherentCapital.durable,currency:'EUR'}}).ready,false);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,durable:{...coherentCapital.durable,source:'MT5_AUTHENTICATED'}}).ready,false);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,durable:{...coherentCapital.durable,capturedAt:new Date(now+1).toISOString()}}).ready,false);
});
test('blocks stale or excessively separated capital samples', () => {
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,nowMs:now+60001}).ready,false);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,durable:{...coherentCapital.durable,capturedAt:new Date(now-60001).toISOString()}}).ready,false);
});

test('rejects unknown capital sources and malformed account identity scopes', () => {
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,current:{...coherentCapital.current,source:'UNTRUSTED'}}).ready,false);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,current:{...coherentCapital.current,userId:' '}}).ready,false);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,current:{...coherentCapital.current,accountId:''}}).ready,false);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,current:{...coherentCapital.current,source:'CTRADER_OAUTH_AUTHENTICATED',terminalId:'MT5_TERM'}}).ready,false);
});

test('rejects a durable capital sample captured before the current broker connection', () => {
 const priorSession = new Date(now-1000).toISOString();
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,minimumCapturedAt:new Date(now).toISOString()}).ready,true);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,current:{...coherentCapital.current,capturedAt:now-1000},minimumCapturedAt:new Date(now).toISOString()}).ready,false);
 assert.equal(assessAccountEquityCapitalCoherence({...coherentCapital,minimumCapturedAt:priorSession}).ready,true);
});
