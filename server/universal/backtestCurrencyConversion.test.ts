import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateConservativePriceValuePerLot, resolveConservativeCurrencyConversion } from './backtestCurrencyConversion.ts';

const now = 1_800_000_000_000;
const quote = { baseCurrency: 'EUR', quoteCurrency: 'USD', bid: 1.1, ask: 1.1002, observedAt: now - 1000, source: 'cTrader broker spot quote' };

test('uses direct bid when converting contract currency to account currency', () => {
  const result = resolveConservativeCurrencyConversion({ fromCurrency: 'EUR', toCurrency: 'USD', quote, now });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.rate, 1.1);
    assert.equal(result.direction, 'DIRECT_BID');
  }
});

test('uses reciprocal ask for inverse conversion', () => {
  const result = resolveConservativeCurrencyConversion({ fromCurrency: 'USD', toCurrency: 'EUR', quote, now });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.rate, 1 / 1.1002);
    assert.equal(result.direction, 'INVERSE_ASK');
  }
});

test('same currency needs no FX quote', () => {
  const result = resolveConservativeCurrencyConversion({ fromCurrency: 'USD', toCurrency: 'USD', quote: null, now });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.rate, 1);
});

test('blocks missing, stale, future, invalid and indirect quotes', () => {
  assert.equal(resolveConservativeCurrencyConversion({ fromCurrency: 'EUR', toCurrency: 'USD', quote: null, now }).ready, false);
  assert.equal(resolveConservativeCurrencyConversion({ fromCurrency: 'EUR', toCurrency: 'USD', quote: { ...quote, observedAt: now - 60_001 }, now }).ready, false);
  assert.equal(resolveConservativeCurrencyConversion({ fromCurrency: 'EUR', toCurrency: 'USD', quote: { ...quote, observedAt: now + 1 }, now }).ready, false);
  assert.equal(resolveConservativeCurrencyConversion({ fromCurrency: 'EUR', toCurrency: 'USD', quote: { ...quote, ask: 1 }, now }).ready, false);
  assert.equal(resolveConservativeCurrencyConversion({ fromCurrency: 'GBP', toCurrency: 'USD', quote, now }).ready, false);
});

test('calculates account currency pip value from explicit contract and FX inputs', () => {
  const conversion = resolveConservativeCurrencyConversion({ fromCurrency: 'EUR', toCurrency: 'USD', quote, now });
  assert.equal(conversion.ready, true);
  if (conversion.ready) {
    const value = calculateConservativePriceValuePerLot({ contractSize: 100_000, pipSize: 0.0001, conversion });
    assert.equal(value.ready, true);
    if (value.ready) {
      assert.equal(value.quoteCurrencyValue, 10);
      assert.equal(value.valuePerLot, 11);
      assert.equal(value.accountCurrency, 'USD');
    }
  }
});

test('refuses missing or invalid contract metadata and blocked conversion', () => {
  const blocked = resolveConservativeCurrencyConversion({ fromCurrency: 'GBP', toCurrency: 'USD', quote, now });
  assert.equal(calculateConservativePriceValuePerLot({ contractSize: 100_000, pipSize: 0.0001, conversion: blocked }).ready, false);
  const good = resolveConservativeCurrencyConversion({ fromCurrency: 'EUR', toCurrency: 'USD', quote, now });
  assert.equal(good.ready && calculateConservativePriceValuePerLot({ contractSize: 0, pipSize: 0.0001, conversion: good }).ready, false);
});

import { calculateConservativeForexPipValuePerLot } from './backtestCurrencyConversion.ts';

test('Forex pip valuation requires explicit Forex type and matching quote-to-account conversion', () => {
  const conversion = resolveConservativeCurrencyConversion({ fromCurrency: 'USD', toCurrency: 'USD', quote: null, now });
  assert.equal(conversion.ready, true);
  if (conversion.ready) {
    assert.equal(calculateConservativeForexPipValuePerLot({
      instrumentType: 'FOREX', baseCurrency: 'EUR', quoteCurrency: 'USD',
      accountCurrency: 'USD', contractSize: 100_000, pipSize: 0.0001, conversion
    }).ready, true);
    assert.equal(calculateConservativeForexPipValuePerLot({
      instrumentType: 'CFD', baseCurrency: 'EUR', quoteCurrency: 'USD',
      accountCurrency: 'USD', contractSize: 100_000, pipSize: 0.0001, conversion
    }).ready, false);
    assert.equal(calculateConservativeForexPipValuePerLot({
      instrumentType: 'FOREX', baseCurrency: 'EUR', quoteCurrency: 'GBP',
      accountCurrency: 'USD', contractSize: 100_000, pipSize: 0.0001, conversion
    }).ready, false);
  }
});


import { buildCTraderForexConversionQuote } from './backtestCurrencyConversion.ts';

test('builds a conversion quote from a fresh cTrader Forex spot event and broker asset IDs', () => {
  const result = buildCTraderForexConversionQuote({
    brokerCategoryName: 'Forex',
    baseAssetId: '10',
    quoteAssetId: '20',
    assets: [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }],
    bid: 1.1,
    ask: 1.1002,
    observedAt: now - 1000,
    now
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.deepEqual(result.quote, {
      baseCurrency: 'EUR', quoteCurrency: 'USD', bid: 1.1, ask: 1.1002,
      observedAt: now - 1000, source: 'cTrader Open API ProtoOASpotEvent'
    });
  }
});

test('blocks cTrader conversion quotes for CFDs, unresolved assets, invalid and stale timestamps or prices', () => {
  const base = {
    brokerCategoryName: 'Forex', baseAssetId: '10', quoteAssetId: '20',
    assets: [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }],
    bid: 1.1, ask: 1.1002, observedAt: now - 1000, now
  };
  assert.equal(buildCTraderForexConversionQuote({ ...base, brokerCategoryName: 'CFD' }).ready, false);
  assert.equal(buildCTraderForexConversionQuote({ ...base, quoteAssetId: '99' }).ready, false);
  assert.equal(buildCTraderForexConversionQuote({ ...base, observedAt: now + 1 }).ready, false);
  assert.equal(buildCTraderForexConversionQuote({ ...base, observedAt: now - 60_001 }).ready, false);
  assert.equal(buildCTraderForexConversionQuote({ ...base, bid: 1.2, ask: 1.1 }).ready, false);
  assert.equal(buildCTraderForexConversionQuote({ ...base, observedAt: 0 }).ready, false);
});


import { calculateCTraderForexPipValueFromSpotEvent } from './backtestCurrencyConversion.ts';

test('composes cTrader broker metadata and direct spot conversion into Forex pip value', () => {
  const result = calculateCTraderForexPipValueFromSpotEvent({
    brokerCategoryName: 'Forex', baseAssetId: '10', quoteAssetId: '20',
    assets: [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }],
    accountCurrency: 'USD', instrumentType: 'FOREX', instrumentBaseCurrency: 'EUR', instrumentQuoteCurrency: 'USD', bid: 1.1, ask: 1.1002, observedAt: now - 1000, now,
    contractSize: 100000, pipSize: 0.0001
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.valuePerLot, 10);
});

test('composes inverse spot conversion conservatively and blocks unsupported currency paths', () => {
  const inverse = calculateCTraderForexPipValueFromSpotEvent({
    brokerCategoryName: 'Forex', baseAssetId: '10', quoteAssetId: '20',
    assets: [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }],
    accountCurrency: 'EUR', instrumentType: 'FOREX', instrumentBaseCurrency: 'EUR', instrumentQuoteCurrency: 'USD', bid: 1.1, ask: 1.1002, observedAt: now - 1000, now,
    contractSize: 100000, pipSize: 0.0001
  });
  assert.equal(inverse.ready, true);
  if (inverse.ready) assert.ok(Math.abs(inverse.valuePerLot - (10 / 1.1002)) < 1e-12);
  const blocked = calculateCTraderForexPipValueFromSpotEvent({
    brokerCategoryName: 'Forex', baseAssetId: '10', quoteAssetId: '20',
    assets: [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }],
    accountCurrency: 'GBP', instrumentType: 'FOREX', instrumentBaseCurrency: 'EUR', instrumentQuoteCurrency: 'USD', bid: 1.1, ask: 1.1002, observedAt: now - 1000, now,
    contractSize: 100000, pipSize: 0.0001
  });
  assert.equal(blocked.ready, false);
});


test('does not confuse conversion-pair currencies with the valued instrument currencies', () => {
  const result = calculateCTraderForexPipValueFromSpotEvent({
    brokerCategoryName: 'Forex', baseAssetId: '30', quoteAssetId: '40',
    assets: [{ assetId: '30', name: 'USD' }, { assetId: '40', name: 'EUR' }],
    accountCurrency: 'EUR', instrumentType: 'FOREX',
    instrumentBaseCurrency: 'GBP', instrumentQuoteCurrency: 'USD',
    bid: 0.92, ask: 0.9202, observedAt: now - 1000, now,
    contractSize: 100000, pipSize: 0.0001
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.ok(Math.abs(result.valuePerLot - 9.2) < 1e-10);
  const mismatched = calculateCTraderForexPipValueFromSpotEvent({
    brokerCategoryName: 'Forex', baseAssetId: '30', quoteAssetId: '40',
    assets: [{ assetId: '30', name: 'USD' }, { assetId: '40', name: 'EUR' }],
    accountCurrency: 'EUR', instrumentType: 'FOREX',
    instrumentBaseCurrency: 'GBP', instrumentQuoteCurrency: 'GBP',
    bid: 0.92, ask: 0.9202, observedAt: now - 1000, now,
    contractSize: 100000, pipSize: 0.0001
  });
  assert.equal(mismatched.ready, false);
});


test('rejects invalid current time even when no currency conversion is needed', () => {
  for (const invalidNow of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN]) {
    const result = resolveConservativeCurrencyConversion({
      fromCurrency: 'USD', toCurrency: 'USD', quote: null, now: invalidNow
    });
    assert.equal(result.ready, false);
  }
});

test('malformed runtime currency and quote metadata fail closed without throwing', () => {
  const malformedInputs = [
    { fromCurrency: null, toCurrency: 'USD', quote, now },
    { fromCurrency: 'EUR', toCurrency: null, quote, now },
    { fromCurrency: 'EUR', toCurrency: 'USD', quote: { ...quote, baseCurrency: null }, now },
    { fromCurrency: 'EUR', toCurrency: 'USD', quote: { ...quote, quoteCurrency: 42 }, now },
    { fromCurrency: 'EUR', toCurrency: 'USD', quote: null, now: 1.5 }
  ] as any[];
  for (const input of malformedInputs) {
    assert.doesNotThrow(() => {
      assert.equal(resolveConservativeCurrencyConversion(input).ready, false);
    });
  }
});

test('requires positive safe-integer broker quote timestamps', () => {
  for (const observedAt of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const result = resolveConservativeCurrencyConversion({
      fromCurrency: 'EUR', toCurrency: 'USD', quote: { ...quote, observedAt }, now
    });
    assert.equal(result.ready, false);
  }
});
