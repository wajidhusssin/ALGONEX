/**
 * Preserve only numeric contract fields actually supplied by cTrader.
 * Null means the broker did not return that field; never substitute defaults.
 */

const ownDataField = (value: unknown, key: string): unknown => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
};

const assetIdField = (symbol: unknown, key: string): string | null => {
  const value = ownDataField(symbol, key);
  if (typeof value === 'string' && /^\d{1,24}$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return null;
};

const numericField = (symbol: unknown, key: string): number | null => {
  const value = ownDataField(symbol, key);
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export function extractCTraderSymbolSpecification(symbol: unknown) {
  return {
    digits: numericField(symbol, 'digits'),
    pipPosition: numericField(symbol, 'pipPosition'),
    lotSize: numericField(symbol, 'lotSize'),
    minVolume: numericField(symbol, 'minVolume'),
    maxVolume: numericField(symbol, 'maxVolume'),
    stepVolume: numericField(symbol, 'stepVolume'),
    maxExposure: numericField(symbol, 'maxExposure'),
    commission: numericField(symbol, 'commission'),
    baseAssetId: assetIdField(symbol, 'baseAssetId'),
    quoteAssetId: assetIdField(symbol, 'quoteAssetId'),
    volumeUnit: 'CTRADER_CENTS' as const,
    commissionType: typeof ownDataField(symbol, 'commissionType') === 'string' || typeof ownDataField(symbol, 'commissionType') === 'number'
      ? ownDataField(symbol, 'commissionType') as string | number
      : null,
    slippage: numericField(symbol, 'slippage'),
    source: 'cTrader Open API symbol metadata'
  };
}

export function assessCTraderSymbolSpecification(spec: ReturnType<typeof extractCTraderSymbolSpecification>) {
  const missing: string[] = [];
  for (const field of ['digits', 'pipPosition', 'lotSize', 'minVolume', 'maxVolume', 'stepVolume'] as const) {
    if (spec[field] === null) missing.push(field);
  }
  if (spec.minVolume !== null && spec.minVolume <= 0) missing.push('validMinVolume');
  if (spec.maxVolume !== null && spec.maxVolume <= 0) missing.push('validMaxVolume');
  if (spec.minVolume !== null && spec.maxVolume !== null && spec.minVolume > spec.maxVolume) missing.push('validVolumeRange');
  if (spec.stepVolume !== null && spec.stepVolume <= 0) missing.push('validVolumeStep');
  if (spec.lotSize !== null && spec.lotSize <= 0) missing.push('validLotSize');
  return {
    completeForSizing: missing.length === 0,
    missing,
    tradingEnabled: false,
    backtestingEnabled: false
  };
}

/**
 * cTrader exposes lotSize and volume limits in cents. Convert broker volume
 * limits into standard lots by dividing each raw value by the broker lotSize.
 * Keep the raw values alongside the normalized values for auditability.
 */
export function normalizeCTraderVolumeLimits(spec: ReturnType<typeof extractCTraderSymbolSpecification>) {
  const raw = [spec.lotSize, spec.minVolume, spec.maxVolume, spec.stepVolume];
  if (!raw.every((value) => value !== null && Number.isSafeInteger(value) && value > 0)) {
    return {
      ready: false as const,
      minLots: null,
      maxLots: null,
      stepLots: null,
      reason: 'Broker lotSize, minVolume, maxVolume and stepVolume must all be positive safe integers in cTrader cents.'
    };
  }
  const lotSize = spec.lotSize!;
  const minLots = spec.minVolume! / lotSize;
  const maxLots = spec.maxVolume! / lotSize;
  const stepLots = spec.stepVolume! / lotSize;
  if (![minLots, maxLots, stepLots].every((value) => Number.isFinite(value) && value > 0) || minLots > maxLots) {
    return {
      ready: false as const,
      minLots: null,
      maxLots: null,
      stepLots: null,
      reason: 'Broker volume limits do not form a valid positive range in standard lots.'
    };
  }
  return {
    ready: true as const,
    minLots,
    maxLots,
    stepLots,
    rawCents: {
      lotSize: spec.lotSize!,
      minVolume: spec.minVolume!,
      maxVolume: spec.maxVolume!,
      stepVolume: spec.stepVolume!
    },
    source: spec.source,
    reason: 'Broker volume limits converted from cTrader cents to standard lots using the broker-reported lotSize.'
  };
}

/** Derive pip size only from the broker-reported decimal pip position. */
export function deriveCTraderPipSize(spec: ReturnType<typeof extractCTraderSymbolSpecification>) {
  if (spec.pipPosition === null || !Number.isInteger(spec.pipPosition) || spec.pipPosition < 0 || spec.pipPosition > 8) {
    return { ready: false as const, pipSize: null, reason: 'A valid broker-reported pipPosition is required.' };
  }
  return {
    ready: true as const,
    pipSize: 10 ** -spec.pipPosition,
    reason: 'Pip size derived from broker-reported pipPosition.'
  };
}


/**
 * Resolve cTrader asset IDs only through the exact broker asset-list mapping.
 * Currency codes are exposed only when the broker asset name is an unambiguous
 * three-letter code; display names and symbol labels are never guessed.
 */
export function resolveCTraderAsset(assetId: unknown, assets: unknown) {
  const requestedId = typeof assetId === 'string' && /^\d{1,24}$/.test(assetId)
    ? assetId
    : (typeof assetId === 'number' && Number.isSafeInteger(assetId) && assetId >= 0 ? String(assetId) : '');
  if (!/^\d{1,24}$/.test(requestedId) || !Array.isArray(assets)) {
    return { ready: false as const, assetId: requestedId || null, assetName: null, currencyCode: null, reason: 'A valid broker asset ID and broker asset list are required.' };
  }
  // Reject sparse/malformed arrays and accessor-backed rows without invoking getters.
  for (let index = 0; index < assets.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(assets, index)) {
      return { ready: false as const, assetId: requestedId, assetName: null, currencyCode: null, reason: 'Broker asset list contains a sparse entry.' };
    }
    const row = assets[index];
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      return { ready: false as const, assetId: requestedId, assetName: null, currencyCode: null, reason: 'Broker asset list contains a malformed entry.' };
    }
  }
  const matches = assets.filter((item) => {
    const rawId = ownDataField(item, 'assetId');
    const normalizedId = typeof rawId === 'string' && /^\\d{1,24}$/.test(rawId)
      ? rawId
      : (typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 0 ? String(rawId) : null);
    return normalizedId === requestedId;
  });
  if (matches.length !== 1) {
    return { ready: false as const, assetId: requestedId, assetName: null, currencyCode: null, reason: matches.length ? 'Broker asset ID mapping is ambiguous.' : 'Broker asset ID was not present in the broker asset list.' };
  }
  const asset = matches[0];
  const rawName = ownDataField(asset, 'name');
  const assetName = typeof rawName === 'string' ? rawName.trim() : '';
  const currencyCode = /^[A-Z]{3}$/.test(assetName) ? assetName : null;
  return {
    ready: currencyCode !== null,
    assetId: requestedId,
    assetName: assetName || null,
    currencyCode,
    reason: currencyCode ? 'Resolved from the exact cTrader broker asset ID and asset name.' : 'Broker asset exists but its name is not an unambiguous three-letter currency code.'
  };
}

export function resolveCTraderSymbolAssets(spec: ReturnType<typeof extractCTraderSymbolSpecification>, assets: unknown) {
  const base = resolveCTraderAsset(spec.baseAssetId, assets);
  const quote = resolveCTraderAsset(spec.quoteAssetId, assets);
  return {
    ready: base.ready && quote.ready,
    base,
    quote,
    source: 'cTrader Open API ProtoOAAssetListRes',
    tradingEnabled: false,
    backtestingEnabled: false
  };
}


/**
 * Classify only an exact broker category named "Forex" as FOREX.
 * Broker category labels are not standardized; all other/missing labels stay
 * unsupported rather than being inferred from a symbol name or asset pair.
 */
export function classifyCTraderInstrument(categoryName: unknown) {
  const brokerCategoryName = typeof categoryName === 'string' ? categoryName.trim() : '';
  const isForex = brokerCategoryName.toUpperCase() === 'FOREX';
  return {
    ready: isForex,
    instrumentType: isForex ? 'FOREX' as const : 'UNSUPPORTED' as const,
    brokerCategoryName: brokerCategoryName || null,
    source: 'cTrader Open API ProtoOASymbolCategoryListRes',
    reason: isForex
      ? 'Instrument classified as Forex from the exact broker-provided category name.'
      : 'Instrument category is missing or is not the exact broker category "Forex"; Forex valuation is blocked.',
    tradingEnabled: false,
    backtestingEnabled: false
  };
}


/** Fail-closed preflight; cTrader category classification must be explicit. */
export function assessCTraderForexSizingReadiness(input: {
  instrumentType: unknown;
  accountCurrency: { ready: boolean; currencyCode: string | null } | null | undefined;
  spec: ReturnType<typeof extractCTraderSymbolSpecification>;
  assets: unknown;
}) {
  const assetMetadata = resolveCTraderSymbolAssets(input.spec, input.assets);
  const volume = normalizeCTraderVolumeLimits(input.spec);
  const pip = deriveCTraderPipSize(input.spec);
  const contract = deriveCTraderForexContractSize({ instrumentType: input.instrumentType, spec: input.spec });
  const accountCurrency = input.accountCurrency;
  const checks = {
    explicitForexType: input.instrumentType === 'FOREX',
    accountCurrency: !!accountCurrency?.ready && typeof accountCurrency.currencyCode === 'string' && /^[A-Z]{3}$/.test(accountCurrency.currencyCode),
    symbolCurrencies: assetMetadata.ready,
    contractSize: contract.ready,
    volumeLimits: volume.ready,
    pipSize: pip.ready
  };
  const missing = Object.entries(checks).filter(([, ready]) => !ready).map(([key]) => key);
  return {
    ready: missing.length === 0,
    instrumentType: input.instrumentType === 'FOREX' ? 'FOREX' : null,
    accountCurrency: checks.accountCurrency ? accountCurrency!.currencyCode : null,
    baseCurrency: assetMetadata.base.currencyCode,
    quoteCurrency: assetMetadata.quote.currencyCode,
    volumeLimits: volume,
    pipSize: pip,
    contractSize: contract,
    checks,
    missing,
    reason: missing.length ? 'Forex sizing is blocked until every broker-proven input is available; no category or contract defaults are inferred.' : 'All required Forex metadata checks passed. A fresh quote-currency to account-currency conversion is still required for pip valuation.',
    backtestingEnabled: false,
    tradingEnabled: false
  };
}


/**
 * ProtoOASymbol.lotSize is expressed in cents. cTrader defines the resulting
 * lot size as units of the base asset, so convert cents to base-asset units
 * using the protocol's fixed 100-cent scale. This is not a Forex default:
 * the exact broker lotSize is required and the caller must prove FOREX class.
 */
export function deriveCTraderForexContractSize(input: {
  instrumentType: unknown;
  spec: ReturnType<typeof extractCTraderSymbolSpecification>;
}) {
  const rawLotSizeCents = input.spec.lotSize;
  if (input.instrumentType !== 'FOREX' || rawLotSizeCents === null ||
      !Number.isSafeInteger(rawLotSizeCents) || rawLotSizeCents <= 0) {
    return {
      ready: false as const,
      contractSize: null,
      rawLotSizeCents,
      reason: 'An explicitly classified Forex symbol and valid broker lotSize in cents are required.'
    };
  }
  const contractSize = rawLotSizeCents / 100;
  if (!Number.isFinite(contractSize) || contractSize <= 0) {
    return {
      ready: false as const,
      contractSize: null,
      rawLotSizeCents,
      reason: 'Broker lotSize cannot be converted into a valid base-asset contract size.'
    };
  }
  return {
    ready: true as const,
    contractSize,
    rawLotSizeCents,
    unit: 'BASE_ASSET_UNITS_PER_LOT' as const,
    conversion: 'CTRADER_CENTS_TO_BASE_UNITS_DIVIDE_BY_100' as const,
    source: 'cTrader ProtoOASymbol.lotSize (cents); cTrader Symbol.LotSize (base asset units)',
    reason: 'Contract size derived from the exact broker lotSize using cTrader cent-to-unit scaling.'
  };
}
