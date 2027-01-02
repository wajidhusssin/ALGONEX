import test from 'node:test';
import assert from 'node:assert/strict';
import { appendPersistedBacktestReportIntegrity, verifyPersistedBacktestReportRows } from './persistedBacktestReportIntegrity.ts';
import { buildBacktestReportIntegrityRecord } from './backtestReportIntegrity.ts';

const report = {
  run_id: '42', user_id: 'owner_1', strategy_id: 'strategy_1',
  snapshot_id: 'a'.repeat(64), strategy_content_hash: 'b'.repeat(64),
  result_payload: { metrics: { netProfit: 10 }, trades: [] },
  created_at: new Date('2027-01-02T12:00:00.000Z')
};

function fakeSql(options: { report?: any; previous?: any[]; existing?: any[]; inserted?: any[] } = {}) {
  const calls: Array<{ query: string; parameters: unknown[] }> = [];
  const tx = {
    async unsafe(query: string, parameters: unknown[] = []) {
      calls.push({ query, parameters });
      if (query.includes('FROM algonex_backtest_reports')) return options.report === null ? [] : [options.report ?? report];
      if (query.includes('FROM algonex_backtest_report_integrity WHERE run_id')) return options.existing ?? [];
      if (query.includes('SELECT report_hash FROM algonex_backtest_report_integrity')) return options.previous ?? [];
      if (query.includes('INSERT INTO algonex_backtest_report_integrity')) return options.inserted ?? [{ report_hash: 'c'.repeat(64) }];
      return [];
    }
  };
  return {
    calls,
    async begin<T>(callback: (transaction: typeof tx) => Promise<T>) { return callback(tx); }
  };
}

test('appends an integrity record from the owner-scoped persisted report row', async () => {
  const sql = fakeSql();
  const result = await appendPersistedBacktestReportIntegrity(sql, { ownerId: 'owner_1', runId: 42 });
  assert.equal(result.saved, true);
  assert.equal(sql.calls.some(call => call.query.includes('pg_advisory_xact_lock')), true);
  assert.equal(sql.calls.some(call => call.query.includes('INSERT INTO algonex_backtest_report_integrity')), true);
});

test('does not accept a report belonging to another owner', async () => {
  const sql = fakeSql({ report: { ...report, user_id: 'other_owner' } });
  const result = await appendPersistedBacktestReportIntegrity(sql, { ownerId: 'owner_1', runId: 42 });
  assert.equal(result.saved, false);
  assert.match(result.reason, /not found for this owner/);
});

test('reuses an identical existing integrity record idempotently', async () => {
  const { buildBacktestReportIntegrityRecord } = await import('./backtestReportIntegrity.ts');
  const expected = buildBacktestReportIntegrityRecord({
    ownerId: report.user_id, strategyId: report.strategy_id, runId: report.run_id,
    snapshotId: report.snapshot_id, strategyContentHash: report.strategy_content_hash,
    createdAtUtc: report.created_at.toISOString(), result: report.result_payload
  }, null);
  const sql = fakeSql({ existing: [{
    previous_hash: null, report_hash: expected.reportHash,
    user_id: report.user_id, strategy_id: report.strategy_id
  }] });
  const result = await appendPersistedBacktestReportIntegrity(sql, { ownerId: 'owner_1', runId: 42 });
  assert.deepEqual(result, { saved: true, reused: true, reportHash: expected.reportHash });
  assert.equal(sql.calls.some(call => call.query.includes('INSERT INTO algonex_backtest_report_integrity')), false);
});

test('rejects malformed owner and run identifiers before opening a transaction', async () => {
  const sql = fakeSql();
  const result = await appendPersistedBacktestReportIntegrity(sql, { ownerId: '../owner', runId: -1 });
  assert.equal(result.saved, false);
  assert.equal(sql.calls.length, 0);
});


test('verifies persisted owner-chain rows against joined report payloads', () => {
  const envelope = {
    ownerId: report.user_id, strategyId: report.strategy_id, runId: report.run_id,
    snapshotId: report.snapshot_id, strategyContentHash: report.strategy_content_hash,
    createdAtUtc: report.created_at.toISOString(), result: report.result_payload
  };
  const expected = buildBacktestReportIntegrityRecord(envelope, null);
  const result = verifyPersistedBacktestReportRows([{
    ...report,
    report_user_id: report.user_id,
    report_strategy_id: report.strategy_id,
    integrity_user_id: report.user_id,
    integrity_strategy_id: report.strategy_id,
    previous_hash: null,
    report_hash: expected.reportHash
  }], 0);
  assert.equal(result.valid, true);
  assert.equal(result.checked, 1);
  assert.equal(result.latestHash, expected.reportHash);
});

test('fails verification when a persisted report payload has been changed', () => {
  const envelope = {
    ownerId: report.user_id, strategyId: report.strategy_id, runId: report.run_id,
    snapshotId: report.snapshot_id, strategyContentHash: report.strategy_content_hash,
    createdAtUtc: report.created_at.toISOString(), result: report.result_payload
  };
  const expected = buildBacktestReportIntegrityRecord(envelope, null);
  const result = verifyPersistedBacktestReportRows([{
    ...report,
    report_user_id: report.user_id,
    report_strategy_id: report.strategy_id,
    integrity_user_id: report.user_id,
    integrity_strategy_id: report.strategy_id,
    previous_hash: null,
    report_hash: expected.reportHash
  }].map(row => ({ ...row, result_payload: { metrics: { netProfit: 999 }, trades: [] } })), 0);
  assert.equal(result.valid, false);
  assert.match(result.errors[0], /hash does not match/);
});

test('fails verification for owner mismatches and reports missing ledger entries', () => {
  const result = verifyPersistedBacktestReportRows([{
    ...report,
    report_user_id: report.user_id,
    report_strategy_id: report.strategy_id,
    integrity_user_id: 'other_owner',
    integrity_strategy_id: report.strategy_id,
    previous_hash: null,
    report_hash: 'c'.repeat(64)
  }], 2);
  assert.equal(result.valid, false);
  assert.equal(result.missingCount, 2);
  assert.ok(result.errors.some(error => error.includes('owner or strategy identity')));
  assert.ok(result.errors.some(error => error.includes('no integrity ledger entry')));
});
