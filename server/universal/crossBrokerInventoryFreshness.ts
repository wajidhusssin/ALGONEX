export interface CrossBrokerInventoryFreshnessInput {
  observations: unknown;
  nowMs: number;
  maxAgeMs?: number;
  maxSkewMs?: number;
}

/** Validate every timestamp contributing to a broker inventory, not only its account snapshot. */
export function assessCrossBrokerInventoryFreshness(input: CrossBrokerInventoryFreshnessInput) {
  const maxAgeMs = input.maxAgeMs ?? 15_000;
  const maxSkewMs = input.maxSkewMs ?? 5_000;
  const invalid = (reason: string) => ({
    ready: false as const, reason, observedCount: 0,
    oldestObservedAt: null, newestObservedAt: null,
    maxObservedAgeMs: null, snapshotSkewMs: null
  });
  if (!Array.isArray(input.observations) || input.observations.length < 1 || input.observations.length > 5000 ||
      !Number.isSafeInteger(input.nowMs) || input.nowMs <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      !Number.isSafeInteger(maxSkewMs) || maxSkewMs < 0) {
    return invalid('A bounded inventory timestamp set and valid freshness limits are required.');
  }
  const timestamps: number[] = [];
  for (const raw of input.observations) {
    let capturedAt: number | null = null;
    if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) capturedAt = raw;
    else if (typeof raw === 'string') {
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed) && new Date(parsed).toISOString() === raw) capturedAt = parsed;
    }
    if (capturedAt === null || capturedAt > input.nowMs) return invalid('A broker inventory observation has an invalid or future timestamp.');
    if (input.nowMs - capturedAt > maxAgeMs) return invalid('A broker inventory observation is stale.');
    timestamps.push(capturedAt);
  }
  const oldestObservedAt = Math.min(...timestamps);
  const newestObservedAt = Math.max(...timestamps);
  const snapshotSkewMs = newestObservedAt - oldestObservedAt;
  if (snapshotSkewMs > maxSkewMs) return {
    ready: false as const, reason: 'Broker inventory observations are too far apart for a coherent snapshot.',
    observedCount: timestamps.length, oldestObservedAt, newestObservedAt,
    maxObservedAgeMs: input.nowMs - oldestObservedAt, snapshotSkewMs
  };
  return {
    ready: true as const, reason: 'Every broker inventory observation is fresh and temporally coherent.',
    observedCount: timestamps.length, oldestObservedAt, newestObservedAt,
    maxObservedAgeMs: input.nowMs - oldestObservedAt, snapshotSkewMs
  };
}
