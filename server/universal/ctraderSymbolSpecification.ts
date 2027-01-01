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
