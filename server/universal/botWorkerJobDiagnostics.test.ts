import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseStagedBotJob, pageStagedBotJobDiagnostics, summarizeStagedBotJobs } from './botWorkerJobDiagnostics.ts';

const now = Date.parse('2027-01-01T12:00:00.000Z');
const valid = {
  job_id: 'job_123',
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

test('rejects sparse diagnostic pages instead of returning silent holes', () => {
  const sparse = new Array(2);
  sparse[0] = valid;
  assert.throws(() => pageStagedBotJobDiagnostics(sparse), /dense/);
});

test('rejects sparse aggregate input instead of undercounting diagnostics', () => {
  const sparse = new Array(2);
  sparse[0] = valid;
  assert.throws(() => summarizeStagedBotJobs(sparse, now), /dense/);
  assert.throws(() => summarizeStagedBotJobs(null as any, now), /dense/);
});
