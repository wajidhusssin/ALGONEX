import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBacktestReportHistoryPagination } from './backtestReportHistoryPagination.ts';

test('uses safe defaults for report history pagination', () => {
  assert.deepEqual(parseBacktestReportHistoryPagination(undefined, undefined), {
    valid: true, value: { limit: 20, offset: 0 }
  });
});

test('accepts bounded string pagination values', () => {
  assert.deepEqual(parseBacktestReportHistoryPagination('50', '125'), {
    valid: true, value: { limit: 50, offset: 125 }
  });
});

test('rejects invalid limits and offsets', () => {
  assert.equal(parseBacktestReportHistoryPagination('0', '0').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('51', '0').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', '-1').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20', '5001').valid, false);
  assert.equal(parseBacktestReportHistoryPagination('20.5', '0').valid, false);
  assert.equal(parseBacktestReportHistoryPagination(['20'], '0').valid, false);
});
