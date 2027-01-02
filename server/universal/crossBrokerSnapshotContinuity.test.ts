import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCrossBrokerSnapshotContinuity } from './crossBrokerSnapshotContinuity.ts';

const base = {
  initial: {
    ownerUserId: 'owner-1', portfolioRef: 'primary', mappingUpdatedAt: '2027-01-03T10:00:00.000Z',
    strategyUpdatedAt: '2027-01-03T10:01:00.000Z', ctraderConnectionCreatedAt: '2027-01-03T09:00:00.000Z',
    mt5InventoryIdentity: 'inventory-a'
  },
  current: {
    ownerUserId: 'owner-1', portfolioRef: 'primary', mappingUpdatedAt: '2027-01-03T10:00:00.000Z',
    strategyUpdatedAt: '2027-01-03T10:01:00.000Z', ctraderConnectionCreatedAt: '2027-01-03T09:00:00.000Z',
    mt5InventoryIdentity: 'inventory-a'
  }
};

test('accepts an unchanged owner-scoped cross-broker assessment snapshot', () => {
  assert.equal(assessCrossBrokerSnapshotContinuity(base).ready, true);
});

for (const key of ['ownerUserId', 'portfolioRef', 'mappingUpdatedAt', 'strategyUpdatedAt', 'ctraderConnectionCreatedAt', 'mt5InventoryIdentity'] as const) {
  test('rejects snapshot changes to ' + key, () => {
    const current = { ...base.current, [key]: 'changed' };
    const result = assessCrossBrokerSnapshotContinuity({ initial: base.initial, current });
    assert.equal(result.ready, false);
  });
}

test('fails closed when snapshot identity is missing', () => {
  const current = { ...base.current, mt5InventoryIdentity: '' };
  assert.equal(assessCrossBrokerSnapshotContinuity({ initial: base.initial, current }).ready, false);
});
