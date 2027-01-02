export type BotLifecycleAuditEventType =
  | 'STRATEGY_DRAFT_SAVED'
  | 'STRATEGY_DRAFT_UPDATED'
  | 'STRATEGY_SNAPSHOT_APPROVED'
  | 'BOT_PAUSED'
  | 'BOT_STOPPED'
  | 'BOT_RETURNED_TO_DRAFT'
  | 'BOT_JOB_CANCELLED';

export interface BotLifecycleAuditEventInput {
  ownerId: unknown;
  strategyId: unknown;
  botId: unknown;
  eventType: unknown;
  lifecycleState: unknown;
  occurredAt?: unknown;
  metadata?: unknown;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const EVENT_TYPES = new Set<BotLifecycleAuditEventType>([
  'STRATEGY_DRAFT_SAVED',
  'STRATEGY_DRAFT_UPDATED',
  'STRATEGY_SNAPSHOT_APPROVED',
  'BOT_PAUSED',
  'BOT_STOPPED',
  'BOT_RETURNED_TO_DRAFT',
  'BOT_JOB_CANCELLED'
]);
const LIFECYCLE_STATES = new Set([
  'NEEDS_CONFIGURATION', 'CONFIGURED_DRAFT', 'PAUSED', 'STOPPED', 'BLOCKED'
]);
const MAX_METADATA_BYTES = 4096;

export const BOT_LIFECYCLE_AUDIT_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS algonex_bot_lifecycle_audit (
  event_id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('STRATEGY_DRAFT_SAVED', 'STRATEGY_DRAFT_UPDATED', 'STRATEGY_SNAPSHOT_APPROVED', 'BOT_PAUSED', 'BOT_STOPPED', 'BOT_RETURNED_TO_DRAFT', 'BOT_JOB_CANCELLED')),
  lifecycle_state TEXT NOT NULL CHECK (lifecycle_state IN ('NEEDS_CONFIGURATION', 'CONFIGURED_DRAFT', 'PAUSED', 'STOPPED', 'BLOCKED')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(metadata::text) <= 4096)
)`;
export const BOT_LIFECYCLE_AUDIT_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_bot_lifecycle_audit_owner_time_idx
ON algonex_bot_lifecycle_audit (user_id, occurred_at DESC, event_id DESC)
`;

/** Validates a minimal, secret-free, append-only lifecycle audit event. */
export function validateBotLifecycleAuditEvent(input: BotLifecycleAuditEventInput) {
  if (!input || typeof input !== 'object') return { valid: false as const, reason: 'Audit event must be an object.' };
  for (const [field, value] of [['ownerId', input.ownerId], ['strategyId', input.strategyId], ['botId', input.botId]] as const) {
    if (typeof value !== 'string' || !ID_PATTERN.test(value)) return { valid: false as const, reason: `Invalid ${field}.` };
  }
  if (typeof input.eventType !== 'string' || !EVENT_TYPES.has(input.eventType as BotLifecycleAuditEventType)) {
    return { valid: false as const, reason: 'Unsupported lifecycle audit event type.' };
  }
  if (typeof input.lifecycleState !== 'string' || !LIFECYCLE_STATES.has(input.lifecycleState)) {
    return { valid: false as const, reason: 'Unsupported bot lifecycle state.' };
  }
  const occurredAt = input.occurredAt === undefined ? new Date().toISOString() : input.occurredAt;
  if (typeof occurredAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(occurredAt) ||
      !Number.isFinite(Date.parse(occurredAt)) || new Date(Date.parse(occurredAt)).toISOString() !== occurredAt) {
    return { valid: false as const, reason: 'Audit timestamp must be canonical UTC.' };
  }
  let metadata: Record<string, unknown> = {};
  if (input.metadata !== undefined) {
    if (!input.metadata || typeof input.metadata !== 'object' || Array.isArray(input.metadata)) {
      return { valid: false as const, reason: 'Audit metadata must be a plain object.' };
    }
    try {
      const encoded = JSON.stringify(input.metadata);
      if (typeof encoded !== 'string' || new TextEncoder().encode(encoded).byteLength > MAX_METADATA_BYTES) {
        return { valid: false as const, reason: 'Audit metadata exceeds 4 KB.' };
      }
      metadata = JSON.parse(encoded) as Record<string, unknown>;
    } catch { return { valid: false as const, reason: 'Audit metadata is not serializable.' }; }
  }
  return {
    valid: true as const,
    event: {
      ownerId: input.ownerId as string,
      strategyId: input.strategyId as string,
      botId: input.botId as string,
      eventType: input.eventType as BotLifecycleAuditEventType,
      lifecycleState: input.lifecycleState as string,
      occurredAt,
      metadata
    }
  };
}


/** Expands the event allowlist on databases created before operator controls existed. */
export const BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_DROP_SQL = `
ALTER TABLE algonex_bot_lifecycle_audit
DROP CONSTRAINT IF EXISTS algonex_bot_lifecycle_audit_event_type_check
`;
export const BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_ADD_SQL = `
ALTER TABLE algonex_bot_lifecycle_audit
ADD CONSTRAINT algonex_bot_lifecycle_audit_event_type_check
CHECK (event_type IN ('STRATEGY_DRAFT_SAVED', 'STRATEGY_DRAFT_UPDATED', 'STRATEGY_SNAPSHOT_APPROVED', 'BOT_PAUSED', 'BOT_STOPPED', 'BOT_RETURNED_TO_DRAFT', 'BOT_JOB_CANCELLED'))
`;
