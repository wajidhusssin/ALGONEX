import test from 'node:test';
import assert from 'node:assert/strict';
import { assessBotJobLease, planExpiredBotJobLeaseRecovery, BOT_JOB_LEASE_MAX_MS, BOT_JOB_MAX_ATTEMPTS } from './botWorkerJobLease.ts';

const nowMs = Date.parse('2027-01-02T12:00:00.000Z');
const base = {
  jobId: 'job_1', recordState: 'STAGED', workerRuntimeEnabled: false, executionEnabled: false,
  createdAt: '2027-01-02T11:59:00.000Z', leaseGeneration: 1, jobExpiresAt: '2027-01-02T12:10:00.000Z', nowMs, attemptCount: 0, maxAttempts: BOT_JOB_MAX_ATTEMPTS
};

test('classifies an unleased staged record without enabling worker runtime', () => {
  const result = assessBotJobLease(base);
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.state, 'UNLEASED');
    assert.equal(result.workerRuntimeEnabled, false);
    assert.equal(result.executionEnabled, false);
  }
});

test('validates active and expired bounded leases', () => {
  const active = assessBotJobLease({ ...base, leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:04:00.000Z' });
  assert.equal(active.valid && active.state, 'ACTIVE');
  const expired = assessBotJobLease({ ...base, leaseOwnerId: 'worker_1', leaseTokenHash: 'b'.repeat(64), leaseStartedAt: '2027-01-02T11:59:00.000Z', leaseExpiresAt: '2027-01-02T11:59:30.000Z' });
  assert.equal(expired.valid && expired.state, 'EXPIRED');
  assert.equal(expired.valid && expired.recoverable, true);
  assert.equal(BOT_JOB_LEASE_MAX_MS, 300000);
});

test('rejects partial, malformed, overlong and unsafe leases', () => {
  const invalid = [
    { leaseOwnerId: 'worker_1' },
    { leaseOwnerId: 'worker_1', leaseTokenHash: 'not-a-hash', leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:01:00.000Z' },
    { leaseOwnerId: 'worker_1', leaseTokenHash: 'c'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:06:00.001Z' },
    { leaseOwnerId: '../worker', leaseTokenHash: 'd'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:01:00.000Z' },
    { leaseOwnerId: 'worker_1', leaseTokenHash: 'e'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: 'bad' },
    { leaseOwnerId: 'worker_1', leaseTokenHash: 'f'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:01:00.000Z', workerRuntimeEnabled: true },
    { leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:01:00.000Z', executionEnabled: true },
    { leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:01:00.000Z', maxAttempts: 99 }
  ];
  for (const changed of invalid) assert.equal(assessBotJobLease({ ...base, ...changed }).valid, false);
});

test('recovery plan is explicit, bounded and never dispatches', () => {
  const expired = { ...base, attemptCount: 1, leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), leaseStartedAt: '2027-01-02T11:59:00.000Z', leaseExpiresAt: '2027-01-02T11:59:30.000Z' };
  const result = planExpiredBotJobLeaseRecovery(expired);
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.recovery.nextAttemptCount, 2);
    assert.equal(result.recovery.previousLeaseGeneration, 1);
    assert.equal(result.recovery.nextLeaseGeneration, 2);
    assert.equal(result.recovery.automaticRetry, false);
    assert.equal(result.recovery.clearedLeaseStartedAt, true);
    assert.equal(result.recovery.dispatchEnabled, false);
    assert.equal(result.recovery.workerRuntimeEnabled, false);
    assert.equal(result.recovery.executionEnabled, false);
    assert.equal(result.recovery.brokerCommandsSent, false);
  }
});

test('requires manual review at the fixed attempt limit and rejects unexpired recovery', () => {
  const capped = { ...base, attemptCount: BOT_JOB_MAX_ATTEMPTS, leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), leaseStartedAt: '2027-01-02T11:59:00.000Z', leaseExpiresAt: '2027-01-02T11:59:30.000Z' };
  assert.equal(planExpiredBotJobLeaseRecovery(capped).valid, false);
  assert.equal(planExpiredBotJobLeaseRecovery({ ...base, leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:01:00.000Z' }).valid, false);
});

test('rejects leases with issue times after now or expiry more than five minutes later', () => {
  assert.equal(assessBotJobLease({ ...base, leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), leaseStartedAt: '2027-01-02T12:00:01.000Z', leaseExpiresAt: '2027-01-02T12:04:00.000Z' }).valid, false);
  assert.equal(assessBotJobLease({ ...base, leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), leaseStartedAt: '2027-01-02T11:59:30.000Z', leaseExpiresAt: '2027-01-02T12:04:30.001Z' }).valid, false);
});

test('does not recover leases for jobs whose own staging window has expired', () => {
  const expiredJob = {
    ...base, jobExpiresAt: '2027-01-02T11:59:45.000Z', leaseGeneration: 1,
    leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64),
    leaseStartedAt: '2027-01-02T11:59:00.000Z', leaseExpiresAt: '2027-01-02T11:59:30.000Z'
  };
  const assessment = assessBotJobLease(expiredJob);
  assert.equal(assessment.valid && assessment.state, 'EXPIRED');
  assert.equal(assessment.valid && assessment.recoverable, false);
  assert.equal(planExpiredBotJobLeaseRecovery(expiredJob).valid, false);
});

test('recovery requires a valid current generation and refuses generation overflow', () => {
  const expired = {
    ...base, attemptCount: 1, leaseOwnerId: 'worker_1', leaseTokenHash: 'a'.repeat(64),
    leaseStartedAt: '2027-01-02T11:59:00.000Z', leaseExpiresAt: '2027-01-02T11:59:30.000Z'
  };
  assert.equal(planExpiredBotJobLeaseRecovery({ ...expired, leaseGeneration: undefined }).valid, false);
  assert.equal(planExpiredBotJobLeaseRecovery({ ...expired, leaseGeneration: 2_147_483_647 }).valid, false);
});
