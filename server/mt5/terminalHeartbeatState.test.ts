import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTerminalHeartbeatState } from './terminalHeartbeatState.ts';

const now = Date.parse('2027-01-02T12:00:00.000Z');

test('connected terminal becomes degraded after the heartbeat threshold', () => {
  assert.equal(assessTerminalHeartbeatState(
    'CONNECTED', new Date(now - 35_001).toISOString(), now, 35_000
  ), 'DEGRADED');
});

test('degraded terminal continues aging and becomes disconnected', () => {
  assert.equal(assessTerminalHeartbeatState(
    'DEGRADED', new Date(now - 70_001).toISOString(), now, 35_000
  ), 'DISCONNECTED');
});

test('fresh heartbeat does not incorrectly promote a degraded terminal', () => {
  assert.equal(assessTerminalHeartbeatState(
    'DEGRADED', new Date(now - 1_000).toISOString(), now, 35_000
  ), 'DEGRADED');
});

test('invalid, non-canonical, and future heartbeat timestamps fail closed', () => {
  for (const timestamp of [
    null,
    '',
    'not-a-date',
    '2027-01-02T11:59:59Z',
    '2027-01-02T12:00:01.000Z'
  ]) {
    assert.equal(assessTerminalHeartbeatState('CONNECTED', timestamp, now, 35_000), 'DISCONNECTED');
  }
});

test('disconnected terminal remains disconnected', () => {
  assert.equal(assessTerminalHeartbeatState(
    'DISCONNECTED', new Date(now).toISOString(), now, 35_000
  ), 'DISCONNECTED');
});

test('invalid clocks and stale thresholds fail closed', () => {
  for (const clock of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 1.5]) {
    assert.equal(assessTerminalHeartbeatState('CONNECTED', new Date(now).toISOString(), clock), 'DISCONNECTED');
  }
  for (const threshold of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 1.5]) {
    assert.equal(assessTerminalHeartbeatState('CONNECTED', new Date(now).toISOString(), now, threshold), 'DISCONNECTED');
  }
});
