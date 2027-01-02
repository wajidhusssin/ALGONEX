import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseBotJobOutcomes } from './botWorkerJobOutcomeDiagnostics.ts';

const nowMs = Date.parse('2027-01-02T12:10:00.000Z');
const row = {
  user_id: 'owner_1', strategy_id: 'strategy_1', bot_id: 'bot_1', job_id: 'job_1',
  lease_generation: 3, attempt_count: 2, outcome_idempotency_key: 'outcome_1',
  outcome_status: 'SUCCEEDED', result_code: 'COMPLETED', result_digest: 'a'.repeat(64),
  completed_at: new Date('2027-01-02T12:08:00.000Z'), recorded_at: new Date('2027-01-02T12:08:01.000Z')
};

test('validates owner-scoped outcome rows and returns safe read-only summaries', () => {
  const result = diagnoseBotJobOutcomes([row], 'owner_1', nowMs);
  assert.equal(result.total, 1);
  assert.equal(result.succeeded, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.invalid, 0);
  assert.equal(result.records[0].state, 'VALID');
  assert.equal(result.records[0].resultCode, 'COMPLETED');
  assert.equal(result.records[0].completedAtUtc, '2027-01-02T12:08:00.000Z');
  assert.equal('resultDigest' in result.records[0], false);
  assert.equal(result.readOnly, true);
  assert.equal(result.persistenceEnabled, false);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('rejects cross-owner, malformed, inconsistent, duplicate and future-dated rows', () => {
  const cases = [
    { ...row, user_id: 'owner_2' },
    { ...row, lease_generation: 0 },
    { ...row, attempt_count: 4 },
    { ...row, result_digest: 'plain-result' },
    { ...row, outcome_status: 'SUCCEEDED', result_code: 'TIMEOUT' },
    { ...row, completed_at: new Date('2027-01-02T12:11:00.000Z') },
    { ...row, recorded_at: new Date('2027-01-02T12:07:00.000Z') },
    { ...row, outcome_idempotency_key: 'outcome_1' }
  ];
  for (const invalid of cases.slice(0, -1)) {
    assert.equal(diagnoseBotJobOutcomes([invalid], 'owner_1', nowMs).invalid, 1);
  }
  const duplicate = diagnoseBotJobOutcomes([row, { ...row, job_id: 'job_2' }], 'owner_1', nowMs);
  assert.equal(duplicate.invalid, 1);
  assert.equal(duplicate.succeeded, 1);
});

test('enforces page bounds and reports truncation', () => {
  const page = diagnoseBotJobOutcomes(Array.from({ length: 3 }, (_, i) => ({ ...row, job_id: 'job_' + i, outcome_idempotency_key: 'outcome_' + i })), 'owner_1', nowMs, 2);
  assert.equal(page.total, 2);
  assert.equal(page.truncated, true);
  const oversized = diagnoseBotJobOutcomes(Array.from({ length: 4 }, (_, i) => ({ ...row, job_id: 'job_' + i })), 'owner_1', nowMs, 2);
  assert.equal(oversized.invalid, 1);
});
