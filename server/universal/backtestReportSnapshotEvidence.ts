import { verifyApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';

export interface BacktestReportSnapshotEvidenceInput {
  ownerId: unknown;
  strategyId: unknown;
  snapshotId: unknown;
  strategyContentHash: unknown;
  snapshot: unknown;
}

/** Confirms a persisted report still points to the exact immutable owner-approved strategy version. */
export function verifyBacktestReportSnapshotEvidence(input: BacktestReportSnapshotEvidenceInput) {
  if (!input || typeof input.ownerId !== 'string' || !input.ownerId.trim() ||
      typeof input.strategyId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.strategyId) ||
      typeof input.snapshotId !== 'string' || !/^[a-f0-9]{64}$/.test(input.snapshotId) ||
      typeof input.strategyContentHash !== 'string' || !/^[a-f0-9]{64}$/.test(input.strategyContentHash)) {
    return { valid: false as const, reason: 'Report-to-snapshot evidence identity or hash is invalid.' };
  }
  const integrity = verifyApprovedStrategySnapshot(input.snapshot, input.ownerId, input.strategyId);
  if (!integrity.valid) return { valid: false as const, reason: integrity.reason };
  const snapshot = input.snapshot as Record<string, any>;
  if (snapshot.snapshotId !== input.snapshotId || snapshot.contentHash !== input.strategyContentHash ||
      integrity.contentHash !== input.strategyContentHash) {
    return { valid: false as const, reason: 'Persisted report does not reference the exact approved strategy snapshot and content hash.' };
  }
  return {
    valid: true as const,
    evidence: {
      snapshotId: snapshot.snapshotId as string,
      strategyName: snapshot.strategyName as string,
      contentHash: snapshot.contentHash as string,
      approvalHash: snapshot.approvalHash as string,
      approvedAtUtc: snapshot.approval.approvedAtUtc as string,
      approvedByOwner: true as const,
      readinessStatus: snapshot.approval.readinessStatus as string
    }
  };
}
