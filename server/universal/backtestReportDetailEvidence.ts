import { verifyPersistedBacktestReportRows } from './persistedBacktestReportIntegrity.ts';
import { verifyBacktestReportSnapshotEvidence } from './backtestReportSnapshotEvidence.ts';

export interface BacktestReportDetailEvidenceInput {
  ownerId: string;
  strategyId: string;
  report: any;
  ownerChainRows: any[];
  missingOwnerReportCount: number;
  approvedSnapshot: unknown;
}

/** Gate report detail disclosure on both the complete report chain and exact approval evidence. */
export function verifyBacktestReportDetailEvidence(input: BacktestReportDetailEvidenceInput) {
  if (!input || typeof input.ownerId !== 'string' || !input.ownerId.trim() ||
      typeof input.strategyId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.strategyId) ||
      !input.report || typeof input.report !== 'object' || Array.isArray(input.report) ||
      !Array.isArray(input.ownerChainRows)) {
    return { valid: false as const, errors: ['Backtest report detail evidence input is malformed.'] };
  }
  const report = input.report;
  if (report.user_id !== input.ownerId || report.strategy_id !== input.strategyId) {
    return { valid: false as const, errors: ['Saved report owner or strategy identity does not match the request.'] };
  }
  const chain = verifyPersistedBacktestReportRows(input.ownerChainRows, input.missingOwnerReportCount);
  if (!chain.valid) return { valid: false as const, errors: ['Owner report integrity chain failed verification.', ...chain.errors] };
  const evidence = verifyBacktestReportSnapshotEvidence({
    ownerId: input.ownerId,
    strategyId: input.strategyId,
    snapshotId: String(report.snapshot_id ?? '').trim(),
    strategyContentHash: String(report.strategy_content_hash ?? '').trim(),
    snapshot: input.approvedSnapshot
  });
  if (!evidence.valid) return { valid: false as const, errors: ['Approved strategy snapshot evidence failed verification.', evidence.reason] };
  return {
    valid: true as const,
    integrityCheckedOwnerChainRecords: chain.checked,
    approvedSnapshot: evidence.evidence
  };
}
