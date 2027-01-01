export const BACKTEST_HISTORY_TIMEFRAMES = new Set(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1']);
export const BACKTEST_HISTORY_MAX_RANGE_MS = 180 * 24 * 60 * 60 * 1000;
export const BACKTEST_HISTORY_MAX_PAGES = 120;
export const BACKTEST_HISTORY_DEFAULT_PAGES = 90;

export function validateBacktestHistoryRequest(input: unknown, nowMs = Date.now()) {
  const value = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown> : {};
  const errors: string[] = [];
  const startMs = value.startMs;
  const endMs = value.endMs;
  const timeframe = value.timeframe;
  const maxPages = value.maxPages === undefined ? BACKTEST_HISTORY_DEFAULT_PAGES : value.maxPages;

  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) errors.push('A valid current timestamp is required.');
  if (typeof startMs !== 'number' || !Number.isSafeInteger(startMs) || startMs <= 0) errors.push('History start must be a valid Unix millisecond timestamp.');
  if (typeof endMs !== 'number' || !Number.isSafeInteger(endMs) || endMs <= 0) errors.push('History end must be a valid Unix millisecond timestamp.');
  if (typeof startMs === 'number' && typeof endMs === 'number') {
    if (endMs <= startMs) errors.push('History end must be later than history start.');
    if (endMs > nowMs) errors.push('Future historical end timestamps are not allowed.');
    if (endMs - startMs > BACKTEST_HISTORY_MAX_RANGE_MS) errors.push('A single historical backtest request cannot exceed 180 days.');
  }
  if (typeof timeframe !== 'string' || !BACKTEST_HISTORY_TIMEFRAMES.has(timeframe)) errors.push('Unsupported historical timeframe.');
  if (typeof maxPages !== 'number' || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > BACKTEST_HISTORY_MAX_PAGES) {
    errors.push('Historical page limit must be an integer between 1 and 120.');
  }

  if (errors.length) return { ready: false as const, errors, request: null };
  return {
    ready: true as const,
    errors: [],
    request: {
      startMs: startMs as number,
      endMs: endMs as number,
      timeframe: timeframe as string,
      maxPages: maxPages as number,
      pageSize: 500
    }
  };
}
