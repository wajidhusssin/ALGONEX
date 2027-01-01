export const BOT_JOB_RECORDS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS algonex_bot_job_records (
  user_id TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  job_kind TEXT NOT NULL CHECK (job_kind IN ('REFRESH_MARKET_DATA','RECONCILE_READ_ONLY_STATE','GENERATE_RESEARCH_REPORT')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  record_state TEXT NOT NULL DEFAULT 'STAGED' CHECK (record_state = 'STAGED'),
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
  CHECK (octet_length(payload::text) <= 16384)
)`;
export const BOT_JOB_EXPIRY_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_bot_job_records_expiry_idx
ON algonex_bot_job_records (user_id, expires_at)
`;
