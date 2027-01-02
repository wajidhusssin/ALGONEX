import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateCTraderForexPipValue, assessCTraderForexValuationQuoteCoherence } from './ctraderForexValuation.ts';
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


import { selectCTraderConversionSymbol } from './ctraderForexValuation.ts';

test('selects exact direct or inverse broker Forex conversion symbols by asset IDs', () => {
  const symbols = [
    { name: 'GBPUSD', instrumentClassification: { instrumentType: 'FOREX' }, assetMetadata: { ready: true, base: { currencyCode: 'GBP' }, quote: { currencyCode: 'USD' } } },
    { name: 'XAUUSD', instrumentClassification: { instrumentType: 'UNSUPPORTED' }, assetMetadata: { ready: true, base: { currencyCode: 'XAU' }, quote: { currencyCode: 'USD' } } }
  ];
  assert.equal(selectCTraderConversionSymbol(symbols, 'GBP', 'USD').symbolName, 'GBPUSD');
  const inverse = selectCTraderConversionSymbol(symbols, 'USD', 'GBP');
  assert.equal(inverse.ready, true);
  if (inverse.ready) assert.equal(inverse.direction, 'INVERSE');
});

test('blocks missing, unsupported and ambiguous broker conversion symbols', () => {
  const forex = { name: 'EURUSD', instrumentClassification: { instrumentType: 'FOREX' }, assetMetadata: { ready: true, base: { currencyCode: 'EUR' }, quote: { currencyCode: 'USD' } } };
  assert.equal(selectCTraderConversionSymbol([], 'EUR', 'USD').ready, false);
  assert.equal(selectCTraderConversionSymbol([{ ...forex, instrumentClassification: { instrumentType: 'UNSUPPORTED' } }], 'EUR', 'USD').ready, false);
  assert.equal(selectCTraderConversionSymbol([forex, { ...forex, name: 'EURUSD.raw' }], 'EUR', 'USD').ready, false);
});


test('requires position and conversion quotes to be temporally coherent', () => {
  const now = 1_800_000_000_000;
  assert.equal(assessCTraderForexValuationQuoteCoherence({
    positionQuoteObservedAt: now, conversionQuoteObservedAt: now - 2_000
  }).ready, true);
  const skewed = assessCTraderForexValuationQuoteCoherence({
    positionQuoteObservedAt: now, conversionQuoteObservedAt: now - 2_001
  });
  assert.equal(skewed.ready, false);
  if (!skewed.ready) assert.equal(skewed.skewMs, 2_001);
  assert.equal(assessCTraderForexValuationQuoteCoherence({
    positionQuoteObservedAt: 0, conversionQuoteObservedAt: now
  }).ready, false);
  assert.equal(assessCTraderForexValuationQuoteCoherence({
    positionQuoteObservedAt: now, conversionQuoteObservedAt: now, maxSkewMs: 0
  }).ready, false);
});


import { assessCTraderPortfolioQuoteFreshness } from './ctraderForexValuation.ts';

test('rechecks every portfolio market quote at the final sizing decision', () => {
  const now = 1_800_000_000_000;
  const fresh = assessCTraderPortfolioQuoteFreshness({
    now,
    observations: [
      { label: 'Proposed symbol', observedAt: now - 58_000 },
      { label: 'Existing position EURUSD', observedAt: now - 30_000 }
    ]
  });
  assert.equal(fresh.ready, true);
  if (fresh.ready) {
    assert.equal(fresh.quoteCount, 2);
    assert.equal(fresh.oldestObservedAt, now - 58_000);
    assert.equal(fresh.newestObservedAt, now - 30_000);
    assert.equal(fresh.snapshotSkewMs, 28_000);
    assert.equal(fresh.maxObservedAgeMs, 58_000);
  }
  const stale = assessCTraderPortfolioQuoteFreshness({
    now,
    observations: [
      { label: 'Proposed symbol', observedAt: now - 58_001 },
      { label: 'Existing position EURUSD', observedAt: now - 30_000 }
    ]
  });
  assert.equal(stale.ready, false);
  assert.match(stale.reason, /Proposed symbol quote became stale/);
});

test('rejects future and missing portfolio quote timestamps', () => {
  const now = 1_800_000_000_000;
  for (const observedAt of [now + 1, null, '1800000000000']) {
    assert.equal(assessCTraderPortfolioQuoteFreshness({
      now, observations: [{ label: 'EURUSD', observedAt }]
    }).ready, false);
  }
});


test('rejects sparse and malformed broker conversion catalogues without throwing', () => {
  const sparse = new Array(1);
  assert.equal(selectCTraderConversionSymbol(sparse, 'EUR', 'USD').ready, false);
  for (const catalogue of [null, {}, [null], ['EURUSD'], [{ instrumentClassification: {}, assetMetadata: null }]]) {
    assert.equal(selectCTraderConversionSymbol(catalogue, 'EUR', 'USD').ready, false);
  }
});

test('does not invoke accessor-backed broker symbol metadata', () => {
  let called = false;
  const row = {
    assetMetadata: { ready: true, base: { currencyCode: 'EUR' }, quote: { currencyCode: 'USD' } }
  } as Record<string, unknown>;
  Object.defineProperty(row, 'instrumentClassification', {
    enumerable: true,
    get() { called = true; return { instrumentType: 'FOREX' }; }
  });
  assert.equal(selectCTraderConversionSymbol([row], 'EUR', 'USD').ready, false);
  assert.equal(called, false);
});

test('rejects malformed Forex asset currencies and oversized catalogues', () => {
  const malformed = {
    instrumentClassification: { instrumentType: 'FOREX' },
    assetMetadata: { ready: true, base: { currencyCode: 'EURO' }, quote: { currencyCode: 'USD' } }
  };
  assert.equal(selectCTraderConversionSymbol([malformed], 'EUR', 'USD').ready, false);
  assert.equal(selectCTraderConversionSymbol(new Array(20_001).fill({}), 'EUR', 'USD').ready, false);
});

test('contains proxy inspection failures and malformed currency arguments', () => {
  const hostile = new Proxy([], {
    getOwnPropertyDescriptor() { throw new Error('blocked'); }
  });
  assert.equal(selectCTraderConversionSymbol(hostile, 'EUR', 'USD').ready, false);
  assert.equal(selectCTraderConversionSymbol([], 'EURO', 'USD').ready, false);
});
