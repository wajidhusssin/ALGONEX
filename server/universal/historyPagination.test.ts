import test from 'node:test';
import assert from 'node:assert/strict';
import { isCTraderHistoryRangeComplete } from './historyPagination.ts';

const fromTimestampMs = Date.UTC(2026, 6, 1);
test('does not infer completeness from a short page when hasMore is absent', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 12, oldestCandleTimeSeconds: Date.UTC(2026, 11, 1) / 1000,
    fromTimestampMs
  }), false);
});
test('continues paging when broker explicitly reports more history', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 12, oldestCandleTimeSeconds: Date.UTC(2026, 11, 1) / 1000,
    fromTimestampMs, hasMore: true
  }), false);
});
test('does not accept end-of-history when the requested start boundary is still missing', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 12, oldestCandleTimeSeconds: Date.UTC(2026, 11, 1) / 1000,
    fromTimestampMs, hasMore: false
  }), false);
});
test('accepts end-of-history when the oldest candle reaches the requested boundary', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 12, oldestCandleTimeSeconds: fromTimestampMs / 1000,
    fromTimestampMs, hasMore: false
  }), true);
});
test('accepts reaching the requested range boundary', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 12, oldestCandleTimeSeconds: fromTimestampMs / 1000,
    fromTimestampMs
  }), true);
});
test('does not treat an empty broker page as proof that the requested range is covered', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 0, oldestCandleTimeSeconds: null, fromTimestampMs
  }), false);
});

test('rejects malformed row counts and requested boundaries', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: Number.NaN, oldestCandleTimeSeconds: fromTimestampMs / 1000, fromTimestampMs
  }), false);
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 1, oldestCandleTimeSeconds: fromTimestampMs / 1000, fromTimestampMs: Number.NaN
  }), false);
});
test('does not mark non-empty malformed pages complete', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 12, oldestCandleTimeSeconds: null, fromTimestampMs
  }), false);
});
