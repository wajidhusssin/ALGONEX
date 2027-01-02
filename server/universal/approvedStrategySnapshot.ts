import { createHash } from 'node:crypto';

function stableValue(value: unknown, ancestors = new Set<object>()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'object') throw new Error('Strategy definitions must contain only JSON-safe values.');

  if (ancestors.has(value)) throw new Error('Strategy definitions cannot contain circular references.');
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) {
          throw new Error('Strategy definitions cannot contain sparse arrays.');
        }
      }
      if (Object.keys(value).some(key => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)) {
        throw new Error('Strategy arrays cannot contain extra enumerable properties.');
      }
      return value.map(item => stableValue(item, ancestors));
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error('Strategy definitions must use plain JSON objects.');
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new Error('Strategy definitions cannot contain symbol keys.');
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(record, key);
      if (!descriptor || !('value' in descriptor)) {
        throw new Error('Strategy definitions cannot contain accessor properties.');
      }
    }
    return Object.fromEntries(keys.map(key => [key, stableValue(record[key], ancestors)]));
  } finally {
    ancestors.delete(value);
  }
}

export function hashStrategyDefinition(strategy: unknown): string {
  if (!strategy || typeof strategy !== 'object' || Array.isArray(strategy)) throw new Error('A strategy object is required to calculate its version hash.');
  return createHash('sha256').update(JSON.stringify(stableValue(strategy))).digest('hex');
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
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ready: false as const, errors: ['A valid approval request object is required.'], snapshot: null };
  }
  const errors: string[] = [];
  if (input.approvedByOwner !== true) errors.push('Explicit owner approval is required.');
  if (typeof input.ownerUserId !== 'string' || !input.ownerUserId.trim()) errors.push('A verified owner identity is required.');
  if (input.readinessStatus !== 'RULES_REVIEW_REQUIRED') errors.push('Strategy must pass the completeness screen before owner approval.');
  const approvedAt = typeof input.approvedAtUtc === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.approvedAtUtc)
    ? Date.parse(input.approvedAtUtc)
    : Number.NaN;
  if (!Number.isFinite(approvedAt) || new Date(approvedAt).toISOString() !== input.approvedAtUtc) errors.push('A canonical UTC approval timestamp is required.');
  if (!input.strategy || typeof input.strategy !== 'object' || Array.isArray(input.strategy)) errors.push('A valid strategy definition is required.');
  else {
    const definition = input.strategy as Record<string, unknown>;
    if (typeof definition.id !== 'string' || !definition.id.trim() ||
        typeof definition.name !== 'string' || !definition.name.trim()) {
      errors.push('A persisted strategy ID and non-empty name are required.');
    }
  }
  if (errors.length) return { ready: false as const, errors, snapshot: null };

  let canonicalStrategy: unknown;
  try {
    canonicalStrategy = stableValue(input.strategy);
  } catch (error) {
    return { ready: false as const, errors: [error instanceof Error ? error.message : 'Strategy definition is not JSON-safe.'], snapshot: null };
  }
  const strategy = canonicalStrategy;
  const contentHash = hashStrategyDefinition(strategy);
  const approval = {
      approvedByOwner: true as const,
      ownerUserId: input.ownerUserId.trim(),
      approvedAtUtc: new Date(approvedAt).toISOString(),
      readinessStatus: input.readinessStatus
    };
  const approvalHash = createHash('sha256').update(JSON.stringify(stableValue(approval))).digest('hex');
  const snapshot = {
    snapshotId: contentHash,
    strategyId: (strategy as Record<string, unknown>).id,
    strategyName: (strategy as Record<string, unknown>).name,
    strategy,
    contentHash,
    approval,
    approvalHash,
    eligibleForBacktest: false as const,
    backtestingEnabled: false as const,
    executionEnabled: false as const,
    note: 'Immutable owner-approved strategy definition. Historical data, instrument metadata, risk sizing and cost readiness must pass separate gates before any offline backtest.'
  };
  return { ready: true as const, errors: [], snapshot };
}


/** Recomputes the strategy content hash before a persisted snapshot is trusted. */
export function verifyApprovedStrategySnapshot(input: unknown, expectedOwnerUserId?: string, expectedStrategyId?: string) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false as const, reason: 'Snapshot payload is malformed.' };
  }
  const snapshot = input as Record<string, any>;
  if (!snapshot.strategy || typeof snapshot.strategy !== 'object' || Array.isArray(snapshot.strategy)) {
    return { valid: false as const, reason: 'Snapshot strategy payload is missing.' };
  }
  const hash = createHash('sha256').update(JSON.stringify(stableValue(snapshot.strategy))).digest('hex');
  if (snapshot.contentHash !== hash || snapshot.snapshotId !== hash) {
    return { valid: false as const, reason: 'Snapshot content hash does not match the stored strategy definition.' };
  }
  if (typeof snapshot.strategy.id !== 'string' || !snapshot.strategy.id.trim() ||
      typeof snapshot.strategy.name !== 'string' || !snapshot.strategy.name.trim() ||
      snapshot.strategyId !== snapshot.strategy.id || snapshot.strategyName !== snapshot.strategy.name) {
    return { valid: false as const, reason: 'Snapshot identity does not match its strategy definition.' };
  }
  if (expectedStrategyId !== undefined && snapshot.strategyId !== expectedStrategyId) {
    return { valid: false as const, reason: 'Snapshot does not belong to the requested strategy.' };
  }
  const approval = snapshot.approval;
  const approvalTimestampValid = typeof approval?.approvedAtUtc === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(approval.approvedAtUtc) &&
    Number.isFinite(Date.parse(approval.approvedAtUtc)) &&
    new Date(Date.parse(approval.approvedAtUtc)).toISOString() === approval.approvedAtUtc;
  if (!approval || approval.approvedByOwner !== true ||
      typeof approval.ownerUserId !== 'string' || !approval.ownerUserId.trim() ||
      approval.readinessStatus !== 'RULES_REVIEW_REQUIRED' || !approvalTimestampValid) {
    return { valid: false as const, reason: 'Snapshot owner approval metadata is invalid.' };
  }
  const approvalHash = createHash('sha256').update(JSON.stringify(stableValue(approval))).digest('hex');
  if (snapshot.approvalHash !== approvalHash || (expectedOwnerUserId !== undefined && approval.ownerUserId !== expectedOwnerUserId)) {
    return { valid: false as const, reason: 'Snapshot approval fingerprint or owner binding is invalid.' };
  }
  if (snapshot.eligibleForBacktest !== false || snapshot.backtestingEnabled !== false || snapshot.executionEnabled !== false) {
    return { valid: false as const, reason: 'Snapshot contains unsafe capability flags.' };
  }
  return { valid: true as const, contentHash: hash };
}
