import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileBotJobOutcomeDiagnostics } from './botWorkerJobOutcomeReconciliation.ts';

const outcome = {
  jobId: 'job_1', strategyId: 'strategy_1', botId: 'bot_1', leaseGeneration: 2,
  attemptCount: 1, outcomeStatus: 'SUCCEEDED' as const, resultCode: 'COMPLETED',
  completedAtUtc: '2027-01-02T12:02:00.000Z', state: 'VALID' as const, reason: null
};
const job = {
  jobId: 'job_1', strategyId: 'strategy_1', botId: 'bot_1', kind: 'REFRESH_MARKET_DATA',
  state: 'PENDING_STAGED' as const, leaseGeneration: 2, leaseState: 'ACTIVE' as const,
  leaseRecoverable: false, attemptCount: 1, cancelledAtUtc: null, reason: null,
  workerRuntimeEnabled: false as const, executionEnabled: false as const
};

test('flags matching current-generation outcomes for manual review while job remains staged', () => {
  const result = reconcileBotJobOutcomeDiagnostics([outcome], [job]);
  assert.equal(result.total, 1);
  assert.equal(result.pendingReview, 1);
  assert.equal(result.records[0].state, 'PENDING_REVIEW');
  assert.equal(result.completeLedgerVerified, false);
  assert.equal(result.completionApplied, false);
  assert.equal(result.workerRuntimeEnabled, false);
});

test('recognizes historical generation and detects identity, generation and cancellation inconsistencies', () => {
  const historical = reconcileBotJobOutcomeDiagnostics([outcome], [{ ...job, leaseGeneration: 3 }]);
  assert.equal(historical.consistentHistorical, 1);
  const identity = reconcileBotJobOutcomeDiagnostics([outcome], [{ ...job, botId: 'bot_2' }]);
  assert.equal(identity.inconsistent, 1);
  const future = reconcileBotJobOutcomeDiagnostics([outcome], [{ ...job, leaseGeneration: 1 }]);
  assert.equal(future.inconsistent, 1);
  const badAttempt = reconcileBotJobOutcomeDiagnostics([{ ...outcome, attemptCount: 2 }], [{ ...job, attemptCount: 1 }]);
  assert.equal(badAttempt.inconsistent, 1);
  const currentAttemptMismatch = reconcileBotJobOutcomeDiagnostics([{ ...outcome, attemptCount: 2 }], [{ ...job, attemptCount: 2 }]);
  assert.equal(currentAttemptMismatch.inconsistent, 1);
  const cancelled = reconcileBotJobOutcomeDiagnostics([outcome], [{ ...job, state: 'CANCELLED_STAGED' }]);
  assert.equal(cancelled.inconsistent, 1);
});

test('does not call an outcome orphaned when its parent is outside the sampled page', () => {
  const result = reconcileBotJobOutcomeDiagnostics([outcome], []);
  assert.equal(result.unverified, 1);
  assert.equal(result.records[0].state, 'UNVERIFIED_JOB_NOT_IN_PAGE');
});

test('fails closed for invalid diagnostic pages and keeps reconciliation read-only', () => {
  const result = reconcileBotJobOutcomeDiagnostics('bad', []);
  assert.equal(result.inconsistent, 1);
  assert.equal(result.readOnly, true);
  assert.equal(result.persistenceEnabled, false);
  assert.equal(result.executionEnabled, false);
});
