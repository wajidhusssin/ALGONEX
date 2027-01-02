import test from 'node:test';
import assert from 'node:assert/strict';
import { BOT_JOB_CANCELLED_AT_CONSTRAINT_ADD_SQL, BOT_JOB_CANCELLED_AT_CONSTRAINT_DROP_SQL, BOT_JOB_CANCELLED_AT_MIGRATION_SQL, BOT_JOB_EXPIRY_INDEX_SQL, BOT_JOB_RECORDS_TABLE_SQL, BOT_JOB_STATE_MIGRATION_ADD_SQL, BOT_JOB_STATE_MIGRATION_DROP_SQL, BOT_JOB_LEASE_COLUMNS_MIGRATION_SQL, BOT_JOB_LEASE_CONSTRAINT_ADD_SQL, BOT_JOB_LEASE_CONSTRAINT_DROP_SQL, BOT_JOB_LEASE_EXPIRY_INDEX_SQL, validateStoredStagedBotJob } from './botWorkerJobPersistence.ts';

test('durable bot job records enforce owner-scoped idempotency and strategy binding', () => {
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /PRIMARY KEY \(user_id, job_id\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /UNIQUE \(user_id, idempotency_key\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /FOREIGN KEY \(user_id, strategy_id\) REFERENCES algonex_strategy_bots/);
});

test('database permits only staged read-only jobs and hard-disables runtime and orders', () => {
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /record_state TEXT NOT NULL DEFAULT 'STAGED' CHECK \(record_state IN \('STAGED','CANCELLED'\)\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /worker_runtime_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK \(worker_runtime_enabled = FALSE\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /execution_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK \(execution_enabled = FALSE\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /REFRESH_MARKET_DATA/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /RECONCILE_READ_ONLY_STATE/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /GENERATE_RESEARCH_REPORT/);
  assert.doesNotMatch(BOT_JOB_RECORDS_TABLE_SQL, /PLACE_MARKET_ORDER|CLOSE_POSITION/);
});

test('database enforces expiry and bounded payloads', () => {
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /expires_at <= created_at \+ INTERVAL '15 minutes'/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /octet_length\(payload::text\) <= 16384/);
  assert.match(BOT_JOB_EXPIRY_INDEX_SQL, /\(user_id, expires_at\)/);
});


test('accepts an exact owner-scoped live staged idempotency match', () => {
  const result = validateStoredStagedBotJob({
    ownerId: 'owner_1', jobId: 'job_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1',
    kind: 'REFRESH_MARKET_DATA', samePayload: true, recordState: 'STAGED',
    workerRuntimeEnabled: false, executionEnabled: false,
    expiresAt: new Date('2027-01-02T12:10:00.000Z')
  }, { ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1', kind: 'REFRESH_MARKET_DATA' }, Date.parse('2027-01-02T12:00:00.000Z'));
  assert.equal(result.valid, true);
  if (result.valid) assert.equal(result.expiresAtUtc, '2027-01-02T12:10:00.000Z');
});

test('rejects cross-owner, cross-strategy, cross-bot, different payload and unsafe stored jobs', () => {
  const base = {
    ownerId: 'owner_1', jobId: 'job_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1',
    kind: 'REFRESH_MARKET_DATA', samePayload: true, recordState: 'STAGED',
    workerRuntimeEnabled: false, executionEnabled: false, expiresAt: '2027-01-02T12:10:00.000Z'
  };
  const expected = { ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1', kind: 'REFRESH_MARKET_DATA' };
  const now = Date.parse('2027-01-02T12:00:00.000Z');
  for (const changed of [
    { ownerId: 'owner_2' }, { strategyId: 'strategy_2' }, { botId: 'ALG-BOT-other' },
    { kind: 'GENERATE_RESEARCH_REPORT' }, { samePayload: false },
    { recordState: 'RUNNING' }, { workerRuntimeEnabled: true }, { executionEnabled: true }
  ]) assert.equal(validateStoredStagedBotJob({ ...base, ...changed }, expected, now).valid, false);
});

test('rejects expired and malformed staged job expiry or clocks', () => {
  const base = {
    ownerId: 'owner_1', jobId: 'job_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1',
    kind: 'REFRESH_MARKET_DATA', samePayload: true, recordState: 'STAGED',
    workerRuntimeEnabled: false, executionEnabled: false, expiresAt: '2027-01-02T12:10:00.000Z'
  };
  const expected = { ownerId: 'owner_1', strategyId: 'strategy_1', botId: 'ALG-BOT-strategy_1', kind: 'REFRESH_MARKET_DATA' };
  assert.equal(validateStoredStagedBotJob({ ...base, expiresAt: '2027-01-02T11:59:00.000Z' }, expected, Date.parse('2027-01-02T12:00:00.000Z')).valid, false);
  assert.equal(validateStoredStagedBotJob({ ...base, expiresAt: 'bad' }, expected, Date.parse('2027-01-02T12:00:00.000Z')).valid, false);
  assert.equal(validateStoredStagedBotJob(base, expected, Number.NaN).valid, false);
});


test('database supports timestamped cancellation while keeping only safe record states', () => {
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /record_state IN \('STAGED','CANCELLED'\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /cancelled_at TIMESTAMPTZ/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /record_state = 'CANCELLED' AND cancelled_at IS NOT NULL/);
  assert.match(BOT_JOB_STATE_MIGRATION_DROP_SQL, /DROP CONSTRAINT IF EXISTS/);
  assert.match(BOT_JOB_CANCELLED_AT_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS cancelled_at/);
  assert.match(BOT_JOB_STATE_MIGRATION_ADD_SQL, /record_state IN \('STAGED','CANCELLED'\)/);
  assert.match(BOT_JOB_CANCELLED_AT_CONSTRAINT_DROP_SQL, /DROP CONSTRAINT IF EXISTS/);
  assert.match(BOT_JOB_CANCELLED_AT_CONSTRAINT_ADD_SQL, /cancelled_at IS NOT NULL AND cancelled_at >= created_at/);
});


test('database enforces bounded lease metadata, hashed tokens and attempt limits', () => {
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /lease_token_hash TEXT/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /attempt_count INTEGER NOT NULL DEFAULT 0 CHECK \(attempt_count BETWEEN 0 AND 3\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /max_attempts INTEGER NOT NULL DEFAULT 3 CHECK \(max_attempts = 3\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /lease_generation INTEGER NOT NULL DEFAULT 0 CHECK \(lease_generation BETWEEN 0 AND 2147483647\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /lease_token_hash ~ '\^\[a-f0-9\]\{64\}\$'/);
  assert.match(BOT_JOB_LEASE_COLUMNS_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS lease_started_at/);
  assert.match(BOT_JOB_LEASE_COLUMNS_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS lease_expires_at/);
  assert.match(BOT_JOB_LEASE_CONSTRAINT_ADD_SQL, /lease_expires_at <= lease_started_at \+ INTERVAL '5 minutes'/);
  assert.match(BOT_JOB_LEASE_CONSTRAINT_DROP_SQL, /DROP CONSTRAINT IF EXISTS/);
  assert.match(BOT_JOB_LEASE_CONSTRAINT_ADD_SQL, /attempt_count BETWEEN 0 AND 3/);
  assert.match(BOT_JOB_LEASE_CONSTRAINT_ADD_SQL, /max_attempts = 3/);
  assert.match(BOT_JOB_LEASE_COLUMNS_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS lease_generation INTEGER NOT NULL DEFAULT 0/);
  assert.match(BOT_JOB_LEASE_CONSTRAINT_ADD_SQL, /lease_generation BETWEEN 0 AND 2147483647/);
  assert.match(BOT_JOB_LEASE_EXPIRY_INDEX_SQL, /lease_expires_at/);
});
