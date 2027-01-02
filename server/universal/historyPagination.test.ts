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
test('accepts an empty broker page as end of available history', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 0, oldestCandleTimeSeconds: null, fromTimestampMs
  }), true);
});
test('does not mark non-empty malformed pages complete', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 12, oldestCandleTimeSeconds: null, fromTimestampMs
  }), false);
});

test('rejects malformed runtime pagination objects and counts', () => {
  assert.equal(isCTraderHistoryRangeComplete(null as any), false);
  assert.equal(isCTraderHistoryRangeComplete([] as any), false);
  for (const rowCount of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(isCTraderHistoryRangeComplete({
      rowCount, oldestCandleTimeSeconds: null, fromTimestampMs
    }), false);
  }
});

test('rejects invalid requested-range timestamps', () => {
  for (const timestamp of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(isCTraderHistoryRangeComplete({
      rowCount: 0, oldestCandleTimeSeconds: null, fromTimestampMs: timestamp
    }), false);
  }
});

test('does not treat an empty page with hasMore as complete', () => {
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 0, oldestCandleTimeSeconds: null, fromTimestampMs, hasMore: true
  }), false);
  assert.equal(isCTraderHistoryRangeComplete({
    rowCount: 0, oldestCandleTimeSeconds: null, fromTimestampMs, hasMore: 'false' as any
  }), false);
});

test('rejects malformed or unsafe oldest candle timestamps', () => {
  for (const oldestCandleTimeSeconds of [0, -1, 1.5, Number.MAX_SAFE_INTEGER, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(isCTraderHistoryRangeComplete({
      rowCount: 1, oldestCandleTimeSeconds, fromTimestampMs
    }), false);
  }
});
