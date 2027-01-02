import test from 'node:test';
import assert from 'node:assert/strict';
import { BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_ADD_SQL, BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_DROP_SQL, BOT_LIFECYCLE_AUDIT_INDEX_SQL, BOT_LIFECYCLE_AUDIT_TABLE_SQL, validateBotLifecycleAuditEvent } from './botLifecycleAudit.ts';

const valid = {
  ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1',
  eventType: 'STRATEGY_DRAFT_SAVED', lifecycleState: 'CONFIGURED_DRAFT',
  occurredAt: '2027-01-02T12:00:00.000Z', metadata: { source: 'owner_workspace' }
};

test('accepts bounded secret-free lifecycle audit metadata and canonical timestamps', () => {
  const result = validateBotLifecycleAuditEvent(valid);
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.event.ownerId, 'owner_1');
    assert.equal(result.event.metadata.source, 'owner_workspace');
  }
});

test('rejects malformed identities, event types and lifecycle states', () => {
  assert.equal(validateBotLifecycleAuditEvent({ ...valid, ownerId: '../other' }).valid, false);
  assert.equal(validateBotLifecycleAuditEvent({ ...valid, eventType: 'ORDER_PLACED' }).valid, false);
  assert.equal(validateBotLifecycleAuditEvent({ ...valid, lifecycleState: 'REAL_RUNNING' }).valid, false);
});

test('rejects noncanonical timestamps and oversized or non-object metadata', () => {
  assert.equal(validateBotLifecycleAuditEvent({ ...valid, occurredAt: '2027-01-02T12:00:00Z' }).valid, false);
  assert.equal(validateBotLifecycleAuditEvent({ ...valid, metadata: 'secret' }).valid, false);
  assert.equal(validateBotLifecycleAuditEvent({ ...valid, metadata: { detail: 'x'.repeat(5000) } }).valid, false);
});

test('database schema is append-only by API contract, owner scoped and indexed by time', () => {
  assert.doesNotMatch(BOT_LIFECYCLE_AUDIT_TABLE_SQL, /ON DELETE CASCADE/);
  assert.match(BOT_LIFECYCLE_AUDIT_TABLE_SQL, /user_id TEXT NOT NULL/);
  assert.match(BOT_LIFECYCLE_AUDIT_TABLE_SQL, /CHECK \(octet_length\(metadata::text\) <= 4096\)/);
  assert.match(BOT_LIFECYCLE_AUDIT_TABLE_SQL, /STRATEGY_SNAPSHOT_APPROVED/);
  assert.match(BOT_LIFECYCLE_AUDIT_TABLE_SQL, /BOT_PAUSED/);
  assert.match(BOT_LIFECYCLE_AUDIT_TABLE_SQL, /BOT_STOPPED/);
  assert.match(BOT_LIFECYCLE_AUDIT_TABLE_SQL, /BOT_RETURNED_TO_DRAFT/);
  assert.match(BOT_LIFECYCLE_AUDIT_TABLE_SQL, /BOT_JOB_CANCELLED/);
  assert.match(BOT_LIFECYCLE_AUDIT_INDEX_SQL, /\(user_id, occurred_at DESC, event_id DESC\)/);
});


test('accepts and validates all owner bot operator audit events', () => {
  for (const [eventType, lifecycleState] of [
    ['BOT_PAUSED', 'PAUSED'],
    ['BOT_STOPPED', 'STOPPED'],
    ['BOT_RETURNED_TO_DRAFT', 'CONFIGURED_DRAFT'],
    ['BOT_JOB_CANCELLED', 'CONFIGURED_DRAFT']
  ] as const) {
    const result = validateBotLifecycleAuditEvent({
      ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1',
      eventType, lifecycleState, metadata: { action: eventType }
    });
    assert.equal(result.valid, true);
  }
});


test('existing audit databases receive a separate safe event allowlist migration', () => {
  assert.match(BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_DROP_SQL, /DROP CONSTRAINT IF EXISTS/);
  assert.match(BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_ADD_SQL, /ADD CONSTRAINT/);
  assert.match(BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_ADD_SQL, /BOT_RETURNED_TO_DRAFT/);
  assert.match(BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_ADD_SQL, /BOT_JOB_CANCELLED/);
  assert.equal(BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_DROP_SQL.includes(';'), false);
  assert.equal(BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_ADD_SQL.includes(';'), false);
});
