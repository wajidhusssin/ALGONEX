import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCrossBrokerMappingSessionContinuity } from './crossBrokerMappingSessionContinuity.ts';

const base = {
  nowMs: Date.parse('2027-01-03T12:00:00.000Z'),
  verifiedMt5TerminalRegisteredAtUtc: '2027-01-03T10:00:00.000Z',
  currentMt5TerminalRegisteredAtUtc: '2027-01-03T10:00:00.000Z',
  verifiedCTraderConnectionCreatedAtUtc: '2027-01-03T10:05:00.000Z',
  currentCTraderConnectionCreatedAtUtc: '2027-01-03T10:05:00.000Z'
};

test('accepts unchanged MT5 and cTrader authentication sessions', () => {
  assert.equal(assessCrossBrokerMappingSessionContinuity(base).ready, true);
});

test('invalidates mappings after MT5 terminal re-pair or registration replacement', () => {
  const result = assessCrossBrokerMappingSessionContinuity({
    ...base, currentMt5TerminalRegisteredAtUtc: '2027-01-03T11:00:00.000Z'
  });
  assert.equal(result.ready, false);
  assert.match(result.reason, /MT5 terminal session changed/);
});

test('invalidates mappings after cTrader OAuth reconnect', () => {
  const result = assessCrossBrokerMappingSessionContinuity({
    ...base, currentCTraderConnectionCreatedAtUtc: '2027-01-03T11:05:00.000Z'
  });
  assert.equal(result.ready, false);
  assert.match(result.reason, /cTrader OAuth connection changed/);
});

test('fails closed for missing, malformed, noncanonical or future session identities', () => {
  assert.equal(assessCrossBrokerMappingSessionContinuity({
    ...base, verifiedMt5TerminalRegisteredAtUtc: null
  }).ready, false);
  assert.equal(assessCrossBrokerMappingSessionContinuity({
    ...base, currentCTraderConnectionCreatedAtUtc: 'not-a-date'
  }).ready, false);
  assert.equal(assessCrossBrokerMappingSessionContinuity({
    ...base, currentMt5TerminalRegisteredAtUtc: '2027-01-03'
  }).ready, false);
  assert.equal(assessCrossBrokerMappingSessionContinuity({
    ...base, currentMt5TerminalRegisteredAtUtc: '2027-01-03T12:00:01.000Z'
  }).ready, false);
});
