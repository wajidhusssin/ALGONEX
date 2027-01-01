import { hashStrategyDefinition, verifyApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';

export interface ApprovedBacktestBindingInput {
  ownerUserId: string;
  strategyId: string;
  snapshotId: string;
  snapshot: unknown;
  currentStrategy: unknown;
}

/**
 * Validates an owner-scoped, exact immutable approval binding.
 * This is a preflight only: it does not fetch market data or run a simulation.
 */
export function validateApprovedBacktestBinding(input: ApprovedBacktestBindingInput) {
  const errors: string[] = [];
  if (!input.ownerUserId?.trim()) errors.push('Verified owner identity is required.');
  if (!input.strategyId?.trim()) errors.push('Strategy ID is required.');
  if (!/^[a-f0-9]{64}$/.test(input.snapshotId || '')) errors.push('A valid SHA-256 snapshot ID is required.');
  const integrity = verifyApprovedStrategySnapshot(input.snapshot, input.ownerUserId, input.strategyId);
  if (!integrity.valid) errors.push('Approved snapshot integrity failed: ' + integrity.reason);
  if (integrity.valid) {
    const snapshot = input.snapshot as Record<string, any>;
    if (snapshot.snapshotId !== input.snapshotId) errors.push('Requested snapshot ID does not match the loaded immutable snapshot.');
    if (snapshot.strategyId !== input.strategyId) errors.push('Requested strategy ID does not match the approved snapshot.');
  }
  if (!input.currentStrategy || typeof input.currentStrategy !== 'object' || Array.isArray(input.currentStrategy)) {
    errors.push('Current saved strategy is unavailable.');
  } else {
    const current = input.currentStrategy as Record<string, unknown>;
    if (current.id !== input.strategyId) errors.push('Current saved strategy identity does not match the request.');
    if (integrity.valid && hashStrategyDefinition(current) !== integrity.contentHash) {
      errors.push('The approved snapshot is for an older saved strategy version. Re-approve the current version before backtest preparation.');
    }
  }
  return {
    ready: errors.length === 0,
    errors,
    binding: errors.length === 0 ? {
      ownerUserId: input.ownerUserId,
      strategyId: input.strategyId,
      snapshotId: input.snapshotId,
      contentHash: integrity.valid ? integrity.contentHash : null
    } : null,
    backtestingEnabled: false as const,
    executionEnabled: false as const
  };
}
