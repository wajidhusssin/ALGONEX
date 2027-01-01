export const BACKTEST_HISTORY_TIMEFRAMES = new Set(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1']);
export const BACKTEST_HISTORY_MAX_RANGE_MS = 180 * 24 * 60 * 60 * 1000;
export const BACKTEST_HISTORY_MAX_PAGES = 120;
export const BACKTEST_HISTORY_DEFAULT_PAGES = 90;

const TIMEFRAME_MINUTES: Record<string, number> = {
  M1: 1, M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, D1: 1440, W1: 10080
};

/** Estimate a conservative page budget for a 24/5 FX market, with a 20% allowance for broker/session variation. */
export function estimateBacktestHistoryPages(startMs: number, endMs: number, timeframe: string) {
  const minutes = TIMEFRAME_MINUTES[timeframe];
  if (!minutes || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs <= startMs) return null;
  const tradingWeekFactor = timeframe === 'W1' ? 1 : (5 / 7);
  const expectedBars = ((endMs - startMs) / 60000 / minutes) * tradingWeekFactor;
  return Math.ceil(expectedBars / 500 * 1.2) + 2;
}

export function validateBacktestHistoryRequest(input: unknown, nowMs = Date.now()) {
  const value = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown> : {};
  const errors: string[] = [];
  const startMs = value.startMs;
  const endMs = value.endMs;
  const timeframe = value.timeframe;
  const estimatedRequiredPages = typeof startMs === 'number' && typeof endMs === 'number' && typeof timeframe === 'string'
    ? estimateBacktestHistoryPages(startMs, endMs, timeframe)
    : null;
  const maxPages = value.maxPages === undefined && estimatedRequiredPages !== null
    ? Math.max(BACKTEST_HISTORY_DEFAULT_PAGES, estimatedRequiredPages)
    : value.maxPages;

  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) errors.push('A valid current timestamp is required.');
  if (typeof startMs !== 'number' || !Number.isSafeInteger(startMs) || startMs <= 0) errors.push('History start must be a valid Unix millisecond timestamp.');
  if (typeof endMs !== 'number' || !Number.isSafeInteger(endMs) || endMs <= 0) errors.push('History end must be a valid Unix millisecond timestamp.');
  if (typeof startMs === 'number' && typeof endMs === 'number') {
    if (endMs <= startMs) errors.push('History end must be later than history start.');
    if (endMs > nowMs) errors.push('Future historical end timestamps are not allowed.');
    if (endMs - startMs > BACKTEST_HISTORY_MAX_RANGE_MS) errors.push('A single historical backtest request cannot exceed 180 days.');
  }
  if (typeof timeframe !== 'string' || !BACKTEST_HISTORY_TIMEFRAMES.has(timeframe)) errors.push('Unsupported historical timeframe.');
  if (estimatedRequiredPages === null && typeof timeframe === 'string' && TIMEFRAME_MINUTES[timeframe]) {
    errors.push('A valid historical date range is required to estimate the broker page budget.');
  }
  if (estimatedRequiredPages !== null && estimatedRequiredPages > BACKTEST_HISTORY_MAX_PAGES) {
    errors.push(`This ${timeframe} history range needs an estimated ${estimatedRequiredPages} pages, above the safe ${BACKTEST_HISTORY_MAX_PAGES}-page limit. Shorten the date range or select a higher timeframe.`);
  }
  if (typeof maxPages !== 'number' || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > BACKTEST_HISTORY_MAX_PAGES) {
    errors.push('Historical page limit must be an integer between 1 and 120.');
  } else if (estimatedRequiredPages !== null && maxPages < estimatedRequiredPages) {
    errors.push(`The selected page limit is too small; this range needs an estimated ${estimatedRequiredPages} pages to verify completeness.`);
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
      estimatedRequiredPages: estimatedRequiredPages as number,
      pageSize: 500
    }
  };
}
