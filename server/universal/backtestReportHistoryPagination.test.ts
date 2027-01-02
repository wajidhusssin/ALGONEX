import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBacktestReportHistoryPagination } from './backtestReportHistoryPagination.ts';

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
