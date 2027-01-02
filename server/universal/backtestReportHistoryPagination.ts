export interface BacktestReportHistoryPagination {
  limit: number;
  offset: number;
}

export type BacktestReportHistoryPaginationResult =
  | { valid: true; value: BacktestReportHistoryPagination }
  | { valid: false; error: string };

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_OFFSET = 5000;

function parseInteger(value: unknown, fallback: number): number | null {
  if (value === undefined) return fallback;
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function parseBacktestReportHistoryPagination(
  limitInput: unknown,
  offsetInput: unknown
): BacktestReportHistoryPaginationResult {
  const limit = parseInteger(limitInput, DEFAULT_LIMIT);
  if (limit === null || limit < 1 || limit > MAX_LIMIT) {
    return { valid: false, error: 'Report history limit must be an integer between 1 and 50.' };
  }
  const offset = parseInteger(offsetInput, 0);
  if (offset === null || offset < 0 || offset > MAX_OFFSET) {
    return { valid: false, error: 'Report history offset must be an integer between 0 and 5000.' };
  }
  return { valid: true, value: { limit, offset } };
}
