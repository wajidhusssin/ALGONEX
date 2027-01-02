export interface BacktestReportHistoryCursor {
  createdAtUtc: string;
  runId: string;
}

export interface BacktestReportHistoryPagination {
  limit: number;
  offset: number;
  cursor: BacktestReportHistoryCursor | null;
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

function parseCursor(createdAtInput: unknown, runIdInput: unknown): BacktestReportHistoryCursor | null | false {
  if (createdAtInput === undefined && runIdInput === undefined) return null;
  if (typeof createdAtInput !== 'string' || typeof runIdInput !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(createdAtInput) ||
      !/^[1-9][0-9]{0,18}$/.test(runIdInput)) return false;
  const date = new Date(createdAtInput);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== createdAtInput) return false;
  return { createdAtUtc: createdAtInput, runId: runIdInput };
}

export function parseBacktestReportHistoryPagination(
  limitInput: unknown,
  offsetInput: unknown,
  cursorCreatedAtInput?: unknown,
  cursorRunIdInput?: unknown
): BacktestReportHistoryPaginationResult {
  const limit = parseInteger(limitInput, DEFAULT_LIMIT);
  if (limit === null || limit < 1 || limit > MAX_LIMIT) {
    return { valid: false, error: 'Report history limit must be an integer between 1 and 50.' };
  }
  const cursor = parseCursor(cursorCreatedAtInput, cursorRunIdInput);
  if (cursor === false) {
    return { valid: false, error: 'Report history cursor must contain a valid UTC timestamp and positive report ID.' };
  }
  if (cursor && offsetInput !== undefined) {
    return { valid: false, error: 'Report history cursor and offset cannot be used together.' };
  }
  const offset = parseInteger(offsetInput, 0);
  if (offset === null || offset < 0 || offset > MAX_OFFSET) {
    return { valid: false, error: 'Report history offset must be an integer between 0 and 5000.' };
  }
  return { valid: true, value: { limit, offset, cursor } };
}
