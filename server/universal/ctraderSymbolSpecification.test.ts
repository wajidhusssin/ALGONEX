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

import { deriveCTraderPipSize, normalizeCTraderVolumeLimits } from './ctraderSymbolSpecification.ts';

test('normalizes cTrader cent-denominated volume limits into standard lots', () => {
  const spec = extractCTraderSymbolSpecification({
    digits: 5, pipPosition: 4, lotSize: 10_000_000,
    minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000,
    baseAssetId: 1, quoteAssetId: 2
  });
  const result = normalizeCTraderVolumeLimits(spec);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.minLots, 0.01);
    assert.equal(result.maxLots, 100);
    assert.equal(result.stepLots, 0.01);
    assert.deepEqual(result.rawCents, { lotSize: 10_000_000, minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000 });
  }
  assert.equal(spec.baseAssetId, '1');
  assert.equal(spec.quoteAssetId, '2');
  assert.equal(spec.volumeUnit, 'CTRADER_CENTS');
});

test('blocks volume normalization when lot size or raw broker limits are absent or unsafe', () => {
  const missing = extractCTraderSymbolSpecification({ minVolume: 100, maxVolume: 1000, stepVolume: 100 });
  assert.equal(normalizeCTraderVolumeLimits(missing).ready, false);
  const unsafe = extractCTraderSymbolSpecification({
    lotSize: Number.MAX_SAFE_INTEGER + 1, minVolume: 1, maxVolume: 10, stepVolume: 1
  });
  assert.equal(normalizeCTraderVolumeLimits(unsafe).ready, false);
});

test('derives pip size only from explicit valid broker pipPosition', () => {
  const spec = extractCTraderSymbolSpecification({ pipPosition: 4 });
  const result = deriveCTraderPipSize(spec);
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.pipSize, 0.0001);
  assert.equal(deriveCTraderPipSize(extractCTraderSymbolSpecification({})).ready, false);
});


import { resolveCTraderAsset, resolveCTraderSymbolAssets } from './ctraderSymbolSpecification.ts';

test('resolves account currency only from exact broker asset ID mapping', () => {
  const assets = [{ assetId: '1', name: 'USD' }, { assetId: '2', name: 'EUR' }];
  assert.equal(resolveCTraderAsset('1', assets).currencyCode, 'USD');
  assert.equal(resolveCTraderAsset('2', assets).currencyCode, 'EUR');
  assert.equal(resolveCTraderAsset('3', assets).ready, false);
  assert.equal(resolveCTraderAsset('01', assets).ready, false);
});

test('rejects ambiguous, missing and non-currency broker asset mappings', () => {
  assert.equal(resolveCTraderAsset('1', [{ assetId: '1', name: 'USD' }, { assetId: 1, name: 'EUR' }]).ready, false);
  assert.equal(resolveCTraderAsset('1', [{ assetId: '1', name: 'Gold' }]).currencyCode, null);
  assert.equal(resolveCTraderAsset('1', null).ready, false);
});

test('resolves symbol base and quote currencies from broker asset identifiers', () => {
  const spec = extractCTraderSymbolSpecification({ baseAssetId: '10', quoteAssetId: '20' });
  const result = resolveCTraderSymbolAssets(spec, [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }]);
  assert.equal(result.ready, true);
  assert.equal(result.base.currencyCode, 'EUR');
  assert.equal(result.quote.currencyCode, 'USD');
  assert.equal(result.tradingEnabled, false);
});


import { assessCTraderForexSizingReadiness } from './ctraderSymbolSpecification.ts';

test('blocks Forex sizing without explicit instrument type and contract size', () => {
  const spec = extractCTraderSymbolSpecification({
    baseAssetId: '10', quoteAssetId: '20', pipPosition: 4,
    lotSize: 10_000_000, minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000
  });
  const result = assessCTraderForexSizingReadiness({
    instrumentType: null,
    accountCurrency: { ready: true, currencyCode: 'USD' },
    spec,
    assets: [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }]
  });
  assert.equal(result.ready, false);
  assert.equal(result.checks.explicitForexType, false);
  assert.equal(result.checks.contractSize, false);
  assert.ok(result.missing.includes('explicitForexType'));
  assert.equal(result.tradingEnabled, false);
});

test('requires exact broker-proven account and symbol currencies for Forex readiness', () => {
  const spec = extractCTraderSymbolSpecification({
    baseAssetId: '10', quoteAssetId: '20', pipPosition: 4,
    lotSize: 10_000_000, minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000
  });
  const result = assessCTraderForexSizingReadiness({
    instrumentType: 'FOREX',
    accountCurrency: { ready: false, currencyCode: null },
    spec,
    assets: [{ assetId: '10', name: 'EUR' }]
  });
  assert.equal(result.ready, false);
  assert.equal(result.accountCurrency, null);
  assert.equal(result.baseCurrency, 'EUR');
  assert.equal(result.quoteCurrency, null);
});

test('rejects unsafe numeric asset IDs rather than accepting rounded identity', () => {
  const spec = extractCTraderSymbolSpecification({ baseAssetId: Number.MAX_SAFE_INTEGER + 1, quoteAssetId: '20' });
  assert.equal(spec.baseAssetId, null);
});
