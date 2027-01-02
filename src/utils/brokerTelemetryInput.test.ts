import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBrokerTelemetrySnapshotInput } from './brokerTelemetryInput.ts';
const valid = { provider: 'MT5', canonicalAccountRef: 'account_123', capturedAtUtc: '2027-01-02T12:00:00.000Z', streams: [{ stream: 'HEARTBEAT', observedAtUtc: '2027-01-02T12:00:00.000Z', recordCount: 1, latencyMs: 120 }] };
test('accepts normalized snapshot and strips unknown properties', () => {
  const result = parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, ignored: true }));
  assert.equal(result.ok, true);
  if (result.ok) { assert.deepEqual(result.snapshot, valid); assert.equal('ignored' in result.snapshot, false); }
});
test('rejects invalid JSON, arrays and oversized input', () => {
  assert.equal(parseBrokerTelemetrySnapshotInput('{').ok, false);
  assert.equal(parseBrokerTelemetrySnapshotInput('[]').ok, false);
  assert.equal(parseBrokerTelemetrySnapshotInput('x'.repeat(16001)).ok, false);
});
test('rejects invalid provider and account reference', () => {
  assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, provider: 'OTHER' })).ok, false);
  assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, canonicalAccountRef: 'bad/ref' })).ok, false);
});
test('requires real canonical UTC timestamps', () => {
  assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, capturedAtUtc: '2027-01-02' })).ok, false);
  assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, streams: [{ ...valid.streams[0], observedAtUtc: '2027-02-30T12:00:00.000Z' }] })).ok, false);
});
test('rejects unsupported, duplicate and excessive streams', () => {
  assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, streams: [{ ...valid.streams[0], stream: 'BALANCE' }] })).ok, false);
  assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, streams: [valid.streams[0], valid.streams[0]] })).ok, false);
  assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, streams: Array(6).fill(valid.streams[0]) })).ok, false);
});
test('rejects negative, fractional and unsafe metrics but permits null', () => {
  for (const recordCount of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, streams: [{ ...valid.streams[0], recordCount }] })).ok, false);
  }
  assert.equal(parseBrokerTelemetrySnapshotInput(JSON.stringify({ ...valid, streams: [{ ...valid.streams[0], recordCount: null, latencyMs: null }] })).ok, true);
});
