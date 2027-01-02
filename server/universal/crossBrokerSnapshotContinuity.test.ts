import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCrossBrokerSnapshotContinuity } from './crossBrokerSnapshotContinuity.ts';

const nowMs = Date.parse('2027-01-03T10:02:00.000Z');
const base = {
  initial: {
    ownerUserId: 'owner-1', portfolioRef: 'primary', mappingUpdatedAt: '2027-01-03T10:00:00.000Z',
    strategyUpdatedAt: '2027-01-03T10:01:00.000Z', ctraderConnectionCreatedAt: '2027-01-03T09:00:00.000Z',
    ctraderTokenUpdatedAt: '2027-01-03T09:30:00.000Z', ctraderTokenExpiresAt: '2027-01-03T11:00:00.000Z',
    mt5InventoryIdentity: 'inventory-a'
  },
  current: {
    ownerUserId: 'owner-1', portfolioRef: 'primary', mappingUpdatedAt: '2027-01-03T10:00:00.000Z',
    strategyUpdatedAt: '2027-01-03T10:01:00.000Z', ctraderConnectionCreatedAt: '2027-01-03T09:00:00.000Z',
    ctraderTokenUpdatedAt: '2027-01-03T09:30:00.000Z', ctraderTokenExpiresAt: '2027-01-03T11:00:00.000Z',
    mt5InventoryIdentity: 'inventory-a'
  },
  nowMs
};

test('accepts an unchanged active owner-scoped cross-broker assessment snapshot', () => {
  assert.equal(assessCrossBrokerSnapshotContinuity(base).ready, true);
});

for (const key of ['ownerUserId', 'portfolioRef', 'mappingUpdatedAt', 'strategyUpdatedAt', 'ctraderConnectionCreatedAt', 'ctraderTokenUpdatedAt', 'ctraderTokenExpiresAt', 'mt5InventoryIdentity'] as const) {
  test('rejects snapshot changes to ' + key, () => {
    const current = { ...base.current, [key]: 'changed' };
    const result = assessCrossBrokerSnapshotContinuity({ ...base, current });
    assert.equal(result.ready, false);
  });
}

test('rejects an OAuth token that expires while the assessment is in flight', () => {
  const current = { ...base.current, ctraderTokenExpiresAt: '2027-01-03T10:01:59.000Z' };
  assert.equal(assessCrossBrokerSnapshotContinuity({ ...base, current }).ready, false);
});

test('rejects an already expired OAuth token', () => {
  const initial = { ...base.initial, ctraderTokenExpiresAt: '2027-01-03T10:01:59.000Z' };
  const current = { ...base.current, ctraderTokenExpiresAt: '2027-01-03T10:01:59.000Z' };
  assert.equal(assessCrossBrokerSnapshotContinuity({ ...base, initial, current }).ready, false);
});

test('rejects missing or malformed OAuth expiry evidence', () => {
  const current = { ...base.current, ctraderTokenExpiresAt: 'not-a-date' };
  assert.equal(assessCrossBrokerSnapshotContinuity({ ...base, current }).ready, false);
});

test('fails closed when snapshot identity is missing', () => {
  const current = { ...base.current, mt5InventoryIdentity: '' };
  assert.equal(assessCrossBrokerSnapshotContinuity({ ...base, current }).ready, false);
});
