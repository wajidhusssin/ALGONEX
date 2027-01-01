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
