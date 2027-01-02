import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBotJobLeaseFence, nextBotJobLeaseGeneration, BOT_JOB_MAX_LEASE_GENERATION } from './botWorkerJobLeaseFencing.ts';

const nowMs = Date.parse('2027-01-02T12:00:00.000Z');
const valid = {
  ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'bot_1', jobId: 'job_1',
  expectedOwnerId: 'owner_1', expectedStrategyId: 'strategy_1', expectedBotId: 'bot_1', expectedJobId: 'job_1',
  recordState: 'STAGED', workerRuntimeEnabled: false, executionEnabled: false,
  leaseOwnerId: 'worker_1', workerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), presentedTokenHash: 'a'.repeat(64),
  leaseGeneration: 7, expectedLeaseGeneration: 7, leaseExpiresAt: '2027-01-02T12:04:30.000Z', nowMs
};

test('accepts only a current, correctly scoped lease fence without applying completion', () => {
  const result = validateBotJobLeaseFence(valid);
  assert.equal(result.valid, true);
  assert.equal(result.accepted, true);
  if (result.valid) {
    assert.equal(result.generation, 7);
    assert.equal(result.storageMutationPerformed, false);
    assert.equal(result.completionApplied, false);
    assert.equal(result.workerRuntimeEnabled, false);
    assert.equal(result.executionEnabled, false);
  }
});

test('rejects stale generations, old tokens, wrong workers and changed owner scope', () => {
  const invalid = [
    { expectedLeaseGeneration: 6 },
    { leaseGeneration: 8 },
    { presentedTokenHash: 'b'.repeat(64) },
    { leaseTokenHash: 'not-a-hash' },
    { workerId: 'worker_2' },
    { expectedOwnerId: 'owner_2' },
    { expectedStrategyId: 'strategy_2' },
    { expectedBotId: 'bot_2' },
    { expectedJobId: 'job_2' },
    { recordState: 'CANCELLED' },
    { workerRuntimeEnabled: true },
    { executionEnabled: true },
    { leaseExpiresAt: '2027-01-02T11:59:59.999Z' }
  ];
  for (const change of invalid) {
    const result = validateBotJobLeaseFence({ ...valid, ...change });
    assert.equal(result.valid, false);
    assert.equal(result.accepted, false);
  }
});

test('monotonically advances lease generations and fails closed at overflow', () => {
  assert.deepEqual(nextBotJobLeaseGeneration(0), { valid: true, generation: 1, reason: null });
  assert.deepEqual(nextBotJobLeaseGeneration(7), { valid: true, generation: 8, reason: null });
  assert.equal(nextBotJobLeaseGeneration(BOT_JOB_MAX_LEASE_GENERATION).valid, false);
  assert.equal(nextBotJobLeaseGeneration(-1).valid, false);
  assert.equal(nextBotJobLeaseGeneration(1.5).valid, false);
});
