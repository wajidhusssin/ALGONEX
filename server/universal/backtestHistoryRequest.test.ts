import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBacktestHistoryRequest, BACKTEST_HISTORY_DEFAULT_PAGES, estimateBacktestHistoryPages } from './backtestHistoryRequest.ts';

const now = Date.parse('2027-01-01T12:00:00.000Z');
const valid = { startMs: now - 30 * 24 * 60 * 60 * 1000, endMs: now, timeframe: 'M5' };

test('accepts bounded history and sizes the page budget by timeframe and range', () => {
  const result = validateBacktestHistoryRequest(valid, now);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.request.pageSize, 500);
    assert.equal(result.request.maxPages, BACKTEST_HISTORY_DEFAULT_PAGES);
    assert.equal(result.request.estimatedRequiredPages, estimateBacktestHistoryPages(valid.startMs, valid.endMs, 'M5'));
  }
  const longM5 = validateBacktestHistoryRequest({ ...valid, startMs: now - 180 * 86400000 }, now);
  assert.equal(longM5.ready, true);
  if (longM5.ready) assert.ok(longM5.request.maxPages > BACKTEST_HISTORY_DEFAULT_PAGES);
  const weeklyEstimate = estimateBacktestHistoryPages(now - 180 * 86400000, now, 'W1');
  assert.equal(weeklyEstimate, 3);
});

test('rejects M1 ranges whose estimated complete history exceeds the broker page ceiling', () => {
  const longM1 = validateBacktestHistoryRequest({
    startMs: now - 180 * 86400000, endMs: now, timeframe: 'M1'
  }, now);
  assert.equal(longM1.ready, false);
  assert.match(longM1.errors.join(' '), /above the safe 120-page limit/);
});

test('rejects explicit page budgets that cannot reasonably cover the requested range', () => {
  const tooSmall = validateBacktestHistoryRequest({ ...valid, maxPages: 1 }, now);
  assert.equal(tooSmall.ready, false);
  assert.match(tooSmall.errors.join(' '), /page limit is too small/);
  const sufficient = validateBacktestHistoryRequest({ ...valid, maxPages: 20 }, now);
  assert.equal(sufficient.ready, true);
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
