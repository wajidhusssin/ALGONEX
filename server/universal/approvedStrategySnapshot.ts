import { createHash } from 'node:crypto';

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort()
      .map(key => [key, stableValue((value as Record<string, unknown>)[key])]));
  }
  return value;
}

export interface ApprovedStrategySnapshotInput {
  strategy: unknown;
  ownerUserId: string;
  approvedByOwner: boolean;
  approvedAtUtc: string;
  readinessStatus: string;
}

/**
 * Creates a content-addressed, immutable approval record.
 * This records explicit owner approval of a reviewed strategy definition;
 * it does not assert broker/data/cost readiness or enable simulation/execution.
 */
export function createApprovedStrategySnapshot(input: ApprovedStrategySnapshotInput) {
  const errors: string[] = [];
  if (input.approvedByOwner !== true) errors.push('Explicit owner approval is required.');
  if (typeof input.ownerUserId !== 'string' || !input.ownerUserId.trim()) errors.push('A verified owner identity is required.');
  if (input.readinessStatus !== 'RULES_REVIEW_REQUIRED') errors.push('Strategy must pass the completeness screen before owner approval.');
  const approvedAt = Date.parse(input.approvedAtUtc);
  if (!Number.isFinite(approvedAt) || !input.approvedAtUtc.endsWith('Z')) errors.push('A valid UTC approval timestamp is required.');
  if (!input.strategy || typeof input.strategy !== 'object' || Array.isArray(input.strategy)) errors.push('A valid strategy definition is required.');
  if (errors.length) return { ready: false as const, errors, snapshot: null };

  const strategy = JSON.parse(JSON.stringify(input.strategy));
  const canonicalStrategy = JSON.stringify(stableValue(strategy));
  const contentHash = createHash('sha256').update(canonicalStrategy).digest('hex');
  const snapshot = {
    snapshotId: contentHash,
    strategyId: (strategy as Record<string, unknown>).id,
    strategyName: (strategy as Record<string, unknown>).name,
    strategy,
    contentHash,
    approval: {
      approvedByOwner: true as const,
      ownerUserId: input.ownerUserId.trim(),
      approvedAtUtc: new Date(approvedAt).toISOString(),
      readinessStatus: input.readinessStatus
    },
    eligibleForBacktest: false as const,
    backtestingEnabled: false as const,
    executionEnabled: false as const,
    note: 'Immutable owner-approved strategy definition. Historical data, instrument metadata, risk sizing and cost readiness must pass separate gates before any offline backtest.'
  };
  return { ready: true as const, errors: [], snapshot };
}
