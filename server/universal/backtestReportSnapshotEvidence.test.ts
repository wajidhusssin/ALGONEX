import assert from 'node:assert/strict';
import test from 'node:test';
import { createApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';
import { verifyBacktestReportSnapshotEvidence } from './backtestReportSnapshotEvidence.ts';

function fixture() {
  const created = createApprovedStrategySnapshot({
    strategy: { id: 'strategy-1', name: 'Evidence fixture', rules: [{ field: 'rsi', operator: 'lt', value: 30 }] },
    ownerUserId: 'owner-1',
    approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z',
    readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  if (!created.ready) throw new Error(created.errors.join('; '));
  return created.snapshot;
}

test('verifies exact owner-approved snapshot evidence for a persisted report', () => {
  const snapshot = fixture();
  const result = verifyBacktestReportSnapshotEvidence({
    ownerId: 'owner-1', strategyId: 'strategy-1', snapshotId: snapshot.snapshotId,
    strategyContentHash: snapshot.contentHash, snapshot
  });
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.evidence.approvedByOwner, true);
    assert.equal(result.evidence.approvalHash, snapshot.approvalHash);
  }
});

test('rejects report evidence bound to a different strategy version', () => {
  const snapshot = fixture();
  const result = verifyBacktestReportSnapshotEvidence({
    ownerId: 'owner-1', strategyId: 'strategy-1', snapshotId: snapshot.snapshotId,
    strategyContentHash: 'a'.repeat(64), snapshot
  });
  assert.equal(result.valid, false);
});

test('rejects wrong owner and tampered snapshot payloads', () => {
  const snapshot = fixture();
  assert.equal(verifyBacktestReportSnapshotEvidence({
    ownerId: 'other-owner', strategyId: 'strategy-1', snapshotId: snapshot.snapshotId,
    strategyContentHash: snapshot.contentHash, snapshot
  }).valid, false);
  const tampered = { ...snapshot, strategy: { ...snapshot.strategy, name: 'Tampered' } };
  assert.equal(verifyBacktestReportSnapshotEvidence({
    ownerId: 'owner-1', strategyId: 'strategy-1', snapshotId: snapshot.snapshotId,
    strategyContentHash: snapshot.contentHash, snapshot: tampered
  }).valid, false);
});

test('rejects malformed evidence identifiers and hashes', () => {
  const snapshot = fixture();
  assert.equal(verifyBacktestReportSnapshotEvidence({
    ownerId: '', strategyId: 'strategy-1', snapshotId: snapshot.snapshotId,
    strategyContentHash: snapshot.contentHash, snapshot
  }).valid, false);
  assert.equal(verifyBacktestReportSnapshotEvidence({
    ownerId: 'owner-1', strategyId: 'strategy-1', snapshotId: 'invalid',
    strategyContentHash: snapshot.contentHash, snapshot
  }).valid, false);
});
