/**
 * Preserve only numeric contract fields actually supplied by cTrader.
 * Null means the broker did not return that field; never substitute defaults.
 */
const numericField = (symbol: Record<string, unknown>, key: string): number | null => {
  const value = symbol[key];
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export function extractCTraderSymbolSpecification(symbol: Record<string, unknown>) {
  return {
    digits: numericField(symbol, 'digits'),
    pipPosition: numericField(symbol, 'pipPosition'),
    lotSize: numericField(symbol, 'lotSize'),
    contractSize: numericField(symbol, 'contractSize'),
    minVolume: numericField(symbol, 'minVolume'),
    maxVolume: numericField(symbol, 'maxVolume'),
    stepVolume: numericField(symbol, 'stepVolume'),
    maxExposure: numericField(symbol, 'maxExposure'),
    commission: numericField(symbol, 'commission'),
    baseAssetId: symbol.baseAssetId == null ? null : String(symbol.baseAssetId),
    quoteAssetId: symbol.quoteAssetId == null ? null : String(symbol.quoteAssetId),
    volumeUnit: 'CTRADER_CENTS' as const,
    commissionType: typeof symbol.commissionType === 'string' || typeof symbol.commissionType === 'number'
      ? symbol.commissionType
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
  const requestedId = assetId == null ? '' : String(assetId);
  if (!/^\d{1,24}$/.test(requestedId) || !Array.isArray(assets)) {
    return { ready: false as const, assetId: requestedId || null, assetName: null, currencyCode: null, reason: 'A valid broker asset ID and broker asset list are required.' };
  }
  const matches = assets.filter((item) => item && typeof item === 'object'
    && String((item as Record<string, unknown>).assetId ?? '') === requestedId);
  if (matches.length !== 1) {
    return { ready: false as const, assetId: requestedId, assetName: null, currencyCode: null, reason: matches.length ? 'Broker asset ID mapping is ambiguous.' : 'Broker asset ID was not present in the broker asset list.' };
  }
  const asset = matches[0] as Record<string, unknown>;
  const assetName = typeof asset.name === 'string' ? asset.name.trim() : '';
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


/**
 * Single fail-closed gate for Forex pip valuation inputs. Contract size must
 * be an explicit broker field; cTrader's volume lotSize is not substituted.
 */
export function assessCTraderForexValuationReadiness(input: {
  brokerCategoryName: unknown;
  symbol: Record<string, unknown>;
  accountDepositAssetId: unknown;
  assets: unknown;
}) {
  const spec = extractCTraderSymbolSpecification(input.symbol);
  const classification = classifyCTraderInstrument(input.brokerCategoryName);
  const symbolAssets = resolveCTraderSymbolAssets(spec, input.assets);
  const accountCurrency = resolveCTraderAsset(input.accountDepositAssetId, input.assets);
  const pip = deriveCTraderPipSize(spec);
  const missing: string[] = [];
  if (!classification.ready) missing.push('verifiedForexCategory');
  if (!symbolAssets.ready) missing.push('verifiedBaseAndQuoteAssets');
  if (!accountCurrency.ready) missing.push('verifiedAccountCurrency');
  if (spec.contractSize === null || spec.contractSize <= 0) missing.push('explicitBrokerContractSize');
  if (!pip.ready) missing.push('verifiedPipSize');
  return {
    ready: missing.length === 0,
    missing,
    instrumentType: classification.instrumentType,
    baseCurrency: symbolAssets.base.currencyCode,
    quoteCurrency: symbolAssets.quote.currencyCode,
    accountCurrency: accountCurrency.currencyCode,
    contractSize: spec.contractSize,
    pipSize: pip.pipSize,
    provenance: {
      classification: classification.source,
      assets: symbolAssets.source,
      contractSize: spec.source,
      pipSize: 'cTrader Open API pipPosition'
    },
    reason: missing.length
      ? `Forex valuation blocked; unresolved requirements: ${missing.join(', ')}.`
      : 'Broker-provided Forex category, asset mappings, contract size and pip size are verified.',
    tradingEnabled: false,
    backtestingEnabled: false
  };
}
