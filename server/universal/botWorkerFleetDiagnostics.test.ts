import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseBotWorkerFleet } from './botWorkerFleetDiagnostics.ts';

const nowMs = Date.parse('2027-01-02T12:00:00.000Z');
const staged = {
  job_id: 'job-1', job_kind: 'REFRESH_MARKET_DATA', record_state: 'STAGED', worker_runtime_enabled: false, execution_enabled: false,
  created_at: '2027-01-02T11:59:00.000Z', expires_at: '2027-01-02T12:10:00.000Z',
  user_id: 'owner-1', strategy_id: 'strategy-1', bot_id: 'ALG-BOT-strategy-1', payload: { task: 'read-only' }
};
const bot = {
  owner_id: 'owner-1', strategy_id: 'strategy-1', bot_id: 'ALG-BOT-strategy-1',
  worker_enabled: true, pause_requested: false,
  heartbeat_at: '2027-01-02T11:59:59.000Z', jobs: [staged]
};

test('aggregates owner-scoped worker health and staged jobs without enabling runtime', () => {
  const result = diagnoseBotWorkerFleet({ ownerId: 'owner-1', records: [bot], nowMs });
  assert.equal(result.status, 'OBSERVABLE');
  assert.equal(result.healthyWorkers, 1);
  assert.equal(result.pendingStagedJobs, 1);
  assert.equal(result.invalidJobs, 0);
  assert.equal(result.schedulerEnabled, false);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('rejects cross-owner, cross-strategy and cross-bot job records', () => {
  for (const changed of [
    { user_id: 'owner-2' }, { strategy_id: 'strategy-2' }, { bot_id: 'ALG-BOT-other' }
  ]) {
    const result = diagnoseBotWorkerFleet({
      ownerId: 'owner-1', records: [{ ...bot, jobs: [{ ...staged, ...changed }] }], nowMs
    });
    assert.equal(result.invalidJobs, 1);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.executionEnabled, false);
  }
});

test('blocks duplicate identities and invalid parent owner bindings', () => {
  const result = diagnoseBotWorkerFleet({
    ownerId: 'owner-1', records: [bot, bot, { ...bot, owner_id: 'owner-2' }], nowMs
  });
  assert.equal(result.totalBots, 3);
  assert.ok(result.blockers.some(reason => reason.includes('Duplicate bot identity')));
  assert.ok(result.blockers.some(reason => reason.includes('owner or strategy identity')));
});

test('counts dormant, paused, stale and expired job states explicitly', () => {
  const result = diagnoseBotWorkerFleet({
    ownerId: 'owner-1',
    records: [
      { ...bot, worker_enabled: false, jobs: [{ ...staged, expires_at: '2027-01-02T11:59:30.000Z' }] },
      { ...bot, strategy_id: 'strategy-2', bot_id: 'ALG-BOT-strategy-2', worker_enabled: true, pause_requested: true, jobs: [] },
      { ...bot, strategy_id: 'strategy-3', bot_id: 'ALG-BOT-strategy-3', worker_enabled: true, heartbeat_at: '2027-01-02T11:58:00.000Z', jobs: [] }
    ], nowMs
  });
  assert.equal(result.dormantWorkers, 1);
  assert.equal(result.pausedWorkers, 1);
  assert.equal(result.staleWorkers, 1);
  assert.equal(result.expiredStagedJobs, 1);
  assert.equal(result.status, 'BLOCKED');
});

test('fails closed on malformed pages, clocks, owner scopes and oversized pages', () => {
  for (const input of [
    { ownerId: 'owner-1', records: {} },
    { ownerId: 'owner-1', records: [null] },
    { ownerId: 'owner-1', records: Array(1) },
    { ownerId: '', records: [] },
    { ownerId: 'owner-1', records: [], nowMs: 0 },
    { ownerId: 'owner-1', records: [], maxBots: 0 },
    { ownerId: 'owner-1', records: [], maxJobsPerBot: 5001 },
    { ownerId: 'owner-1', records: Array.from({ length: 3 }, (_, i) => ({ ...bot, strategy_id: 's' + i, bot_id: 'ALG-BOT-s' + i })), maxBots: 2 }
  ]) {
    const result = diagnoseBotWorkerFleet({ nowMs, ...input } as any);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.schedulerEnabled, false);
    assert.equal(result.workerRuntimeEnabled, false);
    assert.equal(result.executionEnabled, false);
  }
});

test('rejects sparse staged-job pages instead of silently skipping records', () => {
  const sparseJobs = Array(1);
  const result = diagnoseBotWorkerFleet({ ownerId: 'owner-1', records: [{ ...bot, jobs: sparseJobs }], nowMs });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.invalidJobs, 0);
  assert.ok(result.bots[0].blockers.some(reason => reason.includes('page bound')));
});

test('bounds per-bot job pages and keeps diagnostic results read-only', () => {
  const result = diagnoseBotWorkerFleet({
    ownerId: 'owner-1', records: [{ ...bot, jobs: [staged, staged] }], nowMs, maxJobsPerBot: 1
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.bots[0].blockers.some(reason => reason.includes('page bound')));
  assert.equal(result.bots[0].pendingStagedJobs, 0);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.executionEnabled, false);
});


test('counts cancelled jobs separately from pending, expired and invalid records', () => {
  const cancelled = {
    ...staged, job_id: 'job-cancelled', record_state: 'CANCELLED',
    cancelled_at: '2027-01-02T11:59:30.000Z'
  };
  const result = diagnoseBotWorkerFleet({
    ownerId: 'owner-1',
    records: [{ ...bot, jobs: [staged, cancelled, { ...staged, job_id: 'job-expired', expires_at: '2027-01-02T11:59:30.000Z' }] }],
    nowMs
  });
  assert.equal(result.pendingStagedJobs, 1);
  assert.equal(result.cancelledStagedJobs, 1);
  assert.equal(result.expiredStagedJobs, 1);
  assert.equal(result.invalidJobs, 0);
});


test('aggregates active and expired worker leases without enabling recovery or dispatch', () => {
  const result = diagnoseBotWorkerFleet({
    ownerId: 'owner-1',
    records: [{
      ...bot,
      jobs: [
        { ...staged, lease_owner_id: 'worker_1', lease_token_hash: 'a'.repeat(64), lease_started_at: '2027-01-02T11:59:30.000Z', lease_expires_at: '2027-01-02T12:04:00.000Z', attempt_count: 0, max_attempts: 3, lease_generation: 1 },
        { ...staged, job_id: 'job-expired-lease', lease_owner_id: 'worker_1', lease_token_hash: 'b'.repeat(64), lease_started_at: '2027-01-02T11:59:00.000Z', lease_expires_at: '2027-01-02T11:59:30.000Z', attempt_count: 1, max_attempts: 3, lease_generation: 2 }
      ]
    }],
    nowMs
  });
  assert.equal(result.activeLeases, 1);
  assert.equal(result.expiredLeases, 1);
  assert.equal(result.recoverableLeases, 1);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.executionEnabled, false);
});
