import assert from 'node:assert/strict';
import test from 'node:test';
import { createApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';
import { buildBacktestReportIntegrityRecord } from './backtestReportIntegrity.ts';
import { verifyBacktestReportDetailEvidence } from './backtestReportDetailEvidence.ts';

function fixture() {
  const snapshotResult = createApprovedStrategySnapshot({
    strategy: { id: 'strategy-1', name: 'Detail evidence fixture', rules: [{ field: 'rsi', operator: 'lt', value: 30 }] },
    ownerUserId: 'owner-1', approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  if (!snapshotResult.ready) throw new Error(snapshotResult.errors.join('; '));
  const snapshot = snapshotResult.snapshot;
  const report = {
    run_id: '12', user_id: 'owner-1', strategy_id: 'strategy-1',
    snapshot_id: snapshot.snapshotId, strategy_content_hash: snapshot.contentHash,
    result_payload: { metrics: { netProfit: 10 } },
    created_at: new Date('2027-01-02T10:00:00.000Z')
  };
  const record = buildBacktestReportIntegrityRecord({
    ownerId: 'owner-1', strategyId: 'strategy-1', runId: '12',
    snapshotId: snapshot.snapshotId, strategyContentHash: snapshot.contentHash,
    createdAtUtc: '2027-01-02T10:00:00.000Z', result: report.result_payload
  }, null);
  const ownerChainRows = [{
    chain_position: '1', run_id: '12', integrity_user_id: 'owner-1', integrity_strategy_id: 'strategy-1',
    previous_hash: null, report_hash: record.reportHash,
    report_user_id: 'owner-1', report_strategy_id: 'strategy-1',
    snapshot_id: snapshot.snapshotId, strategy_content_hash: snapshot.contentHash,
    result_payload: report.result_payload, created_at: report.created_at
  }];
  return { snapshot, report, ownerChainRows };
}

test('allows report detail only when owner chain and exact approved snapshot both verify', () => {
  const data = fixture();
  const result = verifyBacktestReportDetailEvidence({
    ownerId: 'owner-1', strategyId: 'strategy-1', report: data.report,
    ownerChainRows: data.ownerChainRows, missingOwnerReportCount: 0, approvedSnapshot: data.snapshot
  });
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.integrityCheckedOwnerChainRecords, 1);
    assert.equal(result.approvedSnapshot.approvalHash, data.snapshot.approvalHash);
  }
});

test('withholds detail when any owner report is missing an integrity ledger entry', () => {
  const data = fixture();
  const result = verifyBacktestReportDetailEvidence({
    ownerId: 'owner-1', strategyId: 'strategy-1', report: data.report,
    ownerChainRows: data.ownerChainRows, missingOwnerReportCount: 1, approvedSnapshot: data.snapshot
  });
  assert.equal(result.valid, false);
});

test('withholds detail when report payload has been tampered with', () => {
  const data = fixture();
  const tamperedRows = data.ownerChainRows.map(row => ({ ...row, result_payload: { metrics: { netProfit: 999 } } }));
  const result = verifyBacktestReportDetailEvidence({
    ownerId: 'owner-1', strategyId: 'strategy-1', report: data.report,
    ownerChainRows: tamperedRows, missingOwnerReportCount: 0, approvedSnapshot: data.snapshot
  });
  assert.equal(result.valid, false);
});

test('withholds detail when report points to a different approved strategy version or owner', () => {
  const data = fixture();
  assert.equal(verifyBacktestReportDetailEvidence({
    ownerId: 'owner-1', strategyId: 'strategy-1',
    report: { ...data.report, strategy_content_hash: 'b'.repeat(64) },
    ownerChainRows: data.ownerChainRows, missingOwnerReportCount: 0, approvedSnapshot: data.snapshot
  }).valid, false);
  assert.equal(verifyBacktestReportDetailEvidence({
    ownerId: 'other-owner', strategyId: 'strategy-1', report: data.report,
    ownerChainRows: data.ownerChainRows, missingOwnerReportCount: 0, approvedSnapshot: data.snapshot
  }).valid, false);
});
