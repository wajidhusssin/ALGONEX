export type BotBackgroundJobKind = 'REFRESH_MARKET_DATA' | 'RECONCILE_READ_ONLY_STATE' | 'GENERATE_RESEARCH_REPORT';

export interface BotBackgroundJobEnvelope {
  jobId: string;
  ownerId: string;
  botId: string;
  strategyId: string;
  kind: string;
  createdAt: string;
  expiresAt: string;
  payload?: unknown;
}

export interface BotJobScope {
  ownerId: string;
  botId: string;
  strategyId: string;
}

const SAFE_JOB_KINDS = new Set<BotBackgroundJobKind>([
  'REFRESH_MARKET_DATA',
  'RECONCILE_READ_ONLY_STATE',
  'GENERATE_RESEARCH_REPORT'
]);
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const CANONICAL_UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const MAX_PAYLOAD_BYTES = 16 * 1024;

function parseCanonicalUtcTimestamp(value: unknown): number {
  if (typeof value !== 'string' || !CANONICAL_UTC_TIMESTAMP.test(value)) return Number.NaN;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : Number.NaN;
}

/** Validates metadata for a future background task; it never queues or executes work. */
export function validateBotBackgroundJob(
  input: unknown,
  nowMs = Date.now()
): { valid: boolean; reason: string | null; kind: BotBackgroundJobKind | null; workerRuntimeEnabled: false; canExecuteOrders: false } {
  const blocked = (reason: string) => ({
    valid: false, reason, kind: null, workerRuntimeEnabled: false as const, canExecuteOrders: false as const
  });
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) return blocked('Validation clock is invalid.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) return blocked('Job envelope must be an object.');
  const job = input as Record<string, unknown>;
  for (const field of ['jobId', 'ownerId', 'botId', 'strategyId'] as const) {
    if (typeof job[field] !== 'string' || !ID_PATTERN.test(job[field] as string)) {
      return blocked(`Invalid or missing ${field}.`);
    }
  }
  if (typeof job.kind !== 'string' || !SAFE_JOB_KINDS.has(job.kind as BotBackgroundJobKind)) {
    return blocked('Job kind is not on the non-trading allowlist.');
  }
  if (typeof job.createdAt !== 'string' || typeof job.expiresAt !== 'string') {
    return blocked('Job timestamps are required.');
  }
  const createdAt = parseCanonicalUtcTimestamp(job.createdAt);
  const expiresAt = parseCanonicalUtcTimestamp(job.expiresAt);
  if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt) ||
      createdAt > nowMs || expiresAt <= nowMs || expiresAt <= createdAt) {
    return blocked('Job timestamps are invalid, future-dated or expired.');
  }
  if (expiresAt - createdAt > 15 * 60_000) return blocked('Job lifetime exceeds the 15-minute safety limit.');
  if (job.payload !== undefined) {
    let encoded: string;
    try { encoded = JSON.stringify(job.payload); } catch { return blocked('Job payload is not serializable.'); }
    if (typeof encoded !== 'string' || new TextEncoder().encode(encoded).byteLength > MAX_PAYLOAD_BYTES) {
      return blocked('Job payload exceeds the 16 KB limit.');
    }
  }
  return {
    valid: true,
    reason: null,
    kind: job.kind as BotBackgroundJobKind,
    workerRuntimeEnabled: false,
    canExecuteOrders: false
  };
}

/** Enforces exact tenant/bot/strategy binding before a future worker may inspect a job. */
export function matchesBotJobScope(job: unknown, expected: BotJobScope): boolean {
  if (!job || typeof job !== 'object' || Array.isArray(job) ||
      !expected || typeof expected !== 'object' || Array.isArray(expected)) return false;
  const value = job as Record<string, unknown>;
  for (const field of ['ownerId', 'botId', 'strategyId'] as const) {
    if (typeof value[field] !== 'string' || !ID_PATTERN.test(value[field] as string) ||
        typeof expected[field] !== 'string' || !ID_PATTERN.test(expected[field])) return false;
  }
  return value.ownerId === expected.ownerId &&
    value.botId === expected.botId &&
    value.strategyId === expected.strategyId;
}
