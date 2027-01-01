export const MIN_STRATEGY_RISK_PERCENT = 0.1;
export const MAX_STRATEGY_RISK_PERCENT = 2;

/** Parse an owner-entered risk ceiling without silently clamping or defaulting it. */
export function parseStrategyRiskPercent(raw: string): number {
  const value = raw.trim() === '' ? Number.NaN : Number(raw);
  if (!Number.isFinite(value) || value < MIN_STRATEGY_RISK_PERCENT || value > MAX_STRATEGY_RISK_PERCENT) {
    throw new Error('Risk ceiling must be a number from 0.1% to 2%. The value was not changed automatically.');
  }
  return value;
}
