import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BROKER_TELEMETRY_MAX_BATCH, BROKER_TELEMETRY_MAX_ROWS_PER_STREAM,
  BROKER_TELEMETRY_RETENTION_DAYS, BROKER_TELEMETRY_TABLE_SQL,
  BROKER_TELEMETRY_TRIM_SCOPE_SQL, validateBrokerTelemetryBatch
} from './brokerTelemetryHistory.ts';

const now = Date.UTC(2027, 0, 2, 12);
const sample = (extra: Record<string, unknown> = {}) => ({
  provider: 'MT5', canonicalAccountRef: 'acct_1', stream: 'POSITIONS',
  observedAtUtc: new Date(now - 60000).toISOString(), latencyMs: 125, recordCount: 8, ...extra
});

test('normalizes valid secret-free telemetry samples', () => {
  const result = validateBrokerTelemetryBatch([sample()], now);
  assert.equal(result.valid, true);
  if (result.valid) assert.deepEqual(result.samples[0], {
    provider: 'MT5', canonicalAccountRef: 'acct_1', stream: 'POSITIONS',
    observedAtUtc: new Date(now - 60000).toISOString(), latencyMs: 125, recordCount: 8
  });
});
test('rejects malformed identity and unsupported stream', () => {
  assert.equal(validateBrokerTelemetryBatch([sample({ canonicalAccountRef: 'bad ref' })], now).valid, false);
  assert.equal(validateBrokerTelemetryBatch([sample({ stream: 'TRADES' })], now).valid, false);
});
test('rejects noncanonical, future and expired timestamps', () => {
  assert.equal(validateBrokerTelemetryBatch([sample({ observedAtUtc: 'yesterday' })], now).valid, false);
  assert.equal(validateBrokerTelemetryBatch([sample({ observedAtUtc: new Date(now + 60000).toISOString() })], now).valid, false);
  assert.equal(validateBrokerTelemetryBatch([sample({ observedAtUtc: new Date(now - 31 * 86400000).toISOString() })], now).valid, false);
});
test('rejects invalid and unbounded metrics', () => {
  assert.equal(validateBrokerTelemetryBatch([sample({ latencyMs: -1 })], now).valid, false);
  assert.equal(validateBrokerTelemetryBatch([sample({ recordCount: 1000000001 })], now).valid, false);
  assert.equal(validateBrokerTelemetryBatch([sample({ latencyMs: undefined })], now).valid, false);
});
test('deduplicates repeated scope timestamps in a batch', () => {
  const result = validateBrokerTelemetryBatch([sample(), sample()], now);
  assert.equal(result.valid, true);
  if (result.valid) assert.equal(result.samples.length, 1);
});
test('enforces the batch cap and explicit null metrics', () => {
  assert.equal(validateBrokerTelemetryBatch([], now).valid, false);
  assert.equal(validateBrokerTelemetryBatch(Array.from({ length: BROKER_TELEMETRY_MAX_BATCH + 1 }, () => sample()), now).valid, false);
  const result = validateBrokerTelemetryBatch([sample({ latencyMs: null, recordCount: null })], now);
  assert.equal(result.valid, true);
});
test('schema and retention SQL enforce owner-scoped bounded history', () => {
  assert.match(BROKER_TELEMETRY_TABLE_SQL, /UNIQUE \(user_id, provider, canonical_account_ref, stream, observed_at\)/);
  assert.match(BROKER_TELEMETRY_TRIM_SCOPE_SQL, /WHERE user_id = \$1 AND provider = \$2 AND canonical_account_ref = \$3 AND stream = \$4/);
  assert.equal(BROKER_TELEMETRY_MAX_ROWS_PER_STREAM, 500);
  assert.equal(BROKER_TELEMETRY_RETENTION_DAYS, 30);
});
