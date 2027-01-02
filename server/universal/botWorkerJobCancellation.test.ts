import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBotJobCancellation } from './botWorkerJobCancellation.ts';

const input = {
  ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1',
  jobId: 'job_1', recordState: 'STAGED', createdAt: '2027-01-02T11:58:00.000Z', workerRuntimeEnabled: false,
  executionEnabled: false, nowMs: Date.parse('2027-01-02T12:00:00.000Z')
};

test('cancels a staged job record without enabling workers or broker actions', () => {
  const result = validateBotJobCancellation(input);
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.cancellation.recordState, 'CANCELLED');
    assert.equal(result.cancellation.unchanged, false);
    assert.equal(result.cancellation.cancelledAtUtc, '2027-01-02T12:00:00.000Z');
    assert.equal(result.cancellation.workerRuntimeEnabled, false);
    assert.equal(result.cancellation.schedulerEnabled, false);
    assert.equal(result.cancellation.backtestingEnabled, false);
    assert.equal(result.cancellation.executionEnabled, false);
    assert.equal(result.cancellation.dispatchEnabled, false);
    assert.equal(result.cancellation.jobsClaimed, false);
    assert.equal(result.cancellation.brokerCommandsSent, false);
  }
});

test('makes repeated cancellation idempotent', () => {
  const result = validateBotJobCancellation({ ...input, recordState: 'CANCELLED', cancelledAt: '2027-01-02T11:59:00.000Z' });
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.cancellation.unchanged, true);
    assert.equal(result.cancellation.cancelledAtUtc, '2027-01-02T11:59:00.000Z');
  }
});

test('rejects invalid identities, unsupported states and enabled runtime gates', () => {
  for (const changed of [
    { ownerId: '../owner' }, { strategyId: '' }, { botId: 'bad id' }, { jobId: '../job' },
    { recordState: 'RUNNING' }, { workerRuntimeEnabled: true }, { executionEnabled: true },
    { workerRuntimeEnabled: null }, { nowMs: NaN }
  ]) assert.equal(validateBotJobCancellation({ ...input, ...changed }).valid, false);
});


test('rejects cancelled records with missing or future cancellation timestamps', () => {
  assert.equal(validateBotJobCancellation({ ...input, recordState: 'CANCELLED' }).valid, false);
  assert.equal(validateBotJobCancellation({ ...input, recordState: 'CANCELLED', cancelledAt: '2027-01-02T12:01:00.000Z' }).valid, false);
  assert.equal(validateBotJobCancellation({ ...input, cancelledAt: '2027-01-02T11:59:00.000Z' }).valid, false);
});

test('rejects a cancellation timestamp earlier than job creation', () => {
  assert.equal(validateBotJobCancellation({
    ...input, recordState: 'CANCELLED', createdAt: '2027-01-02T11:59:30.000Z',
    cancelledAt: '2027-01-02T11:59:00.000Z'
  }).valid, false);
});
