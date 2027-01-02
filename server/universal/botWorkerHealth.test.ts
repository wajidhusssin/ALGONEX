import test from 'node:test';
import assert from 'node:assert/strict';
import { assessBotWorkerHealth } from './botWorkerHealth.ts';

test('disabled worker is dormant even when a heartbeat is present', () => {
  const result = assessBotWorkerHealth({ workerEnabled: false, heartbeatAt: '2027-01-01T00:00:00Z', nowMs: Date.parse('2027-01-01T00:00:10Z') });
  assert.equal(result.state, 'DORMANT');
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.canRestart, false);
  assert.equal(result.canExecuteOrders, false);
});

test('enabled worker with a fresh heartbeat is reported healthy (assessment only)', () => {
  const result = assessBotWorkerHealth({ workerEnabled: true, heartbeatAt: '2027-01-01T00:00:09.000Z', nowMs: Date.parse('2027-01-01T00:00:10.000Z') });
  assert.equal(result.state, 'HEALTHY');
  assert.equal(result.heartbeatAgeMs, 1000);
  assert.equal(result.workerRuntimeEnabled, false);
});

test('missing or stale heartbeat fails closed', () => {
  assert.equal(assessBotWorkerHealth({ workerEnabled: true, nowMs: 1000 }).state, 'STALE');
  assert.equal(assessBotWorkerHealth({ workerEnabled: true, heartbeatAt: '2027-01-01T00:00:00.000Z', nowMs: Date.parse('2027-01-01T00:02:00.000Z') }).state, 'STALE');
});

test('pause request takes precedence over heartbeat health', () => {
  const result = assessBotWorkerHealth({ workerEnabled: true, pauseRequested: true, heartbeatAt: '2027-01-01T00:00:09.000Z', nowMs: Date.parse('2027-01-01T00:00:10.000Z') });
  assert.equal(result.state, 'PAUSED');
});

test('future and invalid heartbeats are stale', () => {
  assert.equal(assessBotWorkerHealth({ workerEnabled: true, heartbeatAt: 'invalid', nowMs: 1000 }).state, 'STALE');
  assert.equal(assessBotWorkerHealth({ workerEnabled: true, heartbeatAt: '1970-01-01T00:00:02Z', nowMs: 1000 }).state, 'STALE');
});

test('heartbeat strings must be canonical UTC instants, not date-only or offset-local values', () => {
  for (const heartbeatAt of [
    '2027-01-01',
    '2027-01-01T00:00:09Z',
    '2027-01-01T00:00:09.000+00:00',
    '2027-01-01T01:00:09.000+01:00',
    '2027-02-30T00:00:09.000Z'
  ]) {
    assert.equal(assessBotWorkerHealth({
      workerEnabled: true, heartbeatAt, nowMs: Date.parse('2027-01-01T00:00:10.000Z')
    }).state, 'STALE');
  }
  assert.equal(assessBotWorkerHealth({
    workerEnabled: true, heartbeatAt: '2027-01-01T00:00:09.000Z',
    nowMs: Date.parse('2027-01-01T00:00:10.000Z')
  }).state, 'HEALTHY');
});

test('invalid worker health clocks and stale timeouts fail closed', () => {
  const heartbeatAt = '2027-01-01T00:00:09.000Z';
  for (const nowMs of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(assessBotWorkerHealth({ workerEnabled: true, heartbeatAt, nowMs }).state, 'STALE');
  }
  for (const staleAfterMs of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(assessBotWorkerHealth({
      workerEnabled: true, heartbeatAt, nowMs: Date.parse('2027-01-01T00:00:10.000Z'), staleAfterMs
    }).state, 'STALE');
  }
  assert.equal(assessBotWorkerHealth({
    workerEnabled: true, heartbeatAt, nowMs: Date.parse('2027-01-01T00:00:10.000Z')
  }).state, 'HEALTHY');
});

test('malformed worker health inputs fail closed without throwing', () => {
  for (const malformed of [null, undefined, [], 'worker', 7, true]) {
    const result = assessBotWorkerHealth(malformed);
    assert.equal(result.state, 'DORMANT');
    assert.equal(result.workerRuntimeEnabled, false);
    assert.equal(result.canRestart, false);
    assert.equal(result.canExecuteOrders, false);
  }
});
