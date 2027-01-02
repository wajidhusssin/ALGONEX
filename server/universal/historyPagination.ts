/** Decide whether the broker has proved the requested historical range is complete. */
export function isCTraderHistoryRangeComplete(input: {
  rowCount: number;
  oldestCandleTimeSeconds: number | null;
  fromTimestampMs: number;
  hasMore?: boolean;
}): boolean {
  if (!Number.isSafeInteger(input.rowCount) || input.rowCount <= 0 ||
      !Number.isSafeInteger(input.fromTimestampMs) || input.fromTimestampMs <= 0) return false;
  // An empty page may mean that the broker has no older data, but it cannot
  // prove that the requested start boundary was actually covered.
  // Likewise, an explicit end-of-history signal is insufficient on its own.
  return Number.isFinite(input.oldestCandleTimeSeconds)
    && input.oldestCandleTimeSeconds !== null
    && Number.isSafeInteger(input.oldestCandleTimeSeconds)
    && input.oldestCandleTimeSeconds > 0
    && input.oldestCandleTimeSeconds * 1000 <= input.fromTimestampMs;
}
