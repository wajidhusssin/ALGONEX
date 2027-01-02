import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAccountEquityHistoryHash, verifyAccountEquityHistoryChain } from './accountEquityHistoryIntegrity.ts';

const base = {
 userId:'owner',accountId:'acct',terminalId:'MT5_TERM',bucketAt:'2027-01-02T00:00:00.000Z',
 capturedAt:'2027-01-02T00:00:10.000Z',currency:'USD',balance:10000,equity:9900,source:'MT5_AUTHENTICATED' as const
};
const row = (record: typeof base, previousHash: string | null, hashVersion = 1) => {
 const result=buildAccountEquityHistoryHash(record,previousHash);
 return {user_id:record.userId,account_id:record.accountId,terminal_id:record.terminalId,bucket_at:record.bucketAt,
  captured_at:record.capturedAt,currency:record.currency,balance:record.balance.toFixed(8),equity:record.equity.toFixed(8),
  source:record.source,hash_version:hashVersion,previous_hash:previousHash,record_hash:result.hash};
};
test('verifies a valid account-scoped equity hash chain',()=>{
 const first=row(base,null);
 const secondRecord={...base,bucketAt:'2027-01-02T00:01:00.000Z',capturedAt:'2027-01-02T00:01:05.000Z',equity:9800};
 const second=row(secondRecord,first.record_hash);
 const result=verifyAccountEquityHistoryChain([first,second]);
 assert.equal(result.integrity,'VERIFIED');assert.equal(result.verified,2);assert.equal(result.invalid,0);
});
test('detects changed equity, balance, provenance and predecessor hashes',()=>{
 const first=row(base,null);
 const changed={...first,equity:'1.00000000'};
 const wrongSource={...first,source:'OWNER_SUBMITTED'};
 const wrongPrevious={...first,previous_hash:'a'.repeat(64)};
 for(const candidate of [changed,wrongSource,wrongPrevious]){
  assert.equal(verifyAccountEquityHistoryChain([candidate]).invalid,1);
 }
});
test('marks legacy rows as unverified but permits a new verifiable chain segment',()=>{
 const legacy={...row(base,null,0),hash_version:0,previous_hash:null,record_hash:null};
 const nextRecord={...base,bucketAt:'2027-01-02T00:01:00.000Z',capturedAt:'2027-01-02T00:01:05.000Z'};
 const next=row(nextRecord,null);
 const result=verifyAccountEquityHistoryChain([legacy,next]);
 assert.equal(result.integrity,'PARTIALLY_VERIFIABLE');
 assert.equal(result.legacyUnverified,1);
 assert.equal(result.verified,1);
});
test('verifies the retained suffix of a bounded chain while marking its missing prefix unverified',()=>{
 const first=row(base,'a'.repeat(64));
 const secondRecord={...base,bucketAt:'2027-01-02T00:01:00.000Z',capturedAt:'2027-01-02T00:01:05.000Z',equity:9800};
 const second=row(secondRecord,first.record_hash);
 const result=verifyAccountEquityHistoryChain([first,second]);
 assert.equal(result.integrity,'PARTIALLY_VERIFIABLE');
 assert.equal(result.legacyUnverified,1);
 assert.equal(result.verified,2);
});
test('rejects a mixed-owner, account, terminal or provider chain',()=>{
 const first=row(base,null);
 const nextRecord={...base,bucketAt:'2027-01-02T00:01:00.000Z',capturedAt:'2027-01-02T00:01:05.000Z'};
 const next=row(nextRecord,first.record_hash);
 for(const patch of [{user_id:'other'},{account_id:'other'},{terminal_id:'other'},{source:'CTRADER_OAUTH_AUTHENTICATED'}]){
  assert.equal(verifyAccountEquityHistoryChain([first,{...next,...patch}]).invalid,1);
 }
});
test('rejects a broken chain link, out-of-order duplicate timestamps and malformed rows',()=>{
 const first=row(base,null);
 const secondRecord={...base,bucketAt:'2027-01-02T00:01:00.000Z',capturedAt:'2027-01-02T00:01:05.000Z'};
 const second=row(secondRecord,'b'.repeat(64));
 assert.equal(verifyAccountEquityHistoryChain([first,second]).invalid,1);
 assert.equal(verifyAccountEquityHistoryChain([first,first]).invalid,1);
 assert.equal(verifyAccountEquityHistoryChain([null]).invalid,1);
});
test('rejects malformed hash inputs and oversized verification batches',()=>{
 assert.equal(buildAccountEquityHistoryHash({...base,equity:0},null).valid,false);
 assert.equal(buildAccountEquityHistoryHash(base,'bad').valid,false);
 assert.equal(verifyAccountEquityHistoryChain(Array(100001).fill(row(base,null))).integrity,'INVALID_INPUT');
});
