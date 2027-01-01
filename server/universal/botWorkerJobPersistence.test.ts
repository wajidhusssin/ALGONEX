import test from 'node:test';
import assert from 'node:assert/strict';
import { BOT_JOB_EXPIRY_INDEX_SQL, BOT_JOB_RECORDS_TABLE_SQL } from './botWorkerJobPersistence.ts';

test('durable bot job records enforce owner-scoped idempotency and strategy binding', () => {
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /PRIMARY KEY \(user_id, job_id\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /UNIQUE \(user_id, idempotency_key\)/);
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /FOREIGN KEY \(user_id, strategy_id\) REFERENCES algonex_strategy_bots/);
});

test('database permits only staged read-only jobs and hard-disables runtime and orders', () => {
  assert.match(BOT_JOB_RECORDS_TABLE_SQL, /record_state TEXT NOT NULL DEFAULT 'STAGED' CHECK \(record_state = 'STAGED'\)/);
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
