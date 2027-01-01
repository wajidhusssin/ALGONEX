/** Decide whether the broker has proved the requested historical range is complete. */
export function isCTraderHistoryRangeComplete(input: {
  rowCount: number;
  oldestCandleTimeSeconds: number | null;
  fromTimestampMs: number;
  hasMore?: boolean;
}): boolean {
  if (input.rowCount <= 0) return true;
  // An explicit end-of-history signal cannot prove the requested range was
  // covered when the oldest returned candle is still newer than its start.
  // Only reaching the requested boundary establishes coverage.
  return Number.isFinite(input.oldestCandleTimeSeconds)
    && input.oldestCandleTimeSeconds !== null
    && input.oldestCandleTimeSeconds > 0
    && input.oldestCandleTimeSeconds * 1000 <= input.fromTimestampMs;
}
