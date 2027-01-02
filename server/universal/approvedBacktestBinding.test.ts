import test from 'node:test';
import assert from 'node:assert/strict';
import { createApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';
import { validateApprovedBacktestBinding } from './approvedBacktestBinding.ts';

const ownerUserId = 'owner-1';
const strategy = { id: 'strategy-1', name: 'Test', rules: { risk: 1 } };
const approved = createApprovedStrategySnapshot({
  strategy, ownerUserId, approvedByOwner: true,
  approvedAtUtc: '2027-01-01T12:00:00.000Z',
  readinessStatus: 'RULES_REVIEW_REQUIRED'
});
if (!approved.snapshot) throw new Error('test snapshot fixture failed');
const base = {
  ownerUserId, strategyId: 'strategy-1',
  snapshotId: approved.snapshot.snapshotId,
  snapshot: approved.snapshot, currentStrategy: strategy
};

test('accepts exact owner-approved snapshot bound to current strategy version', () => {
  const result = validateApprovedBacktestBinding(base);
  assert.equal(result.ready, true);
  assert.equal(result.binding?.snapshotId, approved.snapshot?.snapshotId);
  assert.equal(result.backtestingEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('rejects a different requested snapshot ID', () => {
  const result = validateApprovedBacktestBinding({ ...base, snapshotId: 'a'.repeat(64) });
  assert.equal(result.ready, false);
  assert.match(result.errors.join(' '), /does not match/);
});

test('rejects a snapshot owned by another user', () => {
  const result = validateApprovedBacktestBinding({ ...base, ownerUserId: 'other-owner' });
  assert.equal(result.ready, false);
  assert.match(result.errors.join(' '), /integrity failed/);
});

test('rejects a snapshot from an older saved strategy version', () => {
  const result = validateApprovedBacktestBinding({ ...base, currentStrategy: { ...strategy, rules: { risk: 2 } } });
  assert.equal(result.ready, false);
  assert.match(result.errors.join(' '), /older saved strategy version/);
});

test('rejects strategy identity mismatch and malformed snapshot IDs', () => {
  const wrongStrategy = validateApprovedBacktestBinding({ ...base, strategyId: 'other-strategy' });
  const malformedId = validateApprovedBacktestBinding({ ...base, snapshotId: 'not-a-hash' });
  assert.equal(wrongStrategy.ready, false);
  assert.equal(malformedId.ready, false);
});

test('rejects snapshot identity mismatch during integrity verification itself', () => {
  const mismatched = structuredClone(approved.snapshot);
  mismatched.strategyId = 'other-strategy';
  const result = validateApprovedBacktestBinding({ ...base, snapshot: mismatched });
  assert.equal(result.ready, false);
  assert.match(result.errors.join(' '), /integrity failed/);
});

test('fails closed for null, primitive and array request envelopes', () => {
  for (const input of [null, undefined, 7, 'invalid', [], true]) {
    const result = validateApprovedBacktestBinding(input);
    assert.equal(result.ready, false);
    assert.equal(result.binding, null);
    assert.equal(result.backtestingEnabled, false);
    assert.equal(result.executionEnabled, false);
  }
});

test('fails closed for malformed owner, strategy and snapshot identifiers without throwing', () => {
  for (const patch of [
    { ownerUserId: null },
    { ownerUserId: 7 },
    { strategyId: null },
    { strategyId: {} },
    { snapshotId: 7 },
    { snapshotId: null }
  ]) {
    const result = validateApprovedBacktestBinding({ ...base, ...patch } as never);
    assert.equal(result.ready, false);
    assert.equal(result.binding, null);
  }
});

test('fails closed for cyclic snapshot and current strategy objects', () => {
  const cyclicSnapshot: Record<string, unknown> = {};
  cyclicSnapshot.self = cyclicSnapshot;
  const badSnapshot = validateApprovedBacktestBinding({ ...base, snapshot: cyclicSnapshot });
  assert.equal(badSnapshot.ready, false);
  assert.equal(badSnapshot.binding, null);

  const cyclicStrategy: Record<string, unknown> = { id: strategy.id, name: strategy.name };
  cyclicStrategy.self = cyclicStrategy;
  const badStrategy = validateApprovedBacktestBinding({ ...base, currentStrategy: cyclicStrategy });
  assert.equal(badStrategy.ready, false);
  assert.equal(badStrategy.binding, null);
});
