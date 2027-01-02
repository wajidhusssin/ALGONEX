import test from 'node:test';
import assert from 'node:assert/strict';
import { assessBotSchedulerReadiness } from './botWorkerSchedulingReadiness.ts';

const base = {
  lifecycleState: 'CONFIGURED_DRAFT',
  workerEnabled: false,
  pauseRequested: false,
  heartbeatAt: null,
  pendingStagedJobs: 1,
  expiredStagedJobs: 0,
  executionEnabled: false,
  nowMs: 1_000_000
};

test('dormant worker is blocked and runtime stays disabled', () => {
  const result = assessBotSchedulerReadiness(base);
  assert.equal(result.status, 'DORMANT');
  assert.equal(result.eligible, false);
  assert.equal(result.schedulerEnabled, false);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.executionEnabled, false);
  assert.ok(result.blockers.includes('Worker runtime is disabled.'));
});

test('pause request takes precedence over dormant status', () => {
  const result = assessBotSchedulerReadiness({ ...base, workerEnabled: true, pauseRequested: true });
  assert.equal(result.status, 'PAUSED');
  assert.equal(result.eligible, false);
  assert.ok(result.blockers.includes('Worker is paused.'));
});

test('stale heartbeat blocks scheduler readiness', () => {
  const result = assessBotSchedulerReadiness({
    ...base, workerEnabled: true, heartbeatAt: new Date(1_000_000 - 120_000).toISOString()
  });
  assert.equal(result.status, 'STALE');
  assert.ok(result.blockers.some(reason => reason.includes('heartbeat')));
});

test('expired-only jobs and unapproved strategy remain blocked', () => {
  const result = assessBotSchedulerReadiness({ ...base, pendingStagedJobs: 0, expiredStagedJobs: 2 });
  assert.equal(result.eligible, false);
  assert.ok(result.blockers.includes('Only expired staged jobs exist.'));
  assert.ok(result.blockers.includes('Strategy has no approved execution snapshot.'));
});

test('invalid staged-job counts are explicit blockers rather than silently normalized', () => {
  for (const count of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const result = assessBotSchedulerReadiness({ ...base, pendingStagedJobs: count });
    assert.equal(result.eligible, false);
    assert.ok(result.blockers.includes('Staged job diagnostic counts are invalid and cannot be trusted.'));
    assert.equal(result.schedulerEnabled, false);
    assert.equal(result.executionEnabled, false);
  }
  const result = assessBotSchedulerReadiness({ ...base, expiredStagedJobs: -1 });
  assert.ok(result.blockers.includes('Staged job diagnostic counts are invalid and cannot be trusted.'));
});

test('even a healthy worker cannot dispatch staged jobs or execute orders', () => {
  const result = assessBotSchedulerReadiness({
    ...base, lifecycleState: 'APPROVED', workerEnabled: true,
    heartbeatAt: new Date(1_000_000).toISOString()
  });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.eligible, false);
  assert.ok(result.blockers.includes('Staged jobs are diagnostic records only and cannot be dispatched.'));
  assert.equal(result.schedulerEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('malformed scheduler readiness inputs fail closed without throwing', () => {
  for (const malformed of [null, undefined, [], 'scheduler', 7, true]) {
    const result = assessBotSchedulerReadiness(malformed);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.eligible, false);
    assert.ok(result.blockers.some(reason => reason.includes('Malformed scheduler readiness input')));
    assert.equal(result.schedulerEnabled, false);
    assert.equal(result.workerRuntimeEnabled, false);
    assert.equal(result.executionEnabled, false);
  }
});
