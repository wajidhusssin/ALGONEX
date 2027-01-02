import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKTEST_REPORTS_OWNER_INDEX_SQL, BACKTEST_REPORTS_TABLE_SQL, validateBacktestReportRecord, persistValidatedBacktestReport } from './backtestReportRecord.ts';

const snapshotId = 'a'.repeat(64);
const contentHash = 'b'.repeat(64);
const nowMs = Date.parse('2027-01-02T12:00:00.000Z');
const trades = [
  { id: 1, direction: 'LONG', entryTime: 100, exitTime: 200, entryPrice: 1.1, exitPrice: 1.102, stopPrice: 1.09, targetPrice: 1.12, volumeLots: 0.1, exitReason: 'TAKE_PROFIT', conservativeCollision: false, gapThroughStop: false, grossPnl: 20, spreadCost: 1, commissionCost: 2, slippageCost: 1 },
  { id: 2, direction: 'SHORT', entryTime: 300, exitTime: 400, entryPrice: 1.2, exitPrice: 1.201, stopPrice: 1.21, targetPrice: 1.18, volumeLots: 0.1, exitReason: 'STOP_LOSS', conservativeCollision: false, gapThroughStop: false, grossPnl: -10, spreadCost: 1, commissionCost: 2, slippageCost: 1 }
];
const result = {
  ready: true, strategySnapshotId: snapshotId, strategyContentHash: contentHash,
  symbol: 'EURUSD', timeframe: 'M15', environment: 'DEMO', accountCurrency: 'USD',
  metrics: {
    ready: true, tradeCount: 2, netProfit: 2, endingEquity: 1002, returnPercent: 0.2,
    winRatePercent: 50, expectancyPerTrade: 1, profitFactor: 16 / 14, maxDrawdownPercent: 14 / 1016 * 100,
    costs: 8,
    equityCurve: [
      { time: 200, equity: 1016, drawdownPercent: 0 },
      { time: 400, equity: 1002, drawdownPercent: 14 / 1016 * 100 }
    ]
  },
  trades, simulationCompleted: true, eligibleForBacktest: false, backtestingEnabled: false, executionEnabled: false
};
const input = {
  ownerId: 'owner_1', strategyId: 'strategy_1', idempotencyKey: 'run_1',
  snapshotId, strategyContentHash: contentHash, symbol: 'EURUSD', timeframe: 'M15',
  environment: 'DEMO', accountCurrency: 'USD', initialCapital: 1000, result, nowMs
};

test('accepts a completed report bound to the exact approved snapshot and reconciled ledger', () => {
  const checked = validateBacktestReportRecord(input);
  assert.equal(checked.valid, true);
  if (checked.valid) {
    assert.equal(checked.record.ownerId, 'owner_1');
    assert.equal(checked.record.result.metrics.tradeCount, 2);
    assert.equal(checked.record.createdAtUtc, '2027-01-02T12:00:00.000Z');
  }
});

test('rejects snapshot, content, account and disabled-gate mismatches', () => {
  assert.equal(validateBacktestReportRecord({ ...input, snapshotId: 'c'.repeat(64) }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, strategyContentHash: 'd'.repeat(64) }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, environment: 'REAL' }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, executionEnabled: true } }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, backtestingEnabled: true } }).valid, false);
});

test('rejects tampered metrics and equity curves that do not reconcile with trades', () => {
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, metrics: { ...result.metrics, netProfit: 999 } } }).valid, false);
  const changedCurve = result.metrics.equityCurve.map((point, index) => index ? { ...point, equity: 9999 } : point);
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, metrics: { ...result.metrics, equityCurve: changedCurve } } }).valid, false);
});

test('rejects unordered, malformed, oversized and financially unsafe trade ledgers', () => {
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, trades: [{ ...trades[0], exitTime: 500 }, trades[1]] } }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, trades: [{ ...trades[0], volumeLots: -1 }, trades[1]] } }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, trades: [] } }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, trades: Array(5001).fill(trades[0]) } }).valid, false);
});

test('rejects malformed identifiers, timestamps and oversized serialized reports', () => {
  assert.equal(validateBacktestReportRecord({ ...input, ownerId: '../other' }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, nowMs: NaN }).valid, false);
  assert.equal(validateBacktestReportRecord({ ...input, result: { ...result, note: 'x'.repeat(600000) } }).valid, false);
});

test('database schema enforces owner-scoped idempotency, bounded reports and query indexing', () => {
  assert.match(BACKTEST_REPORTS_TABLE_SQL, /UNIQUE \(user_id, idempotency_key\)/);
  assert.match(BACKTEST_REPORTS_TABLE_SQL, /octet_length\(result_payload::text\) <= 524288/);
  assert.match(BACKTEST_REPORTS_TABLE_SQL, /environment IN \('DEMO', 'REAL'\)/);
  assert.doesNotMatch(BACKTEST_REPORTS_TABLE_SQL, /ON DELETE CASCADE/);
  assert.match(BACKTEST_REPORTS_OWNER_INDEX_SQL, /\(user_id, strategy_id, created_at DESC, run_id DESC\)/);
});


test('persists validated reports with owner-scoped idempotency and confirms the stored payload', async () => {
  const calls: Array<{ query: string; parameters?: unknown[] }> = [];
  const db = {
    async unsafe(query: string, parameters?: unknown[]) {
      calls.push({ query, parameters });
      if (calls.length === 1) return [{ run_id: 42 }];
      return [{ run_id: 42, strategy_id: 'strategy_1', snapshot_id: snapshotId, strategy_content_hash: contentHash, same_payload: true }];
    }
  };
  const stored = await persistValidatedBacktestReport(db, input);
  assert.equal(stored.stored, true);
  assert.equal(stored.reused, false);
  assert.equal(stored.runId, '42');
  assert.equal(calls.length, 2);
  assert.match(calls[0].query, /ON CONFLICT \(user_id, idempotency_key\) DO NOTHING/);
});

test('does not claim persistence when an idempotency key is reused for a different report', async () => {
  let calls = 0;
  const db = {
    async unsafe() {
      calls++;
      return calls === 1 ? [] : [{ run_id: 42, strategy_id: 'strategy_1', snapshot_id: snapshotId, strategy_content_hash: contentHash, same_payload: false }];
    }
  };
  const stored = await persistValidatedBacktestReport(db, input);
  assert.equal(stored.stored, false);
  assert.match(stored.errors[0], /already bound to a different report/);
});

test('invalid reports never reach the database', async () => {
  let calls = 0;
  const db = { async unsafe() { calls++; return []; } };
  const stored = await persistValidatedBacktestReport(db, { ...input, result: { ...result, executionEnabled: true } });
  assert.equal(stored.stored, false);
  assert.equal(calls, 0);
});
