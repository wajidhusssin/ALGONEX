import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBacktestHistoryRequest, BACKTEST_HISTORY_DEFAULT_PAGES } from './backtestHistoryRequest.ts';

const now = Date.parse('2027-01-01T12:00:00.000Z');
const valid = { startMs: now - 30 * 24 * 60 * 60 * 1000, endMs: now, timeframe: 'M5' };

test('accepts explicit bounded historical windows and uses a fixed 500-candle page size', () => {
  const result = validateBacktestHistoryRequest(valid, now);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.request.pageSize, 500);
    assert.equal(result.request.maxPages, BACKTEST_HISTORY_DEFAULT_PAGES);
  }
});

test('rejects future, reversed, overlong and malformed historical ranges', () => {
  assert.equal(validateBacktestHistoryRequest({ ...valid, endMs: now + 1 }, now).ready, false);
  assert.equal(validateBacktestHistoryRequest({ ...valid, startMs: now }, now).ready, false);
  assert.equal(validateBacktestHistoryRequest({ ...valid, startMs: now - 181 * 86400000 }, now).ready, false);
  assert.equal(validateBacktestHistoryRequest({ ...valid, startMs: 'yesterday' }, now).ready, false);
});

test('rejects unsupported timeframe and unsafe page limits', () => {
  assert.equal(validateBacktestHistoryRequest({ ...valid, timeframe: 'TICK' }, now).ready, false);
  assert.equal(validateBacktestHistoryRequest({ ...valid, maxPages: 0 }, now).ready, false);
  assert.equal(validateBacktestHistoryRequest({ ...valid, maxPages: 121 }, now).ready, false);
  assert.equal(validateBacktestHistoryRequest({ ...valid, maxPages: 1.5 }, now).ready, false);
});
