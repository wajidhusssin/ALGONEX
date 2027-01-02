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


import { classifyCTraderInstrument } from './ctraderSymbolSpecification.ts';

test('classifies Forex only from exact broker category metadata', () => {
  const forex = classifyCTraderInstrument('Forex');
  assert.equal(forex.ready, true);
  assert.equal(forex.instrumentType, 'FOREX');
  assert.equal(forex.source, 'cTrader Open API ProtoOASymbolCategoryListRes');
  assert.equal(forex.tradingEnabled, false);
  assert.equal(forex.backtestingEnabled, false);
});

test('blocks Forex classification for other, missing, or guessed category labels', () => {
  for (const category of ['FX', 'Forex Majors', 'CFD', 'Indices', 'Metals', '', null, undefined]) {
    const result = classifyCTraderInstrument(category);
    assert.equal(result.ready, false);
    assert.equal(result.instrumentType, 'UNSUPPORTED');
  }
});


import { assessCTraderForexSizingReadiness } from './ctraderSymbolSpecification.ts';

test('allows Forex metadata readiness when broker lotSize, currencies and category all resolve', () => {
  const spec = extractCTraderSymbolSpecification({
    baseAssetId: '10', quoteAssetId: '20', pipPosition: 4,
    lotSize: 10_000_000, minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000
  });
  const result = assessCTraderForexSizingReadiness({
    instrumentType: 'FOREX',
    accountCurrency: { ready: true, currencyCode: 'USD' },
    spec,
    assets: [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }]
  });
  assert.equal(result.ready, true);
  assert.equal(result.checks.explicitForexType, true);
  assert.equal(result.checks.accountCurrency, true);
  assert.equal(result.checks.symbolCurrencies, true);
  assert.equal(result.checks.contractSize, true);
  assert.equal(result.contractSize.contractSize, 100_000);
  assert.equal(result.tradingEnabled, false);
});

test('rejects unsafe numeric broker asset IDs and rounded asset-list identifiers', () => {
  const spec = extractCTraderSymbolSpecification({ baseAssetId: Number.MAX_SAFE_INTEGER + 1, quoteAssetId: '20' });
  assert.equal(spec.baseAssetId, null);
  assert.equal(resolveCTraderAsset('9007199254740992', [{ assetId: Number.MAX_SAFE_INTEGER + 1, name: 'USD' }]).ready, false);
});


import { deriveCTraderForexContractSize } from './ctraderSymbolSpecification.ts';

test('derives Forex contract size from broker lotSize cents without a fixed lot assumption', () => {
  const spec = extractCTraderSymbolSpecification({ lotSize: 10_000_000 });
  const result = deriveCTraderForexContractSize({ instrumentType: 'FOREX', spec });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.contractSize, 100_000);
    assert.equal(result.rawLotSizeCents, 10_000_000);
    assert.equal(result.unit, 'BASE_ASSET_UNITS_PER_LOT');
  }
});

test('blocks contract size derivation for non-Forex or absent and unsafe lotSize', () => {
  const spec = extractCTraderSymbolSpecification({ lotSize: 10_000_000 });
  assert.equal(deriveCTraderForexContractSize({ instrumentType: 'CFD', spec }).ready, false);
  assert.equal(deriveCTraderForexContractSize({ instrumentType: 'FOREX', spec: extractCTraderSymbolSpecification({}) }).ready, false);
  assert.equal(deriveCTraderForexContractSize({ instrumentType: 'FOREX', spec: extractCTraderSymbolSpecification({ lotSize: Number.MAX_SAFE_INTEGER + 1 }) }).ready, false);
});


test('keeps Forex sizing blocked when broker lotSize is absent', () => {
  const spec = extractCTraderSymbolSpecification({
    baseAssetId: '10', quoteAssetId: '20', pipPosition: 4,
    minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000
  });
  const result = assessCTraderForexSizingReadiness({
    instrumentType: 'FOREX',
    accountCurrency: { ready: true, currencyCode: 'USD' },
    spec,
    assets: [{ assetId: '10', name: 'EUR' }, { assetId: '20', name: 'USD' }]
  });
  assert.equal(result.ready, false);
  assert.equal(result.checks.contractSize, false);
  assert.ok(result.missing.includes('contractSize'));
});


test('extracts symbol fields without invoking accessor-backed broker metadata', () => {
  let getterCalls = 0;
  const symbol = Object.defineProperty({ pipPosition: 4, lotSize: 100000 }, 'digits', {
    enumerable: true,
    get() { getterCalls += 1; throw new Error('getter must not run'); }
  });
  const spec = extractCTraderSymbolSpecification(symbol);
  assert.equal(spec.digits, null);
  assert.equal(spec.pipPosition, 4);
  assert.equal(getterCalls, 0);
});

test('fails closed for malformed symbol containers', () => {
  for (const input of [null, undefined, 7, 'EURUSD', [], new Date()]) {
    const spec = extractCTraderSymbolSpecification(input);
    assert.equal(spec.digits, null);
    assert.equal(spec.lotSize, null);
    assert.equal(assessCTraderSymbolSpecification(spec).completeForSizing, false);
  }
});

test('does not invoke getters while resolving broker asset identifiers or names', () => {
  let getterCalls = 0;
  const asset = Object.defineProperties({}, {
    assetId: { enumerable: true, get() { getterCalls += 1; throw new Error('assetId getter must not run'); } },
    name: { enumerable: true, get() { getterCalls += 1; throw new Error('name getter must not run'); } }
  });
  assert.equal(resolveCTraderAsset('1', [asset]).ready, false);
  assert.equal(getterCalls, 0);
});

test('rejects sparse and malformed broker asset-list rows', () => {
  const sparse = new Array(2);
  sparse[1] = { assetId: '1', name: 'USD' };
  assert.equal(resolveCTraderAsset('1', sparse).ready, false);
  assert.equal(resolveCTraderAsset('1', [{ assetId: '1', name: 'USD' }, null]).ready, false);
});
