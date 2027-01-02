import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_JOB_OUTCOME_TABLE_SQL, BOT_JOB_OUTCOME_INDEX_SQL,
  BOT_JOB_OUTCOME_IMMUTABILITY_FUNCTION_SQL, BOT_JOB_OUTCOME_IMMUTABILITY_TRIGGER_SQL,
  validateBotJobOutcomeProposal, assessBotJobOutcomeIdempotency
} from './botWorkerJobOutcomes.ts';

const fence = {
  ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'bot_1', jobId: 'job_1',
  expectedOwnerId: 'owner_1', expectedStrategyId: 'strategy_1', expectedBotId: 'bot_1', expectedJobId: 'job_1',
  recordState: 'STAGED', workerRuntimeEnabled: false, executionEnabled: false,
  leaseOwnerId: 'worker_1', workerId: 'worker_1', leaseTokenHash: 'a'.repeat(64), presentedTokenHash: 'a'.repeat(64),
  leaseGeneration: 4, expectedLeaseGeneration: 4, leaseExpiresAt: '2027-01-02T12:05:00.000Z',
  nowMs: Date.parse('2027-01-02T12:04:00.000Z')
};
const input = {
  fence, attemptCount: 2, currentAttemptCount: 2, leaseStartedAt: '2027-01-02T12:00:00.000Z',
  completedAt: '2027-01-02T12:03:00.000Z', idempotencyKey: 'outcome_123',
  outcomeStatus: 'SUCCEEDED', resultCode: 'COMPLETED', resultDigest: 'b'.repeat(64)
};

test('durable outcomes are owner-scoped, generation-unique, bounded and append-only', () => {
  assert.match(BOT_JOB_OUTCOME_TABLE_SQL, /PRIMARY KEY \(user_id, job_id, lease_generation\)/);
  assert.match(BOT_JOB_OUTCOME_TABLE_SQL, /UNIQUE \(user_id, outcome_idempotency_key\)/);
  assert.match(BOT_JOB_OUTCOME_TABLE_SQL, /ON DELETE RESTRICT/);
  assert.match(BOT_JOB_OUTCOME_TABLE_SQL, /result_digest ~ '\^\[a-f0-9\]\{64\}\$'/);
  assert.match(BOT_JOB_OUTCOME_TABLE_SQL, /attempt_count BETWEEN 1 AND 3/);
  assert.ok(BOT_JOB_OUTCOME_TABLE_SQL.includes("CHECK (outcome_idempotency_key ~ '^[A-Za-z0-9_-]{1,128}$')"));
  assert.match(BOT_JOB_OUTCOME_TABLE_SQL, /outcome_status IN \('SUCCEEDED','FAILED'\)/);
  assert.match(BOT_JOB_OUTCOME_INDEX_SQL, /user_id, completed_at DESC/);
  assert.match(BOT_JOB_OUTCOME_IMMUTABILITY_FUNCTION_SQL, /Bot job outcomes are append-only/);
  assert.match(BOT_JOB_OUTCOME_IMMUTABILITY_TRIGGER_SQL, /BEFORE UPDATE OR DELETE/);
});

test('creates a prospective success outcome under the current fence without persisting it', () => {
  const result = validateBotJobOutcomeProposal(input);
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.proposal.leaseGeneration, 4);
    assert.equal(result.proposal.attemptCount, 2);
    assert.equal(result.proposal.persistenceEnabled, false);
    assert.equal(result.proposal.completionApplied, false);
    assert.equal(result.proposal.workerRuntimeEnabled, false);
    assert.equal(result.proposal.executionEnabled, false);
  }
});

test('rejects stale fences, bad timestamps, invalid codes and malformed digests', () => {
  const variants = [
    { fence: { ...fence, expectedLeaseGeneration: 3 } },
    { attemptCount: 4 },
    { currentAttemptCount: 1 },
    { completedAt: '2027-01-02T12:06:00.000Z' },
    { completedAt: '2027-01-02T12:04:01.000Z' },
    { completedAt: '2027-01-02T12:03:00Z' },
    { idempotencyKey: 'contains spaces' },
    { outcomeStatus: 'SUCCEEDED', resultCode: 'TIMEOUT' },
    { outcomeStatus: 'FAILED', resultCode: 'COMPLETED' },
    { resultCode: 'UNRECOGNIZED' },
    { resultDigest: 'not-a-digest' }
  ];
  for (const variant of variants) {
    assert.equal(validateBotJobOutcomeProposal({ ...input, ...variant }).valid, false);
  }
});

test('classifies exact duplicate outcome requests as idempotent replays and changed requests as conflicts', () => {
  const result = validateBotJobOutcomeProposal(input);
  assert.equal(result.valid, true);
  if (!result.valid) return;
  const identity = result.proposal;
  assert.equal(assessBotJobOutcomeIdempotency(null, identity).state, 'NEW');
  assert.equal(assessBotJobOutcomeIdempotency(identity, identity).state, 'REPLAY');
  assert.equal(assessBotJobOutcomeIdempotency(identity, { ...identity, resultDigest: 'c'.repeat(64) }).state, 'CONFLICT');
  assert.equal(assessBotJobOutcomeIdempotency(identity, { ...identity, leaseGeneration: 5 }).state, 'CONFLICT');
  assert.equal(assessBotJobOutcomeIdempotency(identity, { ...identity, idempotencyKey: 'other_key' }).state, 'CONFLICT');
  assert.equal(assessBotJobOutcomeIdempotency(identity, identity).writePerformed, false);
});
/);
  assert.match(BOT_JOB_OUTCOME_TABLE_SQL, /completed_at <= recorded_at/);
  assert.match(BOT_JOB_OUTCOME_TABLE_SQL, /outcome_status IN \('SUCCEEDED','FAILED'\)/);
  assert.match(BOT_JOB_OUTCOME_INDEX_SQL, /user_id, completed_at DESC/);
  assert.match(BOT_JOB_OUTCOME_IMMUTABILITY_FUNCTION_SQL, /Bot job outcomes are append-only/);
  assert.match(BOT_JOB_OUTCOME_IMMUTABILITY_TRIGGER_SQL, /BEFORE UPDATE OR DELETE/);
});

test('creates a prospective success outcome under the current fence without persisting it', () => {
  const result = validateBotJobOutcomeProposal(input);
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.proposal.leaseGeneration, 4);
    assert.equal(result.proposal.attemptCount, 2);
    assert.equal(result.proposal.persistenceEnabled, false);
    assert.equal(result.proposal.completionApplied, false);
    assert.equal(result.proposal.workerRuntimeEnabled, false);
    assert.equal(result.proposal.executionEnabled, false);
  }
});

test('rejects stale fences, bad timestamps, invalid codes and malformed digests', () => {
  const variants = [
    { fence: { ...fence, expectedLeaseGeneration: 3 } },
    { attemptCount: 4 },
    { currentAttemptCount: 1 },
    { completedAt: '2027-01-02T12:06:00.000Z' },
    { completedAt: '2027-01-02T12:04:01.000Z' },
    { completedAt: '2027-01-02T12:03:00Z' },
    { idempotencyKey: 'contains spaces' },
    { outcomeStatus: 'SUCCEEDED', resultCode: 'TIMEOUT' },
    { outcomeStatus: 'FAILED', resultCode: 'COMPLETED' },
    { resultCode: 'UNRECOGNIZED' },
    { resultDigest: 'not-a-digest' }
  ];
  for (const variant of variants) {
    assert.equal(validateBotJobOutcomeProposal({ ...input, ...variant }).valid, false);
  }
});

test('classifies exact duplicate outcome requests as idempotent replays and changed requests as conflicts', () => {
  const result = validateBotJobOutcomeProposal(input);
  assert.equal(result.valid, true);
  if (!result.valid) return;
  const identity = result.proposal;
  assert.equal(assessBotJobOutcomeIdempotency(null, identity).state, 'NEW');
  assert.equal(assessBotJobOutcomeIdempotency(identity, identity).state, 'REPLAY');
  assert.equal(assessBotJobOutcomeIdempotency(identity, { ...identity, resultDigest: 'c'.repeat(64) }).state, 'CONFLICT');
  assert.equal(assessBotJobOutcomeIdempotency(identity, { ...identity, leaseGeneration: 5 }).state, 'CONFLICT');
  assert.equal(assessBotJobOutcomeIdempotency(identity, { ...identity, idempotencyKey: 'other_key' }).state, 'CONFLICT');
  assert.equal(assessBotJobOutcomeIdempotency(identity, identity).writePerformed, false);
});
