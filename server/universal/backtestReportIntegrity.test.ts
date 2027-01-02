import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBacktestReportIntegrityRecord, verifyBacktestReportIntegrityChain } from './backtestReportIntegrity.ts';

const base = {
  ownerId: 'owner_1', strategyId: 'strategy_1', runId: 'run_1',
  snapshotId: 'a'.repeat(64), strategyContentHash: 'b'.repeat(64),
  createdAtUtc: '2027-01-02T12:00:00.000Z',
  result: { metrics: { netProfit: 12.5, maxDrawdownPercent: 1.2 }, trades: [{ id: 1, pnl: 12.5 }] }
};

test('builds and verifies an owner-scoped report hash chain', () => {
  const first = buildBacktestReportIntegrityRecord(base, null);
  const second = buildBacktestReportIntegrityRecord({ ...base, runId: 'run_2', createdAtUtc: '2027-01-02T12:01:00.000Z' }, first.reportHash);
  const checked = verifyBacktestReportIntegrityChain([first, second]);
  assert.equal(checked.valid, true);
  assert.equal(checked.checked, 2);
  assert.equal(checked.latestHash, second.reportHash);
});

test('canonical hashing is independent of object key order', () => {
  const left = buildBacktestReportIntegrityRecord({ ...base, result: { b: 2, a: 1 } }, null);
  const right = buildBacktestReportIntegrityRecord({ ...base, result: { a: 1, b: 2 } }, null);
  assert.equal(left.reportHash, right.reportHash);
});

test('detects report payload alteration', () => {
  const record = buildBacktestReportIntegrityRecord(base, null);
  const altered = { ...record, result: { ...base.result, metrics: { netProfit: 999 } } };
  const checked = verifyBacktestReportIntegrityChain([altered]);
  assert.equal(checked.valid, false);
  assert.match(checked.errors.join(' '), /hash does not match/);
});

test('detects removed, reordered or replaced predecessor links', () => {
  const first = buildBacktestReportIntegrityRecord(base, null);
  const second = buildBacktestReportIntegrityRecord({ ...base, runId: 'run_2' }, first.reportHash);
  assert.equal(verifyBacktestReportIntegrityChain([second]).valid, false);
  assert.equal(verifyBacktestReportIntegrityChain([second, first]).valid, false);
  assert.equal(verifyBacktestReportIntegrityChain([first, { ...second, previousHash: 'c'.repeat(64) }]).valid, false);
});

test('rejects malformed identifiers, hashes, timestamps and oversized chains', () => {
  assert.throws(() => buildBacktestReportIntegrityRecord({ ...base, ownerId: '../owner' }, null));
  assert.throws(() => buildBacktestReportIntegrityRecord({ ...base, snapshotId: 'bad' }, null));
  assert.throws(() => buildBacktestReportIntegrityRecord({ ...base, createdAtUtc: '2027-01-02' }, null));
  assert.equal(verifyBacktestReportIntegrityChain(Array(100001).fill({})).valid, false);
});

test('detects duplicate run identifiers in one chain', () => {
  const first = buildBacktestReportIntegrityRecord(base, null);
  const second = buildBacktestReportIntegrityRecord({ ...base, createdAtUtc: '2027-01-02T12:01:00.000Z' }, first.reportHash);
  const checked = verifyBacktestReportIntegrityChain([first, second]);
  assert.equal(checked.valid, false);
  assert.match(checked.errors.join(' '), /duplicates a run ID/);
});
