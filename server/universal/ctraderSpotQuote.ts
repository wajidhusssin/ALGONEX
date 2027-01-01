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
export function assessCTraderSpotQuoteFreshness(input: {
  bidTimestamp: unknown;
  askTimestamp: unknown;
  now: number;
  maxAgeMs?: number;
  maxSkewMs?: number;
}): CTraderSpotQuoteFreshness {
  const maxAgeMs = input.maxAgeMs ?? 60_000;
  const maxSkewMs = input.maxSkewMs ?? 2_000;
  if (!Number.isSafeInteger(input.now) || input.now <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      !Number.isSafeInteger(maxSkewMs) || maxSkewMs < 0 ||
      !Number.isSafeInteger(input.bidTimestamp) || (input.bidTimestamp as number) <= 0 ||
      !Number.isSafeInteger(input.askTimestamp) || (input.askTimestamp as number) <= 0) {
    return { ready: false, reason: 'Both broker quote-side timestamps and freshness limits must be valid integers.' };
  }
  const bidTimestamp = input.bidTimestamp as number;
  const askTimestamp = input.askTimestamp as number;
  if (bidTimestamp > input.now || askTimestamp > input.now) {
    return { ready: false, reason: 'A broker quote-side timestamp is in the future.' };
  }
  if (input.now - bidTimestamp > maxAgeMs || input.now - askTimestamp > maxAgeMs) {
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
