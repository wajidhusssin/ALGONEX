import { classifyCTraderInstrument, resolveCTraderAsset } from './ctraderSymbolSpecification.ts';

export interface CurrencyConversionQuote {
  baseCurrency: string;
  quoteCurrency: string;
  bid: number;
  ask: number;
  observedAt: number;
  source: string;
}

export type CurrencyConversionResult =
  | { ready: true; rate: number; direction: 'DIRECT_BID' | 'INVERSE_ASK'; fromCurrency: string; toCurrency: string; observedAt: number; source: string; reason: string }
  | { ready: false; rate: null; fromCurrency: string; toCurrency: string; reason: string };

/**
 * Converts a positive amount from quote/contract currency into account currency.
 * Uses bid for direct conversion and reciprocal ask for inverse conversion so
 * the conversion is conservative. No triangulation, stale quotes, or guessed
 * rates are accepted.
 */
export function resolveConservativeCurrencyConversion(input: {
  fromCurrency: string;
  toCurrency: string;
  quote: CurrencyConversionQuote | null | undefined;
  now: number;
  maxAgeMs?: number;
}): CurrencyConversionResult {
  const from = typeof input.fromCurrency === 'string' ? input.fromCurrency.trim().toUpperCase() : '';
  const to = typeof input.toCurrency === 'string' ? input.toCurrency.trim().toUpperCase() : '';
  const blocked = (reason: string): CurrencyConversionResult => ({
    ready: false, rate: null, fromCurrency: from, toCurrency: to, reason
  });
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return blocked('Valid three-letter source and account currencies are required.');
  if (!Number.isSafeInteger(input.now) || input.now <= 0) return blocked('A valid current timestamp is required.');
  const maxAgeMs = input.maxAgeMs ?? 60_000;
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0) return blocked('A positive currency quote freshness limit is required.');
  if (from === to) return {
    ready: true, rate: 1, direction: 'DIRECT_BID', fromCurrency: from, toCurrency: to,
    observedAt: input.now, source: 'Same-currency identity', reason: 'No currency conversion is required.'
  };
  const quote = input.quote;
  if (!quote || typeof quote !== 'object') return blocked('A live, explicit broker FX conversion quote is required.');
  const base = typeof quote.baseCurrency === 'string' ? quote.baseCurrency.trim().toUpperCase() : '';
  const counter = typeof quote.quoteCurrency === 'string' ? quote.quoteCurrency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(counter) || base === counter) return blocked('Broker FX quote currency metadata is invalid.');
  if (!Number.isFinite(quote.bid) || !Number.isFinite(quote.ask) || quote.bid <= 0 || quote.ask < quote.bid) return blocked('Broker FX bid/ask quote is invalid.');
  if (!Number.isSafeInteger(quote.observedAt) || quote.observedAt <= 0 || quote.observedAt > input.now) return blocked('Broker FX quote timestamp is invalid or in the future.');
  if (input.now - quote.observedAt > maxAgeMs) return blocked('Broker FX conversion quote is stale.');
  if (typeof quote.source !== 'string' || !quote.source.trim()) return blocked('Broker FX quote source is missing.');
  if (base === from && counter === to) return {
    ready: true, rate: quote.bid, direction: 'DIRECT_BID', fromCurrency: from, toCurrency: to,
    observedAt: quote.observedAt, source: quote.source, reason: 'Direct broker conversion uses bid.'
  };
  if (base === to && counter === from) return {
    ready: true, rate: 1 / quote.ask, direction: 'INVERSE_ASK', fromCurrency: from, toCurrency: to,
    observedAt: quote.observedAt, source: quote.source, reason: 'Inverse broker conversion uses reciprocal ask.'
  };
  return blocked('No direct or inverse broker FX pair connects the contract currency to the account currency; triangulation is not inferred.');
}

export function calculateConservativePriceValuePerLot(input: {
  contractSize: number;
  pipSize: number;
  conversion: CurrencyConversionResult;
}) {
  if (!Number.isFinite(input.contractSize) || input.contractSize <= 0 ||
      !Number.isFinite(input.pipSize) || input.pipSize <= 0 ||
      !input.conversion.ready || !Number.isFinite(input.conversion.rate) || input.conversion.rate <= 0) {
    return { ready: false as const, valuePerLot: null, reason: 'Valid broker contract size, pip size and verified account-currency conversion are required.' };
  }
  const quoteCurrencyValue = input.contractSize * input.pipSize;
  const valuePerLot = quoteCurrencyValue * input.conversion.rate;
  if (!Number.isFinite(valuePerLot) || valuePerLot <= 0) return {
    ready: false as const, valuePerLot: null, reason: 'Calculated account-currency pip value is invalid.'
  };
  return {
    ready: true as const, valuePerLot,
    quoteCurrencyValue,
    accountCurrency: input.conversion.toCurrency,
    conversionRate: input.conversion.rate,
    conversionDirection: input.conversion.direction,
    conversionObservedAt: input.conversion.observedAt,
    conversionSource: input.conversion.source,
    reason: 'Account-currency pip value calculated from explicit broker contract and conservative FX conversion metadata.'
  };
}

/**
 * Forex-only valuation. The broker must explicitly identify the instrument as
 * FOREX and provide its base/quote currencies and contract size. This helper
 * deliberately does not apply the FX contract formula to CFDs, metals,
 * indices, crypto, futures, or other instrument classes.
 */
export function calculateConservativeForexPipValuePerLot(input: {
  instrumentType: string;
  baseCurrency: string;
  quoteCurrency: string;
  accountCurrency: string;
  contractSize: number;
  pipSize: number;
  conversion: CurrencyConversionResult;
}) {
  const base = input.baseCurrency.trim().toUpperCase();
  const quote = input.quoteCurrency.trim().toUpperCase();
  const account = input.accountCurrency.trim().toUpperCase();
  if (input.instrumentType !== 'FOREX' ||
      !/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(quote) ||
      !/^[A-Z]{3}$/.test(account) || base === quote) {
    return { ready: false as const, valuePerLot: null, reason: 'Explicit FOREX instrument type and valid base, quote and account currencies are required.' };
  }
  if (!input.conversion.ready || input.conversion.fromCurrency !== quote ||
      input.conversion.toCurrency !== account) {
    return { ready: false as const, valuePerLot: null, reason: 'Verified conversion must run from the instrument quote currency into the account currency.' };
  }
  return calculateConservativePriceValuePerLot({
    contractSize: input.contractSize,
    pipSize: input.pipSize,
    conversion: input.conversion
  });
}


/**
 * Convert a raw cTrader spot event into a currency-conversion quote only when
 * broker category and both currency asset IDs resolve exactly. cTrader spot
 * event timestamps are Unix milliseconds; missing, stale or future values
 * are rejected rather than replaced with server receipt time.
 */
export function buildCTraderForexConversionQuote(input: {
  brokerCategoryName: unknown;
  baseAssetId: unknown;
  quoteAssetId: unknown;
  assets: unknown;
  bid: number;
  ask: number;
  observedAt: number;
  now: number;
  maxAgeMs?: number;
}) {
  const blocked = (reason: string) => ({ ready: false as const, quote: null, reason });
  const classification = classifyCTraderInstrument(input.brokerCategoryName);
  if (!classification.ready) return blocked('Only an explicitly broker-classified Forex symbol can supply a conversion quote.');
  const base = resolveCTraderAsset(input.baseAssetId, input.assets);
  const quote = resolveCTraderAsset(input.quoteAssetId, input.assets);
  if (!base.ready || !quote.ready || !base.currencyCode || !quote.currencyCode || base.currencyCode === quote.currencyCode) {
    return blocked('Both cTrader broker asset IDs must resolve to distinct three-letter currencies.');
  }
  if (!Number.isFinite(input.bid) || !Number.isFinite(input.ask) || input.bid <= 0 || input.ask < input.bid) {
    return blocked('cTrader spot bid/ask values are invalid or crossed.');
  }
  if (!Number.isSafeInteger(input.observedAt) || input.observedAt <= 0 ||
      !Number.isFinite(input.now) || input.now <= 0 || input.observedAt > input.now) {
    return blocked('cTrader spot timestamp is missing, invalid or in the future.');
  }
  const maxAgeMs = input.maxAgeMs ?? 60_000;
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0 || input.now - input.observedAt > maxAgeMs) {
    return blocked('cTrader spot conversion quote is stale.');
  }
  return {
    ready: true as const,
    quote: {
      baseCurrency: base.currencyCode,
      quoteCurrency: quote.currencyCode,
      bid: input.bid,
      ask: input.ask,
      observedAt: input.observedAt,
      source: 'cTrader Open API ProtoOASpotEvent'
    },
    reason: 'Fresh cTrader spot quote with broker-resolved Forex currency metadata.'
  };
}


/**
 * End-to-end offline valuation preflight from one verified cTrader spot event.
 * This composes broker asset resolution, quote freshness, conservative
 * direct/inverse conversion and Forex-only pip valuation without network calls.
 */
export function calculateCTraderForexPipValueFromSpotEvent(input: {
  brokerCategoryName: unknown;
  baseAssetId: unknown;
  quoteAssetId: unknown;
  assets: unknown;
  accountCurrency: string;
  instrumentType: string;
  instrumentBaseCurrency: string;
  instrumentQuoteCurrency: string;
  bid: number;
  ask: number;
  observedAt: number;
  now: number;
  contractSize: number;
  pipSize: number;
  maxAgeMs?: number;
}) {
  const instrumentBase = input.instrumentBaseCurrency.trim().toUpperCase();
  const instrumentQuote = input.instrumentQuoteCurrency.trim().toUpperCase();
  const blocked = (reason: string) => ({ ready: false as const, valuePerLot: null, reason });
  if (input.instrumentType !== 'FOREX' ||
      !/^[A-Z]{3}$/.test(instrumentBase) || !/^[A-Z]{3}$/.test(instrumentQuote) ||
      instrumentBase === instrumentQuote) {
    return blocked('The valued instrument must have explicit Forex classification and valid base/quote currencies.');
  }
  const quoteResult = buildCTraderForexConversionQuote({
    brokerCategoryName: input.brokerCategoryName,
    baseAssetId: input.baseAssetId,
    quoteAssetId: input.quoteAssetId,
    assets: input.assets,
    bid: input.bid,
    ask: input.ask,
    observedAt: input.observedAt,
    now: input.now,
    maxAgeMs: input.maxAgeMs
  });
  if (!quoteResult.ready || !quoteResult.quote) {
    return { ready: false as const, valuePerLot: null, reason: quoteResult.reason };
  }
  const conversion = resolveConservativeCurrencyConversion({
    fromCurrency: instrumentQuote,
    toCurrency: input.accountCurrency,
    quote: quoteResult.quote,
    now: input.now,
    maxAgeMs: input.maxAgeMs
  });
  if (!conversion.ready) return blocked(conversion.reason);
  return calculateConservativeForexPipValuePerLot({
    instrumentType: input.instrumentType,
    baseCurrency: instrumentBase,
    quoteCurrency: instrumentQuote,
    accountCurrency: input.accountCurrency,
    contractSize: input.contractSize,
    pipSize: input.pipSize,
    conversion
  });
}
