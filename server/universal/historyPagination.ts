/** Decide whether the broker has proved the requested historical range is complete. */
export function isCTraderHistoryRangeComplete(input: {
  rowCount: number;
  oldestCandleTimeSeconds: number | null;
  fromTimestampMs: number;
  hasMore?: boolean;
}): boolean {
  if (input.rowCount <= 0) return true;
  if (input.hasMore === false) return true;
  return Number.isFinite(input.oldestCandleTimeSeconds)
    && input.oldestCandleTimeSeconds !== null
    && input.oldestCandleTimeSeconds > 0
    && input.oldestCandleTimeSeconds * 1000 <= input.fromTimestampMs;
}
