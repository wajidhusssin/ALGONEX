export const BOT_JOB_RECORDS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS algonex_bot_job_records (
  user_id TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  job_kind TEXT NOT NULL CHECK (job_kind IN ('REFRESH_MARKET_DATA','RECONCILE_READ_ONLY_STATE','GENERATE_RESEARCH_REPORT')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  record_state TEXT NOT NULL DEFAULT 'STAGED' CHECK (record_state IN ('STAGED','CANCELLED')),
  cancelled_at TIMESTAMPTZ,
  worker_runtime_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (worker_runtime_enabled = FALSE),
  execution_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (execution_enabled = FALSE),
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, job_id),
  UNIQUE (user_id, idempotency_key),
  FOREIGN KEY (user_id, strategy_id) REFERENCES algonex_strategy_bots(user_id, strategy_id) ON DELETE CASCADE,
  CHECK (length(job_id) BETWEEN 1 AND 128),
  CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  CHECK (expires_at > created_at),
  CHECK (expires_at <= created_at + INTERVAL '15 minutes'),
  CONSTRAINT algonex_bot_job_records_cancelled_at_check CHECK ((record_state = 'STAGED' AND cancelled_at IS NULL) OR (record_state = 'CANCELLED' AND cancelled_at IS NOT NULL AND cancelled_at >= created_at)),
  CHECK (octet_length(payload::text) <= 16384)
)`;
export const BOT_JOB_EXPIRY_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_bot_job_records_expiry_idx
ON algonex_bot_job_records (user_id, expires_at)
`;


export interface StoredStagedBotJobInput {
  ownerId?: unknown;
  jobId?: unknown;
  strategyId?: unknown;
  botId?: unknown;
  kind?: unknown;
  samePayload?: unknown;
  recordState?: unknown;
  workerRuntimeEnabled?: unknown;
  executionEnabled?: unknown;
  expiresAt?: unknown;
}

/** Verifies an owner-scoped idempotency hit before returning an existing staged job. */
export function validateStoredStagedBotJob(
  record: StoredStagedBotJobInput,
  expected: { ownerId: string; strategyId: string; botId: string; kind: string },
  nowMs: number
) {
  const invalid = (reason: string) => ({ valid: false as const, reason, expiresAtUtc: null });
  if (!record || typeof record !== 'object' || Array.isArray(record)) return invalid('Stored job row must be an object.');
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) return invalid('A valid server clock is required.');
  if (record.ownerId !== expected.ownerId || record.strategyId !== expected.strategyId ||
      record.botId !== expected.botId || record.kind !== expected.kind) {
    return invalid('Idempotency key is already bound to a different owner, strategy, bot or job kind.');
  }
  if (typeof record.jobId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(record.jobId)) return invalid('Stored job identifier is invalid.');
  if (record.samePayload !== true) return invalid('Idempotency key is already bound to a different job payload.');
  if (record.recordState !== 'STAGED' || record.workerRuntimeEnabled !== false || record.executionEnabled !== false) {
    return invalid('Stored job state or safety flags are invalid.');
  }
  let expiresAtMs = Number.NaN;
  if (record.expiresAt instanceof Date) expiresAtMs = record.expiresAt.getTime();
  else if (typeof record.expiresAt === 'string') {
    const parsed = Date.parse(record.expiresAt);
    if (Number.isFinite(parsed) && new Date(parsed).toISOString() === record.expiresAt) expiresAtMs = parsed;
  }
  if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= nowMs) return invalid('Idempotency key belongs to an expired or malformed staged job; use a fresh key.');
  return { valid: true as const, reason: null, expiresAtUtc: new Date(expiresAtMs).toISOString() };
}


/** Migrate existing staged-only databases to support explicit, timestamped cancellation. */
export const BOT_JOB_STATE_MIGRATION_DROP_SQL = `
ALTER TABLE algonex_bot_job_records
DROP CONSTRAINT IF EXISTS algonex_bot_job_records_record_state_check
`;
export const BOT_JOB_CANCELLED_AT_MIGRATION_SQL = `
ALTER TABLE algonex_bot_job_records
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ
`;
export const BOT_JOB_STATE_MIGRATION_ADD_SQL = `
ALTER TABLE algonex_bot_job_records
ADD CONSTRAINT algonex_bot_job_records_record_state_check
CHECK (record_state IN ('STAGED','CANCELLED'))
`;
export const BOT_JOB_CANCELLED_AT_CONSTRAINT_DROP_SQL = `
ALTER TABLE algonex_bot_job_records
DROP CONSTRAINT IF EXISTS algonex_bot_job_records_cancelled_at_check
`;
export const BOT_JOB_CANCELLED_AT_CONSTRAINT_ADD_SQL = `
ALTER TABLE algonex_bot_job_records
ADD CONSTRAINT algonex_bot_job_records_cancelled_at_check
CHECK ((record_state = 'STAGED' AND cancelled_at IS NULL) OR (record_state = 'CANCELLED' AND cancelled_at IS NOT NULL AND cancelled_at >= created_at))
`;
