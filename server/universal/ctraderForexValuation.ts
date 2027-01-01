import {
  calculateConservativeForexPipValuePerLot,
  resolveConservativeCurrencyConversion,
  type CurrencyConversionQuote
} from './backtestCurrencyConversion.ts';
import {
  deriveCTraderForexContractSize,
  deriveCTraderPipSize,
  resolveCTraderSymbolAssets,
  type extractCTraderSymbolSpecification
} from './ctraderSymbolSpecification.ts';

type SymbolSpecification = ReturnType<typeof extractCTraderSymbolSpecification>;

/**
 * Offline Forex pip valuation using only broker-proven symbol/account metadata
 * and a fresh explicit broker FX quote. No triangulation or guessed contracts.
 */
export function calculateCTraderForexPipValue(input: {
  instrumentType: unknown;
  accountCurrency: string | null | undefined;
  spec: SymbolSpecification;
  assets: unknown;
  conversionQuote?: CurrencyConversionQuote | null;
  now: number;
  maxQuoteAgeMs?: number;
}) {
  const blocked = (reason: string) => ({
    ready: false as const,
    valuePerLot: null,
    accountCurrency: input.accountCurrency ?? null,
    reason,
    tradingEnabled: false,
    backtestingEnabled: false
  });
  if (!Number.isSafeInteger(input.now) || input.now <= 0) return blocked('A valid current timestamp is required.');
  const assetMetadata = resolveCTraderSymbolAssets(input.spec, input.assets);
  if (!assetMetadata.ready) return blocked('Broker base and quote asset currencies must both resolve exactly.');
  if (typeof input.accountCurrency !== 'string' || !/^[A-Z]{3}$/.test(input.accountCurrency)) {
    return blocked('Broker account deposit currency is unresolved.');
  }
  const contract = deriveCTraderForexContractSize({ instrumentType: input.instrumentType, spec: input.spec });
  if (!contract.ready) return blocked(contract.reason);
  const pip = deriveCTraderPipSize(input.spec);
  if (!pip.ready) return blocked(pip.reason);
  const conversion = resolveConservativeCurrencyConversion({
    fromCurrency: assetMetadata.quote.currencyCode!,
    toCurrency: input.accountCurrency,
    quote: input.conversionQuote,
    now: input.now,
    maxAgeMs: input.maxQuoteAgeMs
  });
  if (!conversion.ready) return blocked(conversion.reason);
  const valuation = calculateConservativeForexPipValuePerLot({
    instrumentType: input.instrumentType as string,
    baseCurrency: assetMetadata.base.currencyCode!,
    quoteCurrency: assetMetadata.quote.currencyCode!,
    accountCurrency: input.accountCurrency,
    contractSize: contract.contractSize,
    pipSize: pip.pipSize,
    conversion
  });
  if (!valuation.ready) return blocked(valuation.reason);
  return {
    ready: true as const,
    valuePerLot: valuation.valuePerLot,
    accountCurrency: valuation.accountCurrency,
    baseCurrency: assetMetadata.base.currencyCode,
    quoteCurrency: assetMetadata.quote.currencyCode,
    contractSize: contract.contractSize,
    pipSize: pip.pipSize,
    conversionRate: valuation.conversionRate,
    conversionDirection: valuation.conversionDirection,
    conversionObservedAt: valuation.conversionObservedAt,
    conversionSource: valuation.conversionSource,
    contractSource: contract.source,
    reason: 'Offline pip value per standard lot calculated from broker-proven metadata and a conservative fresh conversion.',
    tradingEnabled: false,
    backtestingEnabled: false
  };
}
