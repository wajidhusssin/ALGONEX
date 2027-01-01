import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateCTraderForexPipValue } from './ctraderForexValuation.ts';
import { extractCTraderSymbolSpecification } from './ctraderSymbolSpecification.ts';

const assets = [
  { assetId: '10', name: 'EUR' },
  { assetId: '20', name: 'USD' },
  { assetId: '30', name: 'GBP' },
  { assetId: '40', name: 'JPY' }
];
const spec = (baseAssetId: string, quoteAssetId: string, pipPosition: number, lotSize = 10_000_000) =>
  extractCTraderSymbolSpecification({ baseAssetId, quoteAssetId, pipPosition, lotSize });

test('values EURUSD pip in USD account without external conversion quote', () => {
  const result = calculateCTraderForexPipValue({
    instrumentType: 'FOREX', accountCurrency: 'USD',
    spec: spec('10', '20', 4), assets, now: 1_800_000_000_000
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.valuePerLot, 10);
    assert.equal(result.contractSize, 100_000);
    assert.equal(result.conversionRate, 1);
    assert.equal(result.conversionDirection, 'DIRECT_BID');
    assert.equal(result.tradingEnabled, false);
  }
});

test('uses direct broker bid to convert GBP pip value into USD account currency', () => {
  const result = calculateCTraderForexPipValue({
    instrumentType: 'FOREX', accountCurrency: 'USD',
    spec: spec('10', '30', 4), assets,
    conversionQuote: {
      baseCurrency: 'GBP', quoteCurrency: 'USD', bid: 1.25, ask: 1.2502,
      observedAt: 1_800_000_000_000, source: 'cTrader Open API spot'
    },
    now: 1_800_000_000_000
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.valuePerLot, 12.5);
});

test('uses reciprocal ask for inverse USDJPY conversion into USD', () => {
  const result = calculateCTraderForexPipValue({
    instrumentType: 'FOREX', accountCurrency: 'USD',
    spec: spec('10', '40', 2), assets,
    conversionQuote: {
      baseCurrency: 'USD', quoteCurrency: 'JPY', bid: 150, ask: 150.02,
      observedAt: 1_800_000_000_000, source: 'cTrader Open API spot'
    },
    now: 1_800_000_000_000
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.ok(Math.abs(result.valuePerLot - (1000 / 150.02)) < 1e-10);
});

test('blocks stale conversion quotes, non-Forex instruments and unresolved assets', () => {
  const now = 1_800_000_000_000;
  const stale = calculateCTraderForexPipValue({
    instrumentType: 'FOREX', accountCurrency: 'USD', spec: spec('10', '30', 4), assets,
    conversionQuote: { baseCurrency: 'GBP', quoteCurrency: 'USD', bid: 1.2, ask: 1.21, observedAt: now - 120_000, source: 'broker' },
    now
  });
  assert.equal(stale.ready, false);
  assert.equal(calculateCTraderForexPipValue({
    instrumentType: 'CFD', accountCurrency: 'USD', spec: spec('10', '20', 4), assets, now
  }).ready, false);
  assert.equal(calculateCTraderForexPipValue({
    instrumentType: 'FOREX', accountCurrency: 'USD', spec: spec('10', '999', 4), assets, now
  }).ready, false);
});
