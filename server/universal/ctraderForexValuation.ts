import {
  calculateConservativeForexPipValuePerLot,
  resolveConservativeCurrencyConversion,
  type CurrencyConversionQuote
} from './backtestCurrencyConversion.ts';
import {
  deriveCTraderForexContractSize,
  deriveCTraderPipSize,
  resolveCTraderSymbolAssets,
  extractCTraderSymbolSpecification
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



/**
 * Existing-position stop distance and pip value must use near-synchronous
 * broker quotes when quote-currency conversion is required. Each quote can
 * be individually fresh yet materially out of sync with the other.
 */
export function assessCTraderForexValuationQuoteCoherence(input: {
  positionQuoteObservedAt: unknown;
  conversionQuoteObservedAt: unknown;
  maxSkewMs?: number;
}) {
  const maxSkewMs = input.maxSkewMs ?? 2_000;
  const blocked = (reason: string) => ({ ready: false as const, skewMs: null, reason });
  if (!Number.isSafeInteger(input.positionQuoteObservedAt) || (input.positionQuoteObservedAt as number) <= 0 ||
      !Number.isSafeInteger(input.conversionQuoteObservedAt) || (input.conversionQuoteObservedAt as number) <= 0 ||
      !Number.isSafeInteger(maxSkewMs) || maxSkewMs <= 0) {
    return blocked('Valid broker position and conversion quote timestamps and a positive skew limit are required.');
  }
  const skewMs = Math.abs((input.positionQuoteObservedAt as number) - (input.conversionQuoteObservedAt as number));
  if (skewMs > maxSkewMs) {
    return { ready: false as const, skewMs, reason: 'Position-price and currency-conversion quotes are too far apart in time for a coherent stop-risk estimate.' };
  }
  return { ready: true as const, skewMs, reason: 'Position-price and currency-conversion quotes are temporally coherent.' };
}


/** Recheck every quote used in one portfolio estimate at the final decision point. */
export function assessCTraderPortfolioQuoteFreshness(input: {
  observations: Array<{ label: string; observedAt: unknown }>;
  now: number;
  maxAgeMs?: number;
}) {
  const maxAgeMs = input.maxAgeMs ?? 58_000;
  if (!Number.isSafeInteger(input.now) || input.now <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      !Array.isArray(input.observations) || input.observations.length === 0) {
    return { ready: false as const, reason: 'A valid current time, quote freshness limit and non-empty quote observations are required.' };
  }
  const timestamps: number[] = [];
  for (const observation of input.observations) {
    if (!observation || typeof observation.label !== 'string' || !observation.label.trim() ||
        !Number.isSafeInteger(observation.observedAt) || (observation.observedAt as number) <= 0) {
      return { ready: false as const, reason: 'A portfolio quote observation is missing a valid broker timestamp.' };
    }
    const observedAt = observation.observedAt as number;
    const ageMs = input.now - observedAt;
    if (ageMs < 0) return { ready: false as const, reason: `${observation.label} quote timestamp is in the future.` };
    if (ageMs > maxAgeMs) return { ready: false as const, reason: `${observation.label} quote became stale while portfolio valuations were gathered; refresh the sizing calculation.` };
    timestamps.push(observedAt);
  }
  const oldestObservedAt = Math.min(...timestamps);
  const newestObservedAt = Math.max(...timestamps);
  return {
    ready: true as const,
    oldestObservedAt,
    newestObservedAt,
    snapshotSkewMs: newestObservedAt - oldestObservedAt,
    maxObservedAgeMs: input.now - oldestObservedAt,
    quoteCount: timestamps.length,
    reason: 'All market quotes used in the portfolio estimate remain fresh at the final check. Snapshot skew is reported for transparency and is not an independently validated atomic broker snapshot.'
  };
}

function ownDataField(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Select one exact broker-listed Forex conversion pair; malformed catalogues fail closed. */
export function selectCTraderConversionSymbol(symbols: unknown, fromCurrency: string, toCurrency: string) {
  const blocked = (reason: string) => ({
    ready: false as const, symbolName: null, baseCurrency: null, quoteCurrency: null,
    direction: null, reason
  });
  try {
    const from = typeof fromCurrency === 'string' ? fromCurrency.trim().toUpperCase() : '';
    const to = typeof toCurrency === 'string' ? toCurrency.trim().toUpperCase() : '';
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || from === to ||
        !Array.isArray(symbols) || symbols.length === 0 || symbols.length > 20_000) {
      return blocked('Two distinct valid currencies and a bounded broker symbol catalogue are required.');
    }

    const matches: Array<{ name: string | null; baseCurrency: string; quoteCurrency: string }> = [];
    for (let index = 0; index < symbols.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(symbols, index)) {
        return blocked('The broker symbol catalogue contains a sparse or incomplete row set.');
      }
      const item = ownDataField(symbols, String(index));
      if (!isPlainRecord(item)) return blocked('The broker symbol catalogue contains a malformed row.');
      const classification = ownDataField(item, 'instrumentClassification');
      const metadata = ownDataField(item, 'assetMetadata');
      if (!isPlainRecord(classification) || !isPlainRecord(metadata)) {
        return blocked('A broker symbol row is missing valid instrument or asset metadata.');
      }
      const instrumentType = ownDataField(classification, 'instrumentType');
      const ready = ownDataField(metadata, 'ready');
      if (typeof instrumentType !== 'string' || typeof ready !== 'boolean') {
        return blocked('A broker symbol row contains malformed classification or asset readiness.');
      }
      if (instrumentType !== 'FOREX' || ready !== true) continue;

      const base = ownDataField(metadata, 'base');
      const quote = ownDataField(metadata, 'quote');
      if (!isPlainRecord(base) || !isPlainRecord(quote)) {
        return blocked('A Forex symbol is missing resolved broker base or quote asset metadata.');
      }
      const baseCurrency = ownDataField(base, 'currencyCode');
      const quoteCurrency = ownDataField(quote, 'currencyCode');
      if (typeof baseCurrency !== 'string' || !/^[A-Z]{3}$/.test(baseCurrency) ||
          typeof quoteCurrency !== 'string' || !/^[A-Z]{3}$/.test(quoteCurrency)) {
        return blocked('A Forex symbol contains invalid broker asset currency codes.');
      }
      if ((baseCurrency === from && quoteCurrency === to) ||
          (baseCurrency === to && quoteCurrency === from)) {
        const name = ownDataField(item, 'name');
        if (name !== undefined && name !== null && typeof name !== 'string') {
          return blocked('The matching broker Forex symbol has an invalid name.');
        }
        matches.push({
          name: typeof name === 'string' && name.trim() ? name : null,
          baseCurrency,
          quoteCurrency
        });
      }
    }

    if (matches.length !== 1) {
      return blocked(matches.length
        ? 'Multiple broker Forex symbols match this currency pair; selection is ambiguous.'
        : 'No exact broker-listed Forex conversion pair is available.');
    }
    const selected = matches[0];
    return {
      ready: true as const,
      symbolName: selected.name,
      baseCurrency: selected.baseCurrency,
      quoteCurrency: selected.quoteCurrency,
      direction: selected.baseCurrency === from ? 'DIRECT' as const : 'INVERSE' as const,
      reason: 'Selected one exact broker-classified Forex symbol using broker asset IDs.'
    };
  } catch {
    return blocked('The broker symbol catalogue could not be safely inspected.');
  }
}
