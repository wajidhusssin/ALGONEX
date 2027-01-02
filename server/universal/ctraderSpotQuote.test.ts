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


test('fails closed for null, array, primitive and missing freshness request objects', () => {
  for (const input of [null, undefined, [], 'quote', 42, true, {}]) {
    const result = assessCTraderSpotQuoteFreshness(input);
    assert.equal(result.ready, false);
    if (!result.ready) assert.match(result.reason, /object|timestamps/);
  }
});

test('rejects malformed freshness limits without throwing', () => {
  for (const input of [
    { bidTimestamp: 99_500, askTimestamp: 100_000, now: 100_000, maxAgeMs: -1 },
    { bidTimestamp: 99_500, askTimestamp: 100_000, now: 100_000, maxSkewMs: 2_000.5 },
    { bidTimestamp: 99_500, askTimestamp: 100_000, now: 100_000, maxAgeMs: Number.MAX_SAFE_INTEGER + 1 }
  ]) {
    const result = assessCTraderSpotQuoteFreshness(input);
    assert.equal(result.ready, false);
  }
});
