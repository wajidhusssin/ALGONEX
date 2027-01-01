import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCTraderSymbolSpecification, extractCTraderSymbolSpecification } from './ctraderSymbolSpecification.ts';

test('preserves broker-reported contract fields without guessing missing values', () => {
  const spec = extractCTraderSymbolSpecification({
    digits: 5, pipPosition: 4, lotSize: 100000,
    minVolume: 1000, maxVolume: 10000000, stepVolume: 1000,
    commission: 0.5, commissionType: 1
  });
  assert.equal(spec.digits, 5);
  assert.equal(spec.lotSize, 100000);
  assert.equal(spec.slippage, null);
  assert.equal(spec.source, 'cTrader Open API symbol metadata');
});
test('blocks sizing readiness when essential broker specifications are missing', () => {
  const spec = extractCTraderSymbolSpecification({ digits: 5, lotSize: 100000 });
  const result = assessCTraderSymbolSpecification(spec);
  assert.equal(result.completeForSizing, false);
  assert.ok(result.missing.includes('pipPosition'));
  assert.ok(result.missing.includes('stepVolume'));
  assert.equal(result.tradingEnabled, false);
});
test('accepts complete positive broker sizing fields without enabling trading', () => {
  const spec = extractCTraderSymbolSpecification({
    digits: 5, pipPosition: 4, lotSize: 100000,
    minVolume: 1000, maxVolume: 10000000, stepVolume: 1000
  });
  const result = assessCTraderSymbolSpecification(spec);
  assert.equal(result.completeForSizing, true);
  assert.equal(result.tradingEnabled, false);
  assert.equal(result.backtestingEnabled, false);
});
test('rejects malformed volume ranges and non-positive sizing fields', () => {
  const spec = extractCTraderSymbolSpecification({
    digits: 5, pipPosition: 4, lotSize: 0,
    minVolume: 10000, maxVolume: 1000, stepVolume: 0
  });
  const result = assessCTraderSymbolSpecification(spec);
  assert.equal(result.completeForSizing, false);
  assert.ok(result.missing.includes('validVolumeRange'));
  assert.ok(result.missing.includes('validVolumeStep'));
  assert.ok(result.missing.includes('validLotSize'));
});
test('does not treat non-numeric broker values as valid specifications', () => {
  const spec = extractCTraderSymbolSpecification({
    digits: 'five', pipPosition: 'x', lotSize: 'unknown',
    minVolume: 'n/a', maxVolume: null, stepVolume: undefined
  });
  assert.equal(spec.digits, null);
  assert.equal(spec.lotSize, null);
  assert.equal(assessCTraderSymbolSpecification(spec).completeForSizing, false);
});
