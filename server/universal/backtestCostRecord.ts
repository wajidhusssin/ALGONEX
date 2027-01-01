import { validateBacktestCostAssumptions } from './backtestCostAssumptions.ts';

export interface OwnerApprovedCostRecordInput {
  ownerUserId: string;
  accountId: string;
  environment: 'DEMO' | 'REAL';
  symbol: string;
  accountCurrency: string;
  costs: unknown;
  confirmApproval: boolean;
  nowMs: number;
}

export function createOwnerApprovedBacktestCostRecord(input: OwnerApprovedCostRecordInput) {
  const errors: string[] = [];
  if (typeof input.ownerUserId !== 'string' || !input.ownerUserId.trim()) errors.push('Verified Owner identity is required.');
  if (typeof input.accountId !== 'string' || !/^\d{1,24}$/.test(input.accountId)) errors.push('A valid cTrader account ID is required.');
  if (input.environment !== 'DEMO' && input.environment !== 'REAL') errors.push('A valid cTrader account environment is required.');
  if (typeof input.symbol !== 'string' || !/^[A-Z0-9._/-]{2,32}$/.test(input.symbol)) errors.push('A valid broker symbol is required.');
  if (input.confirmApproval !== true) errors.push('Explicit Owner approval of these cost assumptions is required.');
  if (!Number.isSafeInteger(input.nowMs) || input.nowMs <= 0) errors.push('A valid server approval timestamp is required.');
  if (typeof input.accountCurrency !== 'string' || !/^[A-Z]{3}$/.test(input.accountCurrency)) errors.push('Broker-resolved account currency is required.');
  const validation = validateBacktestCostAssumptions({ ...(input.costs as object || {}), approvedByOwner: true }, { nowMs: input.nowMs, accountCurrency: input.accountCurrency });
  if (!validation.ready || !validation.assumptions) errors.push(...validation.missing);
  if (errors.length || !validation.assumptions) return { ready: false as const, errors, record: null };
  return {
    ready: true as const,
    errors: [],
    record: {
      accountId: input.accountId,
      environment: input.environment,
      symbol: input.symbol,
      ...validation.assumptions,
      approvedByOwner: true as const,
      approvedBy: input.ownerUserId.trim(),
      approvedAtUtc: new Date(input.nowMs).toISOString()
    }
  };
}

export function verifyOwnerApprovedBacktestCostRecord(
  input: unknown,
  expected: { ownerUserId: string; accountId: string; environment: 'DEMO' | 'REAL'; symbol: string; accountCurrency: string; nowMs: number }
) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false as const, reason: 'Stored cost assumption record is malformed.' };
  }
  const record = input as Record<string, unknown>;
  if (record.accountId !== expected.accountId || record.environment !== expected.environment || record.symbol !== expected.symbol ||
      record.approvedBy !== expected.ownerUserId || record.approvedByOwner !== true) {
    return { valid: false as const, reason: 'Stored cost assumptions do not match the selected Owner, account, environment or symbol.' };
  }
  const approvedAt = typeof record.approvedAtUtc === 'string' ? Date.parse(record.approvedAtUtc) : NaN;
  if (!Number.isFinite(approvedAt) || typeof record.approvedAtUtc !== 'string' ||
      !record.approvedAtUtc.endsWith('Z') || approvedAt > expected.nowMs) {
    return { valid: false as const, reason: 'Cost assumption approval timestamp is invalid or future-dated.' };
  }
  const validation = validateBacktestCostAssumptions(record, {
    nowMs: expected.nowMs, accountCurrency: expected.accountCurrency
  });
  if (!validation.ready || !validation.assumptions) {
    return { valid: false as const, reason: validation.missing.join('; ') };
  }
  return { valid: true as const, assumptions: validation.assumptions };
}


/** Compare descriptive historical spread percentiles with a validated fixed assumption. */
export function compareObservedSpreadWithApprovedAssumption(
  observed: { median: number; p90: number },
  approvedSpreadPips: number
) {
  if (!observed || !Number.isFinite(observed.median) || observed.median < 0
    || !Number.isFinite(observed.p90) || observed.p90 < observed.median
    || !Number.isFinite(approvedSpreadPips) || approvedSpreadPips < 0) {
    throw new Error('Observed or approved spread values are invalid; comparison is unavailable.');
  }
  return {
    ownerApprovedSpreadPips: approvedSpreadPips,
    observedMedianSpreadPips: observed.median,
    observedP90SpreadPips: observed.p90,
    medianExceedsApproved: observed.median > approvedSpreadPips,
    p90ExceedsApproved: observed.p90 > approvedSpreadPips,
    comparisonBasis: 'HISTORICAL_OBSERVED_QUOTES_VS_OWNER_ATTESTED_FIXED_ASSUMPTION',
    note: 'Descriptive comparison only. Historical quote samples are not guaranteed execution fills and do not independently verify owner-attested costs.'
  } as const;
}
