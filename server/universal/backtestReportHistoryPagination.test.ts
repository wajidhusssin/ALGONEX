import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBacktestReportHistoryQuery, parseBacktestReportHistoryPagination } from './backtestReportHistoryPagination.ts';

test('uses safe defaults for report history pagination', () => {
  assert.deepEqual(parseBacktestReportHistoryPagination(undefined, undefined), {
    valid: true, value: { limit: 20, offset: 0, cursor: null }
  });
});

test('accepts bounded legacy offset pagination values', () => {
  assert.deepEqual(parseBacktestReportHistoryPagination('50', '125'), {
    valid: true, value: { limit: 50, offset: 125, cursor: null }
  });
});

test('accepts a canonical keyset cursor without an offset', () => {
  assert.deepEqual(parseBacktestReportHistoryPagination('20', undefined, '2027-01-02T10:00:00.000Z', '123'), {
    valid: true, value: { limit: 20, offset: 0, cursor: { createdAtUtc: '2027-01-02T10:00:00.000Z', runId: '123' } }
  });
});

test('rejects malformed, partial and non-canonical cursors', () => {
  assert.equal(parseBacktestReportHistoryPagination('20', undefined, '2027-01-02', '123').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', undefined, '2027-01-02T10:00:00.000Z', undefined).valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', undefined, '2027-02-30T10:00:00.000Z', '123').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', undefined, '2027-01-02T10:00:00.000Z', '0').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', undefined, '2027-01-02T10:00:00.000Z', '9223372036854775807').valid, true);
  assert.equal(parseBacktestReportHistoryPagination('20', undefined, '2027-01-02T10:00:00.000Z', '9223372036854775808').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', '0', '2027-01-02T10:00:00.000Z', '123').valid, false);
});

test('rejects invalid limits and bounded legacy offsets', () => {
  assert.equal(parseBacktestReportHistoryPagination('0', '0').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('51', '0').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', '-1').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', '5001').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20.5', '0').valid, false);
  assert.equal(parseBacktestReportHistoryPagination(['20'], '0').valid, false);
});


test('builds cursor queries with a descending tuple boundary and bound values', () => {
  const parsed = parseBacktestReportHistoryPagination('20', undefined, '2027-01-02T10:00:00.000Z', '123');
  assert.equal(parsed.valid, true);
  if (!parsed.valid) return;
  const built = buildBacktestReportHistoryQuery('owner-1', 'strategy-1', parsed.value);
  assert.match(built.query, /\(created_at, run_id\) < \(\$3::timestamptz, \$4::bigint\)/);
  assert.match(built.query, /ORDER BY created_at DESC, run_id DESC LIMIT \$5$/);
  assert.deepEqual(built.parameters, ['owner-1', 'strategy-1', '2027-01-02T10:00:00.000Z', '123', 21]);
  assert.equal(built.query.includes('owner-1'), false);
  assert.equal(built.query.includes('strategy-1'), false);
});

test('keeps legacy offset queries bounded and parameterized', () => {
  const parsed = parseBacktestReportHistoryPagination('50', '125');
  assert.equal(parsed.valid, true);
  if (!parsed.valid) return;
  const built = buildBacktestReportHistoryQuery('owner-1', 'strategy-1', parsed.value);
  assert.match(built.query, /ORDER BY created_at DESC, run_id DESC LIMIT \$3 OFFSET \$4$/);
  assert.deepEqual(built.parameters, ['owner-1', 'strategy-1', 51, 125]);
});
