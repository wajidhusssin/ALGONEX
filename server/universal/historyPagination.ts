/** Decide whether the broker has proved the requested historical range is complete. */
export function isCTraderHistoryRangeComplete(input: {
  rowCount: number;
  oldestCandleTimeSeconds: number | null;
  fromTimestampMs: number;
  hasMore?: boolean;
}): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  if (!Number.isSafeInteger(input.rowCount) || input.rowCount < 0) return false;
  if (!Number.isSafeInteger(input.fromTimestampMs) || input.fromTimestampMs <= 0) return false;
  if (input.hasMore !== undefined && typeof input.hasMore !== 'boolean') return false;
  if (input.hasMore === true) return false;
  // An empty page can establish that the broker has no older history only
  // when it is a valid page and the broker has not indicated more records.
  if (input.rowCount === 0) return true;
  // An explicit end-of-history signal cannot prove the requested range was
  // covered when the oldest returned candle is still newer than its start.
  // Only reaching the requested boundary establishes coverage.
  const oldestSeconds = input.oldestCandleTimeSeconds;
  if (!Number.isSafeInteger(oldestSeconds) || oldestSeconds === null || oldestSeconds <= 0) return false;
  const oldestMs = oldestSeconds * 1000;
  return Number.isSafeInteger(oldestMs) && oldestMs <= input.fromTimestampMs;
}
