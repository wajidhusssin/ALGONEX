import test from 'node:test';
import assert from 'node:assert/strict';
import { createApprovedStrategySnapshot, hashStrategyDefinition } from './approvedStrategySnapshot.ts';

const strategy = { id: 'strat-1', name: 'Breakout', instrument: 'EURUSD', rules: { riskPercent: 1 } };
const valid = {
  strategy, ownerUserId: 'owner-123', approvedByOwner: true,
  approvedAtUtc: '2027-01-01T12:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED'
};

test('creates deterministic content-addressed snapshot only after explicit owner approval', () => {
  const first = createApprovedStrategySnapshot(valid);
  const second = createApprovedStrategySnapshot({ ...valid, strategy: { rules: strategy.rules, instrument: 'EURUSD', name: 'Breakout', id: 'strat-1' } });
  assert.equal(first.ready, true);
  assert.equal(second.ready, true);
  if (first.ready && second.ready) {
    assert.equal(first.snapshot.contentHash, second.snapshot.contentHash);
    assert.equal(first.snapshot.snapshotId, first.snapshot.contentHash);
    assert.equal(first.snapshot.eligibleForBacktest, false);
    assert.equal(first.snapshot.executionEnabled, false);
  }
});

test('rejects missing owner approval, non-owner identity, or incomplete strategy', () => {
  assert.equal(createApprovedStrategySnapshot({ ...valid, approvedByOwner: false }).ready, false);
  assert.equal(createApprovedStrategySnapshot({ ...valid, ownerUserId: ' ' }).ready, false);
  assert.equal(createApprovedStrategySnapshot({ ...valid, readinessStatus: 'INCOMPLETE' }).ready, false);
});

test('rejects invalid non-UTC approval timestamp and malformed strategy', () => {
  assert.equal(createApprovedStrategySnapshot({ ...valid, approvedAtUtc: 'not-a-date' }).ready, false);
  assert.equal(createApprovedStrategySnapshot({ ...valid, strategy: null }).ready, false);
});

test('requires canonical UTC approval time and persisted strategy identity', () => {
  for (const approvedAtUtc of [
    '2027-01-01',
    '2027-01-01T12:00:00Z',
    '2027-01-01T07:00:00.000-05:00',
    '2027-02-30T12:00:00.000Z'
  ]) {
    assert.equal(createApprovedStrategySnapshot({ ...valid, approvedAtUtc }).ready, false);
  }
  assert.equal(createApprovedStrategySnapshot({ ...valid, approvedAtUtc: 123 as unknown as string }).ready, false);
  assert.equal(createApprovedStrategySnapshot({ ...valid, strategy: { name: 'Missing ID' } }).ready, false);
  assert.equal(createApprovedStrategySnapshot({ ...valid, strategy: { id: 'strategy-1', name: ' ' } }).ready, false);
});

test('snapshot content is detached from the caller mutable strategy object', () => {
  const source = structuredClone(strategy);
  const result = createApprovedStrategySnapshot({ ...valid, strategy: source });
  source.name = 'Mutated after approval';
  assert.equal(result.ready && result.snapshot.strategyName, 'Breakout');
});


import { verifyApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';

test('verifies persisted snapshot content and approval integrity', () => {
  const result = createApprovedStrategySnapshot(valid);
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(verifyApprovedStrategySnapshot(result.snapshot).valid, true);
});

test('detects changed strategy content, approval identity and unsafe capability flags', () => {
  const result = createApprovedStrategySnapshot(valid);
  assert.equal(result.ready, true);
  if (!result.ready) return;
  const altered = structuredClone(result.snapshot);
  altered.strategy.name = 'Tampered';
  assert.equal(verifyApprovedStrategySnapshot(altered).valid, false);
  const wrongOwner = structuredClone(result.snapshot);
  wrongOwner.approval.ownerUserId = '';
  assert.equal(verifyApprovedStrategySnapshot(wrongOwner).valid, false);
  const enabled = structuredClone(result.snapshot);
  enabled.executionEnabled = true;
  assert.equal(verifyApprovedStrategySnapshot(enabled).valid, false);
});


test('detects tampering with approval timestamp and rejects snapshots bound to another owner', () => {
  const result = createApprovedStrategySnapshot(valid);
  assert.equal(result.ready, true);
  if (!result.ready) return;
  const alteredApproval = structuredClone(result.snapshot);
  alteredApproval.approval.approvedAtUtc = '2027-01-01T13:00:00.000Z';
  assert.equal(verifyApprovedStrategySnapshot(alteredApproval, 'owner-123').valid, false);
  assert.equal(verifyApprovedStrategySnapshot(result.snapshot, 'different-owner').valid, false);
  assert.equal(verifyApprovedStrategySnapshot(result.snapshot, 'owner-123').valid, true);
});

test('rejects a self-consistent snapshot whose strategy identity is missing or blank', () => {
  const result = createApprovedStrategySnapshot(valid);
  assert.equal(result.ready, true);
  if (!result.ready) return;
  for (const field of ['id', 'name'] as const) {
    const altered = structuredClone(result.snapshot);
    altered.strategy[field] = ' ';
    const hash = hashStrategyDefinition(altered.strategy);
    altered.contentHash = hash;
    altered.snapshotId = hash;
    altered.strategyId = altered.strategy.id;
    altered.strategyName = altered.strategy.name;
    assert.equal(verifyApprovedStrategySnapshot(altered).valid, false);
  }
});

test('strategy version hash is stable across object key order and changes when a rule changes', () => {
  const first = hashStrategyDefinition({ id: 's1', rules: { entry: 'breakout', risk: 1 } });
  const reordered = hashStrategyDefinition({ rules: { risk: 1, entry: 'breakout' }, id: 's1' });
  const changed = hashStrategyDefinition({ id: 's1', rules: { entry: 'breakout', risk: 2 } });
  assert.equal(first, reordered);
  assert.notEqual(first, changed);
});


test('rejects a valid snapshot when it is requested under another strategy ID', () => {
  const result = createApprovedStrategySnapshot(valid);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(verifyApprovedStrategySnapshot(result.snapshot, 'owner-123', 'strat-1').valid, true);
    assert.equal(verifyApprovedStrategySnapshot(result.snapshot, 'owner-123', 'another-strategy').valid, false);
  }
});


test('rejects sparse arrays and non-JSON-safe strategy values without throwing', () => {
  const sparseRules: unknown[] = [];
  sparseRules.length = 2;
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  const invalidStrategies = [
    { ...strategy, rules: sparseRules },
    { ...strategy, rules: { value: Number.NaN } },
    { ...strategy, rules: { value: Number.POSITIVE_INFINITY } },
    { ...strategy, rules: { value: undefined } },
    { ...strategy, rules: { value: 1n } },
    { ...strategy, rules: circular },
    { ...strategy, rules: { value: new Date('2027-01-01T00:00:00.000Z') } }
  ];
  for (const invalidStrategy of invalidStrategies) {
    const result = createApprovedStrategySnapshot({ ...valid, strategy: invalidStrategy });
    assert.equal(result.ready, false);
    assert.equal(result.snapshot, null);
  }
});

test('hashing rejects sparse arrays and circular or non-finite values', () => {
  const sparse: unknown[] = [];
  sparse.length = 1;
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  for (const invalid of [sparse, circular, { value: Number.NaN }, { value: undefined }]) {
    assert.throws(() => hashStrategyDefinition(invalid));
  }
});

test('preserves dense JSON arrays and null values in strategy hashes', () => {
  const withNull = hashStrategyDefinition({ id: 's1', rules: [null, 1] });
  const withValue = hashStrategyDefinition({ id: 's1', rules: [1, null] });
  assert.notEqual(withNull, withValue);
});


test('rejects malformed approval request containers without throwing', () => {
  for (const malformed of [null, undefined, [], 'approval', 42]) {
    const result = createApprovedStrategySnapshot(malformed as never);
    assert.equal(result.ready, false);
    assert.equal(result.snapshot, null);
  }
});
