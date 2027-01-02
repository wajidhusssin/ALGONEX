import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCrossBrokerInventoryFreshness } from './crossBrokerInventoryFreshness.ts';

const nowMs = Date.parse('2027-01-03T12:00:00.000Z');

test('accepts fresh coherent mixed ISO and epoch broker observations', () => {
  const result = assessCrossBrokerInventoryFreshness({
    observations: ['2027-01-03T11:59:58.000Z', nowMs - 1000],
    nowMs
  });
  assert.equal(result.ready, true);
  assert.equal(result.observedCount, 2);
  assert.equal(result.snapshotSkewMs, 1000);
});

test('rejects stale, future, malformed and overly skewed observations', () => {
  assert.equal(assessCrossBrokerInventoryFreshness({ observations: [nowMs - 15_001], nowMs }).ready, false);
  assert.equal(assessCrossBrokerInventoryFreshness({ observations: [nowMs + 1], nowMs }).ready, false);
  assert.equal(assessCrossBrokerInventoryFreshness({ observations: ['not-a-time'], nowMs }).ready, false);
  assert.equal(assessCrossBrokerInventoryFreshness({ observations: [nowMs - 5000, nowMs], nowMs }).ready, true);
  assert.equal(assessCrossBrokerInventoryFreshness({ observations: [nowMs - 5001, nowMs], nowMs }).ready, false);
});

test('rejects empty, oversized and invalid freshness inputs', () => {
  assert.equal(assessCrossBrokerInventoryFreshness({ observations: [], nowMs }).ready, false);
  assert.equal(assessCrossBrokerInventoryFreshness({ observations: Array(5001).fill(nowMs), nowMs }).ready, false);
  assert.equal(assessCrossBrokerInventoryFreshness({ observations: [nowMs], nowMs: 0 }).ready, false);
});
