import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_LIFECYCLE_AUDIT_HASH_COLUMNS_MIGRATION_SQL,
  BOT_LIFECYCLE_AUDIT_HASH_CONSTRAINTS_SQL,
  BOT_LIFECYCLE_AUDIT_IMMUTABILITY_FUNCTION_SQL,
  BOT_LIFECYCLE_AUDIT_IMMUTABILITY_TRIGGER_SQL,
  buildBotLifecycleAuditHash,
  verifyBotLifecycleAuditChain
} from './botLifecycleAuditIntegrity.ts';

const base = {
  user_id: 'owner_1', strategy_id: 'strategy_1', bot_id: 'bot_1',
  event_type: 'BOT_PAUSED', lifecycle_state: 'PAUSED',
  occurred_at: '2027-01-02T12:00:00.000Z', metadata: { z: 2, a: 1 }
};
const hash = (previousHash: string | null, metadata = base.metadata) => buildBotLifecycleAuditHash({
  ownerId: base.user_id, strategyId: base.strategy_id, botId: base.bot_id,
  eventType: base.event_type, lifecycleState: base.lifecycle_state,
  occurredAt: base.occurred_at, metadata, previousHash
});

test('hashes canonical metadata independent of object key insertion order', () => {
  assert.equal(hash(null).hash, hash(null, { a: 1, z: 2 }).hash);
  assert.match(String(hash(null).hash), /^[a-f0-9]{64}$/);
});

test('rejects malformed timestamps, previous hashes and oversized metadata', () => {
  const input = {
    ownerId: base.user_id, strategyId: base.strategy_id, botId: base.bot_id,
    eventType: base.event_type, lifecycleState: base.lifecycle_state,
    occurredAt: base.occurred_at, metadata: base.metadata, previousHash: null
  };
  assert.equal(buildBotLifecycleAuditHash({ ...input, occurredAt: 'not-a-date' }).valid, false);
  assert.equal(buildBotLifecycleAuditHash({ ...input, previousHash: 'bad' }).valid, false);
  assert.equal(buildBotLifecycleAuditHash({ ...input, metadata: { x: 'x'.repeat(5000) } }).valid, false);
});

test('verifies an ordered owner-scoped hash chain and detects event tampering', () => {
  const first = hash(null);
  assert.equal(first.valid, true);
  if (!first.valid) return;
  const secondInput = { ...base, occurred_at: '2027-01-02T12:01:00.000Z', event_type: 'BOT_STOPPED', lifecycle_state: 'STOPPED' };
  const second = buildBotLifecycleAuditHash({
    ownerId: secondInput.user_id, strategyId: secondInput.strategy_id, botId: secondInput.bot_id,
    eventType: secondInput.event_type, lifecycleState: secondInput.lifecycle_state,
    occurredAt: secondInput.occurred_at, metadata: secondInput.metadata, previousHash: first.hash
  });
  assert.equal(second.valid, true);
  if (!second.valid) return;
  const rows = [
    { ...base, event_id: 1, hash_version: 1, previous_hash: null, event_hash: first.hash },
    { ...secondInput, event_id: 2, hash_version: 1, previous_hash: first.hash, event_hash: second.hash }
  ];
  assert.equal(verifyBotLifecycleAuditChain(rows).integrity, 'VERIFIED');
  assert.equal(verifyBotLifecycleAuditChain([{ ...rows[0], metadata: { altered: true } }, rows[1] }).integrity, 'TAMPER_OR_GAP_DETECTED');
});

test('reports legacy events as unverified instead of falsely declaring them valid', () => {
  const result = verifyBotLifecycleAuditChain([{ ...base, event_id: 1, hash_version: 0, previous_hash: null, event_hash: null }]);
  assert.equal(result.legacyUnverified, 1);
  assert.equal(result.integrity, 'PARTIALLY_VERIFIABLE');
});

test('database migration preserves legacy rows and enforces append-only audit records', () => {
  assert.match(BOT_LIFECYCLE_AUDIT_HASH_COLUMNS_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS hash_version/);
  assert.match(BOT_LIFECYCLE_AUDIT_HASH_CONSTRAINTS_SQL, /hash_version = 0/);
  assert.match(BOT_LIFECYCLE_AUDIT_IMMUTABILITY_FUNCTION_SQL, /RAISE EXCEPTION/);
  assert.match(BOT_LIFECYCLE_AUDIT_IMMUTABILITY_TRIGGER_SQL, /BEFORE UPDATE OR DELETE/);
});
