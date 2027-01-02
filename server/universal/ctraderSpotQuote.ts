/** Normalize one cTrader spot side without accepting non-positive or malformed prices. */
export function normalizeCTraderSpotPrice(raw: unknown, digits: number): number | null {
  if ((typeof raw !== 'number' && typeof raw !== 'string') ||
      (typeof raw === 'string' && raw.trim() === '') ||
      !Number.isInteger(digits) || digits < 0 || digits > 8) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  const normalized = Number((value / 100_000).toFixed(digits));
  return Number.isFinite(normalized) && normalized > 0 ? normalized : null;
}

export type CTraderSpotQuoteFreshness =
  | { ready: true; bidTimestamp: number; askTimestamp: number; latestTimestamp: number; sideSkewMs: number }
  | { ready: false; reason: string };

/**
 * A spot event can update only one side. Validate each side's own broker
 * timestamp rather than treating the newest event timestamp as proof that
 * both carried-forward prices are fresh.
 */
export function assessCTraderSpotQuoteFreshness(input: unknown): CTraderSpotQuoteFreshness {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ready: false, reason: 'Quote freshness input must be an object.' };
  }
  const candidate = input as {
    bidTimestamp?: unknown;
    askTimestamp?: unknown;
    now?: unknown;
    maxAgeMs?: unknown;
    maxSkewMs?: unknown;
  };
  const maxAgeMs = candidate.maxAgeMs ?? 60_000;
  const maxSkewMs = candidate.maxSkewMs ?? 2_000;
  if (!Number.isSafeInteger(candidate.now) || (candidate.now as number) <= 0 ||
      typeof maxAgeMs !== 'number' || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      typeof maxSkewMs !== 'number' || !Number.isSafeInteger(maxSkewMs) || maxSkewMs < 0 ||
      !Number.isSafeInteger(candidate.bidTimestamp) || (candidate.bidTimestamp as number) <= 0 ||
      !Number.isSafeInteger(candidate.askTimestamp) || (candidate.askTimestamp as number) <= 0) {
    return { ready: false, reason: 'Both broker quote-side timestamps and freshness limits must be valid integers.' };
  }
  const now = candidate.now as number;
  const bidTimestamp = candidate.bidTimestamp as number;
  const askTimestamp = candidate.askTimestamp as number;
  if (bidTimestamp > now || askTimestamp > now) {
    return { ready: false, reason: 'A broker quote-side timestamp is in the future.' };
  }
  if (now - bidTimestamp > maxAgeMs || now - askTimestamp > maxAgeMs) {
    return { ready: false, reason: 'One or both broker quote sides are stale.' };
  }
  const sideSkewMs = Math.abs(bidTimestamp - askTimestamp);
  if (sideSkewMs > maxSkewMs) {
    return { ready: false, reason: 'Broker bid and ask updates are too far apart to form a fresh quote.' };
  }
  return {
    ready: true,
    bidTimestamp,
    askTimestamp,
    latestTimestamp: Math.max(bidTimestamp, askTimestamp),
    sideSkewMs
  };
}
