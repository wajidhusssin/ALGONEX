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

test('rechecks quote age at the readiness decision with a strict 15-second limit', () => {
  const capturedAt = 100_000;
  assert.equal(assessCTraderSpotQuoteFreshness({
    bidTimestamp: capturedAt, askTimestamp: capturedAt,
    now: 115_000, maxAgeMs: 15_000, maxSkewMs: 0
  }).ready, true);
  const agedDuringPreflight = assessCTraderSpotQuoteFreshness({
    bidTimestamp: capturedAt, askTimestamp: capturedAt,
    now: 115_001, maxAgeMs: 15_000, maxSkewMs: 0
  });
  assert.equal(agedDuringPreflight.ready, false);
  if (!agedDuringPreflight.ready) assert.match(agedDuringPreflight.reason, /stale/);

  // A recently updated ask must not hide an older carried-forward bid side.
  const staleBidWithFreshAsk = assessCTraderSpotQuoteFreshness({
    bidTimestamp: 99_000, askTimestamp: 114_000,
    now: 115_000, maxAgeMs: 15_000, maxSkewMs: 2_000
  });
  assert.equal(staleBidWithFreshAsk.ready, false);
  if (!staleBidWithFreshAsk.ready) assert.match(staleBidWithFreshAsk.reason, /stale/);
});

test('normalizes only positive finite broker spot prices at valid precision', async () => {
  const { normalizeCTraderSpotPrice } = await import('./ctraderSpotQuote.ts');
  assert.equal(normalizeCTraderSpotPrice(123456, 5), 1.23456);
  assert.equal(normalizeCTraderSpotPrice('123456', 5), 1.23456);
  for (const raw of [0, -1, NaN, Infinity, -Infinity, null, undefined, true, '', '   ', 'not-a-price']) {
    assert.equal(normalizeCTraderSpotPrice(raw, 5), null);
  }
  for (const digits of [-1, 9, 1.5, NaN]) {
    assert.equal(normalizeCTraderSpotPrice(123456, digits), null);
  }
  assert.equal(normalizeCTraderSpotPrice(1, 8), null);
});
