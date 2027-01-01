import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCTraderSpotQuoteFreshness } from './ctraderSpotQuote.ts';

test('accepts two recent bid and ask updates within the side-skew limit', () => {
  const result = assessCTraderSpotQuoteFreshness({
    bidTimestamp: 99_500, askTimestamp: 100_000, now: 100_000
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.sideSkewMs, 500);
    assert.equal(result.latestTimestamp, 100_000);
  }
});

test('rejects a fresh latest event when the carried-forward opposite side is stale', () => {
  const result = assessCTraderSpotQuoteFreshness({
    bidTimestamp: 10_000, askTimestamp: 99_500, now: 100_000
  });
  assert.equal(result.ready, false);
  assert.match(result.reason, /stale/);
});

test('rejects bid and ask updates outside the allowed timestamp skew', () => {
  const result = assessCTraderSpotQuoteFreshness({
    bidTimestamp: 97_999, askTimestamp: 100_000, now: 100_000
  });
  assert.equal(result.ready, false);
  assert.match(result.reason, /too far apart/);
});

test('rejects missing, invalid and future quote-side timestamps', () => {
  for (const input of [
    { bidTimestamp: null, askTimestamp: 100_000, now: 100_000 },
    { bidTimestamp: 100_000.5, askTimestamp: 100_000, now: 100_000 },
    { bidTimestamp: 100_001, askTimestamp: 100_000, now: 100_000 }
  ]) {
    assert.equal(assessCTraderSpotQuoteFreshness(input).ready, false);
  }
});
