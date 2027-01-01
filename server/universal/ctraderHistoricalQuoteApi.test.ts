import test from 'node:test';
import assert from 'node:assert/strict';
import { getCTraderHistoricalBidAskQuotes } from './ctraderOpenApi.ts';

const now = Date.now();

test('rejects unsafe account identifiers before connecting to cTrader', async () => {
  await assert.rejects(() => getCTraderHistoricalBidAskQuotes('token', 'not-an-account', 'EURUSD', 'DEMO', now - 1_000, now));
  await assert.rejects(() => getCTraderHistoricalBidAskQuotes('token', '999999999999999999999999', 'EURUSD', 'DEMO', now - 1_000, now));
});

test('rejects malformed symbols and invalid time windows before broker access', async () => {
  await assert.rejects(() => getCTraderHistoricalBidAskQuotes('token', '12345', 'bad symbol', 'DEMO', now - 1_000, now));
  await assert.rejects(() => getCTraderHistoricalBidAskQuotes('token', '12345', 'EURUSD', 'DEMO', now + 1, now + 2));
  await assert.rejects(() => getCTraderHistoricalBidAskQuotes('token', '12345', 'EURUSD', 'DEMO', now - 181 * 24 * 60 * 60 * 1000, now));
});

test('rejects invalid quote-side skew before broker access', async () => {
  await assert.rejects(() => getCTraderHistoricalBidAskQuotes('token', '12345', 'EURUSD', 'DEMO', now - 1_000, now, -1));
  await assert.rejects(() => getCTraderHistoricalBidAskQuotes('token', '12345', 'EURUSD', 'DEMO', now - 1_000, now, 1.5));
});
