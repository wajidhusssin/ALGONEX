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
