import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBrokerTelemetryAgainstSnapshot, type BrokerSnapshotTelemetryState } from './brokerTelemetrySnapshotValidation.ts';
import type { BrokerSyncHealthSample } from './brokerSyncHealthTrends.ts';

const now = Date.UTC(2027,0,2,12);
const stamp = (offset=0) => new Date(now+offset).toISOString();
const sample = (extra: Partial<BrokerSyncHealthSample> = {}): BrokerSyncHealthSample => ({
  provider:'MT5', canonicalAccountRef:'acct_1', stream:'POSITIONS',
  observedAtUtc:stamp(-60000), latencyMs:120, recordCount:4, ...extra
});
const snapshot: BrokerSnapshotTelemetryState = {
  provider:'MT5', canonicalAccountRef:'acct_1', capturedAtUtc:stamp(),
  streams:[{stream:'POSITIONS',observedAtUtc:stamp(-60000),latencyMs:120,recordCount:4}]
};

test('accepts matching telemetry and broker snapshot stream state',()=>{
  const result=validateBrokerTelemetryAgainstSnapshot({samples:[sample()],snapshot,nowMs:now});
  assert.equal(result.status,'CONSISTENT');
  assert.equal(result.matchedStreams,1);
  assert.equal(result.executionEnabled,false);
});
test('rejects cross-provider or cross-account telemetry',()=>{
  const result=validateBrokerTelemetryAgainstSnapshot({samples:[sample({canonicalAccountRef:'other'})],snapshot,nowMs:now});
  assert.equal(result.status,'INVALID');
  assert.equal(result.issues[0]?.code,'ACCOUNT_SCOPE_MISMATCH');
});
test('flags persisted telemetry newer than snapshot capture',()=>{
  const result=validateBrokerTelemetryAgainstSnapshot({samples:[sample({observedAtUtc:stamp(60000)})],snapshot,nowMs:now+120000});
  assert.ok(result.issues.some(issue=>issue.code==='TELEMETRY_FROM_FUTURE'));
});
test('flags record count mismatches as errors',()=>{
  const changed={...snapshot,streams:[{...snapshot.streams[0]!,recordCount:5}]};
  const result=validateBrokerTelemetryAgainstSnapshot({samples:[sample()],snapshot:changed,nowMs:now});
  assert.equal(result.status,'INVALID');
  assert.ok(result.issues.some(issue=>issue.code==='RECORD_COUNT_MISMATCH'));
});
test('flags timestamp and latency divergence',()=>{
  const changed={...snapshot,streams:[{...snapshot.streams[0]!,observedAtUtc:stamp(-600000),latencyMs:900}]};
  const result=validateBrokerTelemetryAgainstSnapshot({samples:[sample()],snapshot:changed,nowMs:now});
  assert.ok(result.issues.some(issue=>issue.code==='TELEMETRY_STALE'));
  assert.ok(result.issues.some(issue=>issue.code==='LATENCY_MISMATCH'));
});
test('reports missing streams and rejects malformed snapshot streams',()=>{
  const changed={...snapshot,streams:[]};
  const result=validateBrokerTelemetryAgainstSnapshot({samples:[sample()],snapshot:changed,nowMs:now});
  assert.ok(result.issues.some(issue=>issue.code==='STREAM_MISSING'));
  const invalid={...snapshot,streams:[{...snapshot.streams[0]!,observedAtUtc:'bad'}]};
  assert.ok(validateBrokerTelemetryAgainstSnapshot({samples:[sample()],snapshot:invalid,nowMs:now}).issues.some(issue=>issue.code==='INVALID_INPUT'));
});
test('rejects unbounded input and invalid timestamps',()=>{
  assert.equal(validateBrokerTelemetryAgainstSnapshot({samples:Array.from({length:501},()=>sample()),snapshot,nowMs:now}).status,'INVALID_INPUT');
  assert.equal(validateBrokerTelemetryAgainstSnapshot({samples:[sample({observedAtUtc:'bad'})],snapshot,nowMs:now}).status,'INVALID');
});
