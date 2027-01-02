export interface BotJobOutcomeDiagnosticInput {
  user_id?: unknown;
  strategy_id?: unknown;
  bot_id?: unknown;
  job_id?: unknown;
  lease_generation?: unknown;
  attempt_count?: unknown;
  outcome_idempotency_key?: unknown;
  outcome_status?: unknown;
  result_code?: unknown;
  result_digest?: unknown;
  completed_at?: unknown;
  recorded_at?: unknown;
}

export interface BotJobOutcomeDiagnostic {
  jobId: string | null;
  strategyId: string | null;
  botId: string | null;
  leaseGeneration: number | null;
  attemptCount: number | null;
  outcomeStatus: 'SUCCEEDED' | 'FAILED' | null;
  resultCode: string | null;
  completedAtUtc: string | null;
  state: 'VALID' | 'INVALID';
  reason: string | null;
}

const identifier = /^[A-Za-z0-9_-]{1,128}$/;
const digest = /^[a-f0-9]{64}$/;
const parseUtc = (value: unknown): number => {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string') return Number.NaN;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : Number.NaN;
};

/** Owner-scoped, bounded and read-only validation of durable outcome rows. */
export function diagnoseBotJobOutcomes(
  rows: unknown,
  ownerId: unknown,
  nowMs = Date.now(),
  maxRecords = 50
) {
  const empty = {
    total: 0, succeeded: 0, failed: 0, invalid: 0, truncated: false,
    records: [] as BotJobOutcomeDiagnostic[],
    readOnly: true as const, persistenceEnabled: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
  if (typeof ownerId !== 'string' || !identifier.test(ownerId) ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > 100 ||
      !Array.isArray(rows) || rows.length > maxRecords + 1) {
    return { ...empty, invalid: 1, records: [{ jobId: null, strategyId: null, botId: null, leaseGeneration: null, attemptCount: null, outcomeStatus: null, resultCode: null, completedAtUtc: null, state: 'INVALID' as const, reason: 'Outcome diagnostic scope, clock, page bound or row collection is invalid.' }] };
  }
  const truncated = rows.length > maxRecords;
  const page = rows.slice(0, maxRecords);
  const seenGenerations = new Set<string>();
  const seenKeys = new Set<string>();
  const records: BotJobOutcomeDiagnostic[] = page.map((row: any) => {
    const invalid = (reason: string): BotJobOutcomeDiagnostic => ({
      jobId: typeof row?.job_id === 'string' ? row.job_id : null,
      strategyId: typeof row?.strategy_id === 'string' ? row.strategy_id : null,
      botId: typeof row?.bot_id === 'string' ? row.bot_id : null,
      leaseGeneration: Number.isSafeInteger(row?.lease_generation) ? row.lease_generation : null,
      attemptCount: Number.isSafeInteger(row?.attempt_count) ? row.attempt_count : null,
      outcomeStatus: row?.outcome_status === 'SUCCEEDED' || row?.outcome_status === 'FAILED' ? row.outcome_status : null,
      resultCode: typeof row?.result_code === 'string' ? row.result_code : null,
      completedAtUtc: null, state: 'INVALID', reason
    });
    if (!row || typeof row !== 'object' || Array.isArray(row)) return invalid('Outcome row must be an object.');
    if (row.user_id !== ownerId) return invalid('Outcome row is outside the authenticated owner scope.');
    for (const key of ['strategy_id', 'bot_id', 'job_id', 'outcome_idempotency_key'] as const) {
      if (typeof row[key] !== 'string' || !identifier.test(row[key])) return invalid('Outcome identity or idempotency key is invalid.');
    }
    if (!Number.isSafeInteger(row.lease_generation) || row.lease_generation < 1 || row.lease_generation > 2147483647 ||
        !Number.isSafeInteger(row.attempt_count) || row.attempt_count < 1 || row.attempt_count > 3) {
      return invalid('Outcome generation or attempt count is outside its allowed range.');
    }
    if (!['SUCCEEDED', 'FAILED'].includes(String(row.outcome_status)) ||
        !['COMPLETED', 'SOURCE_UNAVAILABLE', 'VALIDATION_FAILED', 'INTERNAL_ERROR', 'TIMEOUT'].includes(String(row.result_code)) ||
        (row.outcome_status === 'SUCCEEDED' && row.result_code !== 'COMPLETED') ||
        (row.outcome_status === 'FAILED' && row.result_code === 'COMPLETED')) {
      return invalid('Outcome status and result code are inconsistent.');
    }
    if (typeof row.result_digest !== 'string' || !digest.test(row.result_digest)) return invalid('Outcome digest is malformed.');
    const completed = parseUtc(row.completed_at);
    const recorded = parseUtc(row.recorded_at);
    if (!Number.isFinite(completed) || !Number.isFinite(recorded) || completed > recorded || recorded > nowMs) {
      return invalid('Outcome timestamps are malformed, future-dated or out of order.');
    }
    const generationKey = row.job_id + ':' + row.lease_generation;
    if (seenGenerations.has(generationKey) || seenKeys.has(row.outcome_idempotency_key)) {
      return invalid('Duplicate job generation or owner-scoped outcome idempotency key.');
    }
    seenGenerations.add(generationKey);
    seenKeys.add(row.outcome_idempotency_key);
    return {
      jobId: row.job_id, strategyId: row.strategy_id, botId: row.bot_id,
      leaseGeneration: row.lease_generation, attemptCount: row.attempt_count,
      outcomeStatus: row.outcome_status, resultCode: row.result_code,
      completedAtUtc: new Date(completed).toISOString(), state: 'VALID' as const, reason: null
    };
  });
  const succeeded = records.filter((record) => record.state === 'VALID' && record.outcomeStatus === 'SUCCEEDED').length;
  const failed = records.filter((record) => record.state === 'VALID' && record.outcomeStatus === 'FAILED').length;
  const invalid = records.length - succeeded - failed;
  return {
    total: records.length, succeeded, failed, invalid, truncated, records,
    readOnly: true as const, persistenceEnabled: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
}
