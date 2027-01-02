import type { BrokerSyncHealthSample } from './brokerSyncHealthTrends.ts';

export const BROKER_TELEMETRY_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS algonex_broker_sync_telemetry (
  telemetry_id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('MT5','CTRADER')),
  canonical_account_ref TEXT NOT NULL CHECK (canonical_account_ref ~ '^[A-Za-z0-9_-]{1,128}$'),
  stream TEXT NOT NULL CHECK (stream IN ('HEARTBEAT','ACCOUNT','POSITIONS','ORDERS','SYMBOLS')),
  observed_at TIMESTAMPTZ NOT NULL,
  latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms BETWEEN 0 AND 3600000),
  record_count BIGINT CHECK (record_count IS NULL OR record_count BETWEEN 0 AND 1000000000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (observed_at <= recorded_at + INTERVAL '30 seconds'),
  UNIQUE (user_id, provider, canonical_account_ref, stream, observed_at)
)`;

export const BROKER_TELEMETRY_HISTORY_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_broker_sync_telemetry_owner_scope_time_idx
ON algonex_broker_sync_telemetry (user_id, provider, canonical_account_ref, stream, observed_at DESC, telemetry_id DESC)
`;

export const BROKER_TELEMETRY_RETENTION_DAYS = 30;
export const BROKER_TELEMETRY_MAX_ROWS_PER_STREAM = 500;
export const BROKER_TELEMETRY_MAX_BATCH = 100;
const ACCOUNT_REF = /^[A-Za-z0-9_-]{1,128}$/;
const STREAMS = new Set(['HEARTBEAT','ACCOUNT','POSITIONS','ORDERS','SYMBOLS']);
const parseCanonicalUtc = (value: unknown): number | null => {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value ? ms : null;
};

/** Normalize a small, secret-free batch before owner-scoped persistence. */
export function validateBrokerTelemetryBatch(input: unknown, nowMs = Date.now()) {
  const invalid = (reason: string) => ({ valid: false as const, reason, samples: [] as BrokerSyncHealthSample[] });
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) return invalid('A valid server clock is required.');
  if (!Array.isArray(input) || input.length < 1 || input.length > BROKER_TELEMETRY_MAX_BATCH) {
    return invalid(`Telemetry batch must contain 1-${BROKER_TELEMETRY_MAX_BATCH} samples.`);
  }
  const samples: BrokerSyncHealthSample[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid('Each telemetry sample must be an object.');
    const row = raw as Record<string, unknown>;
    if (typeof row.provider !== 'string' || !['MT5','CTRADER'].includes(row.provider) ||
        typeof row.canonicalAccountRef !== 'string' || !ACCOUNT_REF.test(row.canonicalAccountRef) ||
        typeof row.stream !== 'string' || !STREAMS.has(row.stream)) return invalid('Telemetry provider, account reference or stream is invalid.');
    const observedMs = parseCanonicalUtc(row.observedAtUtc);
    if (observedMs === null || observedMs > nowMs + 30000 ||
        observedMs < nowMs - BROKER_TELEMETRY_RETENTION_DAYS * 86400000) {
      return invalid('Telemetry timestamp must be canonical UTC and within the 30-day retention window.');
    }
    if ((row.latencyMs !== null && (!Number.isSafeInteger(row.latencyMs) || (row.latencyMs as number) < 0 || (row.latencyMs as number) > 3600000)) ||
        (row.recordCount !== null && (!Number.isSafeInteger(row.recordCount) || (row.recordCount as number) < 0 || (row.recordCount as number) > 1000000000))) {
      return invalid('Telemetry metrics are outside the supported bounds.');
    }
    if (row.latencyMs === undefined || row.recordCount === undefined) return invalid('Latency and record count must be explicit values or null.');
    const sample: BrokerSyncHealthSample = {
      provider: row.provider as BrokerSyncHealthSample['provider'],
      canonicalAccountRef: row.canonicalAccountRef,
      stream: row.stream as BrokerSyncHealthSample['stream'],
      observedAtUtc: row.observedAtUtc as string,
      latencyMs: row.latencyMs as number | null,
      recordCount: row.recordCount as number | null
    };
    const key = [sample.provider, sample.canonicalAccountRef, sample.stream, sample.observedAtUtc].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    samples.push(sample);
  }
  return { valid: true as const, reason: null, samples };
}

/** Opportunistic expiry sweep removes only the authenticated owner's expired telemetry. */
export const BROKER_TELEMETRY_PRUNE_OWNER_EXPIRED_SQL = `
DELETE FROM algonex_broker_sync_telemetry
WHERE user_id = $1 AND observed_at < NOW() - INTERVAL '30 days'
`;

/** SQL row-cap retention is deliberately limited to one owner/provider/account/stream scope. */
export const BROKER_TELEMETRY_PRUNE_EXPIRED_SQL = `
DELETE FROM algonex_broker_sync_telemetry
WHERE user_id = $1 AND provider = $2 AND canonical_account_ref = $3 AND stream = $4
  AND observed_at < NOW() - INTERVAL '30 days'
`;
export const BROKER_TELEMETRY_TRIM_SCOPE_SQL = `
DELETE FROM algonex_broker_sync_telemetry
WHERE telemetry_id IN (
  SELECT telemetry_id FROM algonex_broker_sync_telemetry
  WHERE user_id = $1 AND provider = $2 AND canonical_account_ref = $3 AND stream = $4
  ORDER BY observed_at DESC, telemetry_id DESC
  OFFSET 500
)
`;
