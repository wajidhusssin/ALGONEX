import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseStagedBotJob, pageStagedBotJobDiagnostics, summarizeStagedBotJobs } from './botWorkerJobDiagnostics.ts';

const now = Date.parse('2027-01-01T12:00:00.000Z');
const valid = {
  job_id: 'job_123',
  job_kind: 'REFRESH_MARKET_DATA',
  record_state: 'STAGED',
  worker_runtime_enabled: false,
  execution_enabled: false,
  created_at: '2027-01-01T11:59:00.000Z',
  expires_at: '2027-01-01T12:10:00.000Z',
  payload: { request: 'read-only-refresh' }
};

test('diagnoses valid staged jobs without enabling runtime or execution', () => {
  const result = diagnoseStagedBotJob(valid, now);
  assert.equal(result.state, 'PENDING_STAGED');
  assert.equal(result.kind, 'REFRESH_MARKET_DATA');
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('classifies expired jobs without retrying or deleting them', () => {
  const result = diagnoseStagedBotJob({ ...valid, expires_at: '2027-01-01T11:59:30.000Z' }, now);
  assert.equal(result.state, 'EXPIRED_STAGED');
  assert.match(result.reason || '', /not automatically retried or deleted/);
});

test('blocks non-staged records and any enabled runtime or execution flag', () => {
  assert.equal(diagnoseStagedBotJob({ ...valid, record_state: 'RUNNING' }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, worker_runtime_enabled: true }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, execution_enabled: true }, now).state, 'INVALID_RECORD');
});

test('blocks invalid timestamps, excessive lifetime and oversized payloads', () => {
  assert.equal(diagnoseStagedBotJob({ ...valid, created_at: 'invalid' }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, expires_at: '2027-01-01T12:20:00.000Z' }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, payload: 'x'.repeat(17 * 1024) }, now).state, 'INVALID_RECORD');
});

test('rejects invalid diagnostic clocks and non-canonical timestamp strings', () => {
  for (const nowMs of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 1.5]) {
    assert.equal(diagnoseStagedBotJob(valid, nowMs).state, 'INVALID_RECORD');
  }
  for (const timestamp of [
    '2027-01-01',
    '2027-01-01T11:59:00Z',
    '2027-01-01T06:59:00.000-05:00',
    '2027-02-30T11:59:00.000Z'
  ]) {
    assert.equal(diagnoseStagedBotJob({ ...valid, created_at: timestamp }, now).state, 'INVALID_RECORD');
  }
});

test('summarizes staged job diagnostics without changing execution controls', () => {
  const result = summarizeStagedBotJobs([
    valid,
    { ...valid, job_id: 'expired_1', expires_at: '2027-01-01T11:59:30.000Z' },
    { ...valid, job_id: 'bad_1', execution_enabled: true }
  ], now);
  assert.deepEqual(
    [result.total, result.pendingStaged, result.expiredStaged, result.invalidRecords],
    [3, 1, 1, 1]
  );
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('diagnostic page is truncated only when records exceed the requested limit', () => {
  const exactlyFull = pageStagedBotJobDiagnostics(Array.from({ length: 100 }, (_, index) => ({ ...valid, job_id: 'job_' + index })));
  assert.equal(exactlyFull.records.length, 100);
  assert.equal(exactlyFull.truncated, false);

  const hasMore = pageStagedBotJobDiagnostics(Array.from({ length: 101 }, (_, index) => ({ ...valid, job_id: 'job_' + index })));
  assert.equal(hasMore.records.length, 100);
  assert.equal(hasMore.truncated, true);
  assert.throws(() => pageStagedBotJobDiagnostics([], 0));
  assert.throws(() => pageStagedBotJobDiagnostics([], 1.5));
});


test('blocks staged records with missing or disallowed job kinds', () => {
  assert.equal(diagnoseStagedBotJob({ ...valid, job_kind: 'PLACE_MARKET_ORDER' }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, job_kind: undefined }, now).state, 'INVALID_RECORD');
});


test('classifies explicitly cancelled jobs separately from pending and expired jobs', () => {
  const cancelled = diagnoseStagedBotJob({
    ...valid, strategy_id: 'strategy_1', bot_id: 'ALG-BOT-strategy_1',
    record_state: 'CANCELLED', cancelled_at: '2027-01-01T11:59:30.000Z'
  }, now);
  assert.equal(cancelled.state, 'CANCELLED_STAGED');
  assert.equal(cancelled.strategyId, 'strategy_1');
  assert.equal(cancelled.botId, 'ALG-BOT-strategy_1');
  assert.equal(cancelled.cancelledAtUtc, '2027-01-01T11:59:30.000Z');
  assert.equal(cancelled.workerRuntimeEnabled, false);
  assert.equal(cancelled.executionEnabled, false);
});

test('rejects missing, malformed, future and contradictory cancellation timestamps', () => {
  const base = { ...valid, record_state: 'CANCELLED', cancelled_at: '2027-01-01T11:59:30.000Z' };
  assert.equal(diagnoseStagedBotJob({ ...base, cancelled_at: null }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...base, cancelled_at: 'bad' }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...base, cancelled_at: '2027-01-01T12:01:00.000Z' }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, cancelled_at: '2027-01-01T11:59:30.000Z' }, now).state, 'INVALID_RECORD');
});

test('summarizes cancelled staged jobs without counting them as pending or expired', () => {
  const result = summarizeStagedBotJobs([
    valid,
    { ...valid, job_id: 'expired_1', expires_at: '2027-01-01T11:59:30.000Z' },
    { ...valid, job_id: 'cancelled_1', record_state: 'CANCELLED', cancelled_at: '2027-01-01T11:59:30.000Z' }
  ], now);
  assert.deepEqual(
    [result.total, result.pendingStaged, result.expiredStaged, result.cancelledStaged, result.invalidRecords],
    [3, 1, 1, 1, 0]
  );
});


test('reports active and expired lease health without dispatching jobs', () => {
  const active = diagnoseStagedBotJob({
    ...valid, lease_owner_id: 'worker_1', lease_token_hash: 'a'.repeat(64), lease_started_at: '2027-01-01T11:59:30.000Z',
    lease_expires_at: '2027-01-01T12:04:00.000Z', attempt_count: 1, max_attempts: 3, lease_generation: 1
  }, now);
  assert.equal(active.state, 'PENDING_STAGED');
  assert.equal(active.leaseState, 'ACTIVE');
  assert.equal(active.leaseRecoverable, false);
  assert.equal(active.attemptCount, 1);
  assert.equal(active.workerRuntimeEnabled, false);
  const expired = diagnoseStagedBotJob({
    ...valid, lease_owner_id: 'worker_1', lease_token_hash: 'b'.repeat(64), lease_started_at: '2027-01-01T11:59:00.000Z',
    lease_expires_at: '2027-01-01T11:59:30.000Z', attempt_count: 1, max_attempts: 3, lease_generation: 1
  }, now);
  assert.equal(expired.leaseState, 'EXPIRED');
  assert.equal(expired.leaseRecoverable, true);
});

test('rejects incomplete lease metadata, unhashed tokens and exceeded attempt counts', () => {
  assert.equal(diagnoseStagedBotJob({ ...valid, lease_owner_id: 'worker_1' }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, lease_owner_id: 'worker_1', lease_token_hash: 'plain-token', lease_started_at: '2027-01-01T11:59:30.000Z', lease_expires_at: '2027-01-01T12:04:00.000Z', lease_generation: 1 }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, attempt_count: 4 }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...valid, max_attempts: 4 }, now).state, 'INVALID_RECORD');
});


test('rejects cancelled records that retain any worker lease metadata', () => {
  const cancelled = { ...valid, record_state: 'CANCELLED', cancelled_at: '2027-01-01T11:59:30.000Z' };
  assert.equal(diagnoseStagedBotJob({
    ...cancelled, lease_owner_id: 'worker_1', lease_token_hash: 'a'.repeat(64),
    lease_started_at: '2027-01-01T11:59:10.000Z', lease_expires_at: '2027-01-01T12:04:10.000Z', lease_generation: 1
  }, now).state, 'INVALID_RECORD');
});

test('rejects active leases without a positive monotonic fence generation', () => {
  const leased = {
    ...valid, lease_owner_id: 'worker_1', lease_token_hash: 'a'.repeat(64),
    lease_started_at: '2027-01-01T11:59:30.000Z', lease_expires_at: '2027-01-01T12:04:00.000Z',
    attempt_count: 1, max_attempts: 3
  };
  assert.equal(diagnoseStagedBotJob({ ...leased, lease_generation: 0 }, now).state, 'INVALID_RECORD');
  assert.equal(diagnoseStagedBotJob({ ...leased, lease_generation: 1 }, now).leaseGeneration, 1);
});
