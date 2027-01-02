import { createHash } from 'node:crypto';

export interface BotLifecycleAuditHashInput {
  ownerId: unknown;
  strategyId: unknown;
  botId: unknown;
  eventType: unknown;
  lifecycleState: unknown;
  occurredAt: unknown;
  metadata: unknown;
  previousHash: unknown;
}

export interface BotLifecycleAuditIntegrityRow {
  event_id?: unknown;
  user_id?: unknown;
  strategy_id?: unknown;
  bot_id?: unknown;
  event_type?: unknown;
  lifecycle_state?: unknown;
  occurred_at?: unknown;
  metadata?: unknown;
  hash_version?: unknown;
  previous_hash?: unknown;
  event_hash?: unknown;
}

const HASH_PATTERN = /^[a-f0-9]{64}$/;
const canonicalize = (value: any): any => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value instanceof Date ? value.toISOString() : value;
};

export function buildBotLifecycleAuditHash(input: BotLifecycleAuditHashInput) {
  if (!input || typeof input.ownerId !== 'string' || typeof input.strategyId !== 'string' ||
      typeof input.botId !== 'string' || typeof input.eventType !== 'string' ||
      typeof input.lifecycleState !== 'string' || typeof input.occurredAt !== 'string' ||
      (input.previousHash !== null && (typeof input.previousHash !== 'string' || !HASH_PATTERN.test(input.previousHash)))) {
    return { valid: false as const, reason: 'Audit hash input is malformed.', hash: null };
  }
  const timestamp = Date.parse(input.occurredAt);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== input.occurredAt) {
    return { valid: false as const, reason: 'Audit hash timestamp must be canonical UTC.', hash: null };
  }
  let metadata: unknown;
  try {
    metadata = canonicalize(input.metadata ?? {});
    const encoded = JSON.stringify(metadata);
    if (typeof encoded !== 'string' || new TextEncoder().encode(encoded).byteLength > 4096) {
      return { valid: false as const, reason: 'Audit hash metadata is invalid or exceeds 4 KB.', hash: null };
    }
  } catch {
    return { valid: false as const, reason: 'Audit hash metadata is not serializable.', hash: null };
  }
  const payload = JSON.stringify([
    1, input.ownerId, input.previousHash, input.strategyId, input.botId,
    input.eventType, input.lifecycleState, input.occurredAt, metadata
  ]);
  return { valid: true as const, reason: null, hash: createHash('sha256').update(payload, 'utf8').digest('hex') };
}

/** Adds hash-chain columns without rewriting legacy events; version zero remains explicitly unverified. */
export const BOT_LIFECYCLE_AUDIT_HASH_COLUMNS_MIGRATION_SQL = `
ALTER TABLE algonex_bot_lifecycle_audit
  ADD COLUMN IF NOT EXISTS hash_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS previous_hash TEXT,
  ADD COLUMN IF NOT EXISTS event_hash TEXT
`;
export const BOT_LIFECYCLE_AUDIT_HASH_CONSTRAINTS_SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'algonex_bot_lifecycle_audit_hash_shape_check') THEN
    ALTER TABLE algonex_bot_lifecycle_audit
      ADD CONSTRAINT algonex_bot_lifecycle_audit_hash_shape_check
      CHECK (
        (hash_version = 0 AND previous_hash IS NULL AND event_hash IS NULL) OR
        (hash_version = 1 AND (previous_hash IS NULL OR previous_hash ~ '^[a-f0-9]{64}$')
          AND event_hash IS NOT NULL AND event_hash ~ '^[a-f0-9]{64}$')
      );
  END IF;
END $$`;
export const BOT_LIFECYCLE_AUDIT_IMMUTABILITY_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION algonex_reject_bot_lifecycle_audit_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bot lifecycle audit events are append-only';
END;
$$ LANGUAGE plpgsql
`;
export const BOT_LIFECYCLE_AUDIT_IMMUTABILITY_TRIGGER_SQL = `
DROP TRIGGER IF EXISTS algonex_bot_lifecycle_audit_immutable ON algonex_bot_lifecycle_audit;
CREATE TRIGGER algonex_bot_lifecycle_audit_immutable
BEFORE UPDATE OR DELETE ON algonex_bot_lifecycle_audit
FOR EACH ROW EXECUTE FUNCTION algonex_reject_bot_lifecycle_audit_mutation()
`;

export function verifyBotLifecycleAuditChain(rows: unknown) {
  const empty = {
    total: 0, verified: 0, legacyUnverified: 0, invalid: 0,
    readOnly: true as const, writesPerformed: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
  if (!Array.isArray(rows) || rows.length > 1000) {
    return { ...empty, invalid: 1, integrity: 'INVALID_INPUT' as const, reason: 'Audit verification requires a bounded array of at most 1,000 rows.' };
  }
  const lastHashByOwner = new Map<string, string>();
  let verified = 0, legacyUnverified = 0, invalid = 0;
  let priorEventId = 0;
  for (const row of rows as BotLifecycleAuditIntegrityRow[]) {
    const eventId = Number(row?.event_id);
    if (!Number.isSafeInteger(eventId) || eventId <= priorEventId ||
        typeof row?.user_id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(row.user_id)) {
      invalid++;
      continue;
    }
    priorEventId = eventId;
    if (row.hash_version === 0 && row.previous_hash == null && row.event_hash == null) {
      legacyUnverified++;
      continue;
    }
    const expectedPrevious = lastHashByOwner.get(row.user_id) ?? null;
    if (row.hash_version !== 1 || row.previous_hash !== expectedPrevious || typeof row.event_hash !== 'string' || !HASH_PATTERN.test(row.event_hash)) {
      invalid++;
      continue;
    }
    const occurredAt = row.occurred_at instanceof Date ? row.occurred_at.toISOString() : row.occurred_at;
    const calculated = buildBotLifecycleAuditHash({
      ownerId: row.user_id, strategyId: row.strategy_id, botId: row.bot_id,
      eventType: row.event_type, lifecycleState: row.lifecycle_state,
      occurredAt, metadata: row.metadata, previousHash: row.previous_hash
    });
    if (!calculated.valid || calculated.hash !== row.event_hash) {
      invalid++;
      continue;
    }
    lastHashByOwner.set(row.user_id, row.event_hash);
    verified++;
  }
  return {
    total: rows.length, verified, legacyUnverified, invalid,
    integrity: invalid === 0 ? (legacyUnverified ? 'PARTIALLY_VERIFIABLE' as const : 'VERIFIED' as const) : 'TAMPER_OR_GAP_DETECTED' as const,
    readOnly: true as const, writesPerformed: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
}
)
      );
  END IF;
END $$`;
export const BOT_LIFECYCLE_AUDIT_IMMUTABILITY_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION algonex_reject_bot_lifecycle_audit_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bot lifecycle audit events are append-only';
END;
$$ LANGUAGE plpgsql
`;
export const BOT_LIFECYCLE_AUDIT_IMMUTABILITY_TRIGGER_SQL = `
DROP TRIGGER IF EXISTS algonex_bot_lifecycle_audit_immutable ON algonex_bot_lifecycle_audit;
CREATE TRIGGER algonex_bot_lifecycle_audit_immutable
BEFORE UPDATE OR DELETE ON algonex_bot_lifecycle_audit
FOR EACH ROW EXECUTE FUNCTION algonex_reject_bot_lifecycle_audit_mutation()
`;

export function verifyBotLifecycleAuditChain(rows: unknown) {
  const empty = {
    total: 0, verified: 0, legacyUnverified: 0, invalid: 0,
    readOnly: true as const, writesPerformed: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
  if (!Array.isArray(rows) || rows.length > 1000) {
    return { ...empty, invalid: 1, reason: 'Audit verification requires a bounded array of at most 1,000 rows.' };
  }
  const lastHashByOwner = new Map<string, string>();
  let verified = 0, legacyUnverified = 0, invalid = 0;
  let priorEventId = 0;
  for (const row of rows as BotLifecycleAuditIntegrityRow[]) {
    const eventId = Number(row?.event_id);
    if (!Number.isSafeInteger(eventId) || eventId <= priorEventId ||
        typeof row?.user_id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(row.user_id)) {
      invalid++;
      continue;
    }
    priorEventId = eventId;
    if (row.hash_version === 0 && row.previous_hash == null && row.event_hash == null) {
      legacyUnverified++;
      continue;
    }
    const expectedPrevious = lastHashByOwner.get(row.user_id) ?? null;
    if (row.hash_version !== 1 || row.previous_hash !== expectedPrevious || typeof row.event_hash !== 'string' || !HASH_PATTERN.test(row.event_hash)) {
      invalid++;
      continue;
    }
    const occurredAt = row.occurred_at instanceof Date ? row.occurred_at.toISOString() : row.occurred_at;
    const calculated = buildBotLifecycleAuditHash({
      ownerId: row.user_id, strategyId: row.strategy_id, botId: row.bot_id,
      eventType: row.event_type, lifecycleState: row.lifecycle_state,
      occurredAt, metadata: row.metadata, previousHash: row.previous_hash
    });
    if (!calculated.valid || calculated.hash !== row.event_hash) {
      invalid++;
      continue;
    }
    lastHashByOwner.set(row.user_id, row.event_hash);
    verified++;
  }
  return {
    total: rows.length, verified, legacyUnverified, invalid,
    integrity: invalid === 0 ? (legacyUnverified ? 'PARTIALLY_VERIFIABLE' as const : 'VERIFIED' as const) : 'TAMPER_OR_GAP_DETECTED' as const,
    readOnly: true as const, writesPerformed: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
}
