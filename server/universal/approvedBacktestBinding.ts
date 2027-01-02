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
 * Runtime input is treated as untrusted. This is a preflight only: it does
 * not fetch market data or run a simulation.
 */
export function validateApprovedBacktestBinding(input: unknown) {
  const errors: string[] = [];
  const value = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};

  const ownerUserId = typeof value.ownerUserId === 'string' ? value.ownerUserId.trim() : '';
  const strategyId = typeof value.strategyId === 'string' ? value.strategyId.trim() : '';
  const snapshotId = typeof value.snapshotId === 'string' ? value.snapshotId : '';

  if (!ownerUserId) errors.push('Verified owner identity is required.');
  if (!strategyId) errors.push('Strategy ID is required.');
  if (!/^[a-f0-9]{64}$/.test(snapshotId)) errors.push('A valid SHA-256 snapshot ID is required.');

  let integrity: ReturnType<typeof verifyApprovedStrategySnapshot>;
  try {
    integrity = verifyApprovedStrategySnapshot(
      value.snapshot,
      ownerUserId || undefined,
      strategyId || undefined
    );
  } catch {
    integrity = { valid: false, reason: 'Snapshot payload could not be safely verified.' };
  }
  if (!integrity.valid) errors.push('Approved snapshot integrity failed: ' + integrity.reason);
  if (integrity.valid) {
    const snapshot = value.snapshot as Record<string, unknown>;
    if (snapshot.snapshotId !== snapshotId) errors.push('Requested snapshot ID does not match the loaded immutable snapshot.');
    if (snapshot.strategyId !== strategyId) errors.push('Requested strategy ID does not match the approved snapshot.');
  }

  const currentStrategy = value.currentStrategy;
  if (!currentStrategy || typeof currentStrategy !== 'object' || Array.isArray(currentStrategy)) {
    errors.push('Current saved strategy is unavailable.');
  } else {
    const current = currentStrategy as Record<string, unknown>;
    if (current.id !== strategyId) errors.push('Current saved strategy identity does not match the request.');
    if (integrity.valid) {
      try {
        if (hashStrategyDefinition(current) !== integrity.contentHash) {
          errors.push('The approved snapshot is for an older saved strategy version. Re-approve the current version before backtest preparation.');
        }
      } catch {
        errors.push('Current saved strategy could not be safely fingerprinted.');
      }
    }
  }

  return {
    ready: errors.length === 0,
    errors,
    binding: errors.length === 0 ? {
      ownerUserId,
      strategyId,
      snapshotId,
      contentHash: integrity.valid ? integrity.contentHash : null
    } : null,
    backtestingEnabled: false as const,
    executionEnabled: false as const
  };
}
