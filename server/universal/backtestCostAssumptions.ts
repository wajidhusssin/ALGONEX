export interface BacktestCostAssumptions {
  spreadPips: number;
  commissionPerLot: number;
  commissionCurrency: string;
  commissionBasis: 'PER_SIDE' | 'ROUND_TURN';
  slippagePips: number;
  source: string;
  observedAtUtc: string;
  approvedByOwner: boolean;
}

/** Accept only canonical UTC ISO timestamps, matching Date.prototype.toISOString(). */
export function isCanonicalUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return false;
  try {
    return new Date(parsed).toISOString() === value;
  } catch {
    return false;
  }
}

export function validateBacktestCostAssumptions(input: unknown, options: { nowMs?: number; maxAgeMs?: number; accountCurrency?: string } = {}) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const missing: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) missing.push('cost assumptions must be an object');
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    missing.push('validation options must be an object');
    options = {};
  }
  const finiteNonNegative = (key: string) =>
    typeof value[key] === 'number' && Number.isFinite(value[key]) && (value[key] as number) >= 0;

  for (const key of ['spreadPips', 'commissionPerLot', 'slippagePips']) {
    if (!finiteNonNegative(key)) missing.push(key);
  }
  if (typeof value.commissionCurrency !== 'string' || !/^[A-Z]{3}$/.test(value.commissionCurrency)) {
    missing.push('commissionCurrency');
  }
  if (value.commissionBasis !== 'PER_SIDE' && value.commissionBasis !== 'ROUND_TURN') {
    missing.push('commissionBasis');
  }
  if (typeof value.source !== 'string' || value.source.trim().length < 3) missing.push('source');
  const observedAt = isCanonicalUtcTimestamp(value.observedAtUtc) ? Date.parse(value.observedAtUtc) : NaN;
  if (!isCanonicalUtcTimestamp(value.observedAtUtc)) missing.push('observedAtUtc');
  else {
    const nowMs = options.nowMs ?? Date.now();
    const maxAgeMs = options.maxAgeMs ?? 24 * 60 * 60 * 1000;
    if (!Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0) {
      missing.push('backtest cost validation clock and age limit must be valid');
    } else if (observedAt > nowMs) missing.push('observedAtUtc must not be in the future');
    else if (nowMs - observedAt > maxAgeMs) missing.push('observedAtUtc is stale for backtesting');
  }
  if (options.accountCurrency !== undefined && (typeof options.accountCurrency !== 'string' || !/^[A-Z]{3}$/.test(options.accountCurrency) || value.commissionCurrency !== options.accountCurrency)) missing.push('commissionCurrency must match the account currency');
  if (value.approvedByOwner !== true) missing.push('approvedByOwner');

  return {
    ready: missing.length === 0,
    missing,
    assumptions: missing.length === 0 ? {
      spreadPips: value.spreadPips as number,
      commissionPerLot: value.commissionPerLot as number,
      commissionCurrency: value.commissionCurrency as string,
      commissionBasis: value.commissionBasis as 'PER_SIDE' | 'ROUND_TURN',
      slippagePips: value.slippagePips as number,
      source: (value.source as string).trim(),
      observedAtUtc: value.observedAtUtc as string,
      provenance: 'OWNER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED'
    } : null,
    executionEnabled: false,
    backtestingEnabled: false
  };
}
