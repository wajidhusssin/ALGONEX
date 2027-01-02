import { calculateConservativeVolume } from './backtestRiskLedger.ts';

function safeDecimalId(value: unknown, maxDigits = 24): string {
  let raw = '';
  if (typeof value === 'string' && /^\d+$/.test(value) && value.length <= maxDigits) raw = value;
  else if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    const numericId = String(value);
    if (numericId.length <= maxDigits) raw = numericId;
  }
  if (!raw) return '';
  return raw.replace(/^0+(?=\d)/, '');
}

function safeInt64(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function scaledMoney(value: unknown, moneyDigits: unknown): number | null {
  const integer = safeInt64(value);
  if (integer === null || !Number.isInteger(moneyDigits) || (moneyDigits as number) < 0 || (moneyDigits as number) > 12) return null;
  const amount = integer / (10 ** (moneyDigits as number));
  return Number.isFinite(amount) ? amount : null;
}

/** Reject account-capital snapshots that aged while market valuations were gathered. */
export function assessCTraderAccountSnapshotFreshness(input: {
  capturedAt: unknown;
  now: number;
  maxAgeMs?: number;
}) {
  const maxAgeMs = input.maxAgeMs ?? 60_000;
  if (!Number.isSafeInteger(input.now) || input.now <= 0 ||
      !Number.isSafeInteger(input.capturedAt) || (input.capturedAt as number) <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0) {
    return { ready: false as const, ageMs: null, reason: 'A valid account snapshot timestamp, current time and freshness limit are required.' };
  }
  const ageMs = input.now - (input.capturedAt as number);
  if (ageMs < 0) return { ready: false as const, ageMs, reason: 'The account-capital snapshot timestamp is in the future.' };
  if (ageMs > maxAgeMs) return { ready: false as const, ageMs, reason: 'The account-capital snapshot became stale while broker market valuations were being gathered; refresh the sizing calculation.' };
  return { ready: true as const, ageMs, reason: 'The account-capital snapshot is recent enough for this sizing calculation.' };
}

/**
 * Build a conservative sizing capital snapshot from cTrader Trader.balance and
 * server-calculated net unrealized PnL. Equity is balance + net unrealized PnL.
 * Sizing capital is min(balance, derived equity), so floating profits do not
 * increase risk capital while floating losses reduce it.
 */
export function calculateCTraderSizingCapital(input: {
  balance: unknown;
  balanceMoneyDigits: unknown;
  positionUnrealizedPnL: unknown;
  pnlMoneyDigits: unknown;
  accountCurrency: string | null | undefined;
  capturedAt: number;
}) {
  const blocked = (reason: string) => ({
    ready: false as const,
    balance: null,
    netUnrealizedPnL: null,
    derivedEquity: null,
    sizingCapital: null,
    accountCurrency: input.accountCurrency ?? null,
    reason,
    tradingEnabled: false,
    backtestingEnabled: false
  });
  if (typeof input.accountCurrency !== 'string' || !/^[A-Z]{3}$/.test(input.accountCurrency)) return blocked('Broker deposit currency is unresolved.');
  if (!Number.isSafeInteger(input.capturedAt) || input.capturedAt <= 0) return blocked('Account snapshot timestamp is invalid.');
  if (!Array.isArray(input.positionUnrealizedPnL)) return blocked('Broker position unrealized PnL response is missing or malformed.');
  const balance = scaledMoney(input.balance, input.balanceMoneyDigits);
  if (balance === null || balance <= 0) return blocked('Broker balance or moneyDigits is missing, invalid or outside safe numeric precision.');
  let pnlRawTotal = 0;
  const seen = new Set<string>();
  for (const [index, row] of input.positionUnrealizedPnL.entries()) {
    if (!row || typeof row !== 'object') return blocked(`Broker unrealized PnL row ${index + 1} is malformed.`);
    const position = row as Record<string, unknown>;
    const positionId = safeDecimalId(position.positionId);
    const netPnl = safeInt64(position.netUnrealizedPnL);
    if (!/^\d{1,24}$/.test(positionId) || seen.has(positionId) || netPnl === null) {
      return blocked(`Broker unrealized PnL row ${index + 1} has an invalid or duplicate position ID or net PnL.`);
    }
    seen.add(positionId);
    pnlRawTotal += netPnl;
    if (!Number.isSafeInteger(pnlRawTotal)) return blocked('Total broker unrealized PnL exceeds safe numeric precision.');
  }
  const netUnrealizedPnL = scaledMoney(pnlRawTotal, input.pnlMoneyDigits);
  if (netUnrealizedPnL === null) return blocked('Broker unrealized PnL moneyDigits is missing or invalid.');
  const derivedEquity = balance + netUnrealizedPnL;
  const sizingCapital = Math.min(balance, derivedEquity);
  if (!Number.isFinite(derivedEquity) || derivedEquity <= 0 || !Number.isFinite(sizingCapital) || sizingCapital <= 0) {
    return blocked('Derived account equity or conservative sizing capital is not positive.');
  }
  return {
    ready: true as const,
    balance,
    netUnrealizedPnL,
    derivedEquity,
    sizingCapital,
    accountCurrency: input.accountCurrency,
    openPositionCount: seen.size,
    openPositionIds: Array.from(seen),
    capturedAt: input.capturedAt,
    source: 'cTrader ProtoOATraderRes.balance + ProtoOAGetPositionUnrealizedPnLRes.netUnrealizedPnL',
    method: 'Sizing capital is the lower of balance and balance plus net unrealized PnL.',
    limitations: ['Net unrealized PnL excludes potential closing commission.', 'Snapshot is read-only and may change with market prices.'],
    reason: 'Conservative account sizing capital derived from broker balance and net unrealized PnL.',
    tradingEnabled: false,
    backtestingEnabled: false
  };
}

export function calculateCTraderForexPositionSize(input: {
  sizingCapital: number;
  accountCurrency: string;
  riskPercent: number;
  stopLossPips: number;
  pipValuePerLot: number;
  minLots: number;
  maxLots: number;
  stepLots: number;
}) {
  const values = [input.sizingCapital, input.riskPercent, input.stopLossPips, input.pipValuePerLot, input.minLots, input.maxLots, input.stepLots];
  if (!values.every(Number.isFinite) || input.sizingCapital <= 0 ||
      !/^[A-Z]{3}$/.test(input.accountCurrency) ||
      input.riskPercent <= 0 || input.riskPercent > 2 ||
      input.stopLossPips <= 0 || input.pipValuePerLot <= 0 ||
      input.minLots <= 0 || input.maxLots < input.minLots || input.stepLots <= 0) {
    return { ready: false as const, volumeLots: null, riskBudget: null, estimatedRisk: null, reason: 'Valid account capital, currency, risk, stop distance, pip value and broker lot limits are required.', tradingEnabled: false };
  }
  const sizing = calculateConservativeVolume({
    equity: input.sizingCapital,
    riskPercent: input.riskPercent,
    stopDistancePrice: input.stopLossPips,
    priceValuePerLot: input.pipValuePerLot,
    minVolume: input.minLots,
    maxVolume: input.maxLots,
    volumeStep: input.stepLots
  });
  if (!sizing.ready || sizing.volume === null || sizing.riskBudget === null) {
    return { ready: false as const, volumeLots: null, riskBudget: sizing.riskBudget, estimatedRisk: null, reason: sizing.reason, tradingEnabled: false };
  }
  const estimatedRisk = sizing.volume * input.stopLossPips * input.pipValuePerLot;
  if (!Number.isFinite(estimatedRisk) || estimatedRisk > sizing.riskBudget + Number.EPSILON * Math.max(Math.abs(estimatedRisk), Math.abs(sizing.riskBudget)) * 8) {
    return { ready: false as const, volumeLots: null, riskBudget: sizing.riskBudget, estimatedRisk: null, reason: 'Rounded broker volume would exceed the requested risk budget.', tradingEnabled: false };
  }
  return {
    ready: true as const,
    volumeLots: sizing.volume,
    rawVolumeLots: sizing.rawVolume,
    riskBudget: sizing.riskBudget,
    estimatedRisk,
    accountCurrency: input.accountCurrency,
    riskPercent: input.riskPercent,
    stopLossPips: input.stopLossPips,
    pipValuePerLot: input.pipValuePerLot,
    cappedByBrokerMaximum: sizing.cappedByBrokerMaximum,
    reason: sizing.reason,
    tradingEnabled: false,
    backtestingEnabled: false,
    note: 'Advisory size only. Risk is per proposed position, not a portfolio-wide reservation; existing open-position stop risk, correlation, future spread, slippage, commission and gap risk are not reserved.'
  };
}


/** Count open positions and pending entries against the broker position-slot limit. */
export function assessCTraderOpenSlotCapacity(input: {
  openPositionCount: unknown;
  pendingOrderCount: unknown;
  maxOpenPositions: unknown;
}) {
  const counts = [input.openPositionCount, input.pendingOrderCount, input.maxOpenPositions];
  if (!counts.every(value => typeof value === 'number' && Number.isSafeInteger(value)) ||
      (input.openPositionCount as number) < 0 ||
      (input.pendingOrderCount as number) < 0 ||
      (input.maxOpenPositions as number) < 1 ||
      (input.maxOpenPositions as number) > 100) {
    return { ready: false as const, exposureCount: null, remainingSlots: null, reason: 'Verified non-negative open-position and pending-order counts plus a bounded broker slot limit are required.' };
  }
  const exposureCount = (input.openPositionCount as number) + (input.pendingOrderCount as number);
  if (!Number.isSafeInteger(exposureCount)) {
    return { ready: false as const, exposureCount: null, remainingSlots: null, reason: 'Combined open-position and pending-order count exceeds safe numeric range.' };
  }
  const remainingSlots = (input.maxOpenPositions as number) - exposureCount;
  return {
    ready: remainingSlots > 0,
    exposureCount,
    remainingSlots: Math.max(0, remainingSlots),
    reason: remainingSlots > 0
      ? 'Open positions and contingent pending entries fit within the configured position-slot limit.'
      : 'Open positions and pending entries leave no available position slots.'
  };
}


/**
 * Conservative currency-leg concentration diagnostic. Each verified stop-risk
 * amount is attributed in full to both currencies in its pair; opposing legs
 * are never netted because stop outcomes and correlations are not deterministic.
 */
export function assessCTraderCurrencyRiskConcentration(input: { exposures: unknown }) {
  const blocked = (reason: string) => ({ ready: false as const, exposureCount: 0, currencies: [], reason });
  if (!Array.isArray(input.exposures) || input.exposures.length > 100) {
    return blocked('An explicit bounded currency-risk exposure array is required.');
  }
  const currencies = new Map<string, { grossStopRisk: number; exposureCount: number; buyRisk: number; sellRisk: number }>();
  const ids = new Set<string>();
  for (const [index, raw] of input.exposures.entries()) {
    if (!raw || typeof raw !== 'object') return blocked('Currency-risk exposure ' + (index + 1) + ' is malformed.');
    const row = raw as Record<string, unknown>;
    const id = safeDecimalId(row.id);
    const symbol = typeof row.symbol === 'string' ? row.symbol.trim().toUpperCase() : '';
    const kind = row.kind === 'POSITION' || row.kind === 'ORDER' ? row.kind : 'EXPOSURE';
    const side = row.tradeSide === 1 || row.tradeSide === 'BUY' ? 'BUY'
      : row.tradeSide === 2 || row.tradeSide === 'SELL' ? 'SELL' : null;
    const risk = row.riskAtStop;
    const identity = kind + ':' + id;
    if (!id || ids.has(identity) || !/^[A-Z]{6}(?:[._-][A-Z0-9]+)?$/.test(symbol) || !side ||
        typeof risk !== 'number' || !Number.isFinite(risk) || risk <= 0) {
      return blocked('Currency-risk exposure ' + (index + 1) + ' has an invalid identity, Forex pair, side or verified stop-risk amount.');
    }
    ids.add(identity);
    const base = symbol.slice(0, 3);
    const quote = symbol.slice(3, 6);
    for (const [currency, direction] of [[base, side === 'BUY' ? 'buyRisk' : 'sellRisk'], [quote, side === 'BUY' ? 'sellRisk' : 'buyRisk']] as const) {
      const entry = currencies.get(currency) ?? { grossStopRisk: 0, exposureCount: 0, buyRisk: 0, sellRisk: 0 };
      entry.grossStopRisk += risk;
      entry.exposureCount += 1;
      entry[direction] += risk;
      if (![entry.grossStopRisk, entry.buyRisk, entry.sellRisk].every(Number.isFinite)) return blocked('Currency-leg stop-risk aggregation exceeded safe numeric range.');
      currencies.set(currency, entry);
    }
  }
  const rows = Array.from(currencies.entries()).map(([currency, value]) => ({
    currency, grossStopRisk: value.grossStopRisk, exposureCount: value.exposureCount,
    buyRisk: value.buyRisk, sellRisk: value.sellRisk
  })).sort((a, b) => b.grossStopRisk - a.grossStopRisk || a.currency.localeCompare(b.currency));
  return {
    ready: true as const,
    exposureCount: input.exposures.length,
    currencyCount: rows.length,
    currencies: rows,
    nettingApplied: false as const,
    reason: 'Verified stop risk is attributed conservatively to both Forex currency legs; no opposing exposure is netted.'
  };
}


/**
 * Portfolio-level risk reservation gate. Existing position risk must already
 * be calculated from broker-verified position, stop and valuation metadata.
 * Any unprotected or unverified open position blocks a new risk allocation.
 */
export function assessCTraderPortfolioRiskCapacity(input: {
  sizingCapital: number;
  accountCurrency: string;
  maxPortfolioRiskPercent: number;
  proposedPositionRisk: number;
  existingPositions: unknown;
  pendingOrders?: unknown;
}) {
  const blocked = (reason: string) => ({
    ready: false as const,
    totalExistingRisk: null,
    proposedPositionRisk: input.proposedPositionRisk,
    totalAfterProposal: null,
    portfolioRiskBudget: null,
    remainingRiskCapacity: null,
    reason,
    tradingEnabled: false,
    backtestingEnabled: false
  });
  if (!Number.isFinite(input.sizingCapital) || input.sizingCapital <= 0 ||
      typeof input.accountCurrency !== 'string' || !/^[A-Z]{3}$/.test(input.accountCurrency) ||
      !Number.isFinite(input.maxPortfolioRiskPercent) || input.maxPortfolioRiskPercent <= 0 || input.maxPortfolioRiskPercent > 5 ||
      !Number.isFinite(input.proposedPositionRisk) || input.proposedPositionRisk <= 0 ||
      !Array.isArray(input.existingPositions)) {
    return blocked('Valid sizing capital, account currency, explicit portfolio risk limit, proposed risk and open-position data are required.');
  }
  let totalExistingRisk = 0;
  let totalPendingOrderRisk = 0;
  const seen = new Set<string>();
  const pendingOrders = input.pendingOrders === undefined ? [] : input.pendingOrders;
  if (!Array.isArray(pendingOrders)) return blocked('Pending-order risk inventory must be an explicit array when supplied.');
  for (const [index, raw] of input.existingPositions.entries()) {
    if (!raw || typeof raw !== 'object') return blocked('Open position ' + (index + 1) + ' is malformed.');
    const position = raw as Record<string, unknown>;
    const id = safeDecimalId(position.positionId);
    if (!id || seen.has(id)) return blocked('Open position ' + (index + 1) + ' has a missing or duplicate broker position ID.');
    seen.add(id);
    if (position.stopLossVerified !== true || position.metadataVerified !== true) {
      return blocked('Open position ' + id + ' has no verified protective stop or complete broker valuation metadata; portfolio risk is unknown.');
    }
    if (position.accountCurrency !== input.accountCurrency) {
      return blocked('Open position ' + id + ' risk is not denominated in the selected account currency.');
    }
    if (typeof position.riskAtStop !== 'number' || !Number.isFinite(position.riskAtStop) || position.riskAtStop <= 0) {
      return blocked('Open position ' + id + ' has invalid stop-risk data.');
    }
    totalExistingRisk += position.riskAtStop;
    if (!Number.isFinite(totalExistingRisk)) return blocked('Total existing portfolio risk exceeds safe numeric range.');
  }
  const pendingIds = new Set<string>();
  for (const [index, raw] of pendingOrders.entries()) {
    if (!raw || typeof raw !== 'object') return blocked('Pending order ' + (index + 1) + ' is malformed.');
    const order = raw as Record<string, unknown>;
    const id = safeDecimalId(order.orderId);
    if (!id || pendingIds.has(id)) return blocked('Pending order ' + (index + 1) + ' has a missing or duplicate broker order ID.');
    pendingIds.add(id);
    if (order.stopLossVerified !== true || order.metadataVerified !== true) {
      return blocked('Pending order ' + id + ' has no verified protective stop or complete broker valuation metadata; contingent risk is unknown.');
    }
    if (order.accountCurrency !== input.accountCurrency) {
      return blocked('Pending order ' + id + ' risk is not denominated in the selected account currency.');
    }
    if (typeof order.riskAtStop !== 'number' || !Number.isFinite(order.riskAtStop) || order.riskAtStop <= 0) {
      return blocked('Pending order ' + id + ' has invalid contingent stop-risk data.');
    }
    totalPendingOrderRisk += order.riskAtStop;
    if (!Number.isFinite(totalPendingOrderRisk)) return blocked('Total pending-order risk exceeds safe numeric range.');
  }
  totalExistingRisk += totalPendingOrderRisk;
  const portfolioRiskBudget = input.sizingCapital * input.maxPortfolioRiskPercent / 100;
  const totalAfterProposal = totalExistingRisk + input.proposedPositionRisk;
  const remainingRiskCapacity = portfolioRiskBudget - totalExistingRisk;
  if (!Number.isFinite(portfolioRiskBudget) || totalAfterProposal > portfolioRiskBudget + Number.EPSILON * Math.max(Math.abs(totalAfterProposal), Math.abs(portfolioRiskBudget)) * 8) {
    return {
      ready: false as const, totalExistingRisk, totalPendingOrderRisk, pendingOrderCount: pendingOrders.length, proposedPositionRisk: input.proposedPositionRisk,
      totalAfterProposal, portfolioRiskBudget, remainingRiskCapacity: Math.max(0, remainingRiskCapacity),
      reason: 'Existing and proposed stop risk exceed the explicitly configured portfolio risk budget.',
      tradingEnabled: false, backtestingEnabled: false
    };
  }
  return {
    ready: true as const, totalExistingRisk, totalPendingOrderRisk, pendingOrderCount: pendingOrders.length, proposedPositionRisk: input.proposedPositionRisk,
    totalAfterProposal, portfolioRiskBudget, remainingRiskCapacity,
    accountCurrency: input.accountCurrency,
    maxPortfolioRiskPercent: input.maxPortfolioRiskPercent,
    reason: 'Proposed risk fits within the explicitly configured portfolio risk budget.',
    tradingEnabled: false, backtestingEnabled: false
  };
}


/** Calculate contingent stop risk for a Forex LIMIT or STOP order from verified broker inputs. */
export function calculateCTraderPendingForexOrderRisk(input: {
  orderId: unknown;
  orderType: unknown;
  tradeSide: unknown;
  instrumentType: unknown;
  orderPrice: unknown;
  stopLoss: unknown;
  stopLossTriggerMethod: unknown;
  bid: number;
  ask: number;
  quoteCapturedAt: number;
  now: number;
  maxQuoteAgeMs?: number;
  volumeCents: unknown;
  lotSizeCents: unknown;
  pipSize: number;
  pipValuePerLot: number;
  accountCurrency: string;
  valuationCurrency: string;
}) {
  const blocked = (reason: string) => ({
    ready: false as const, orderId: null, orderType: null, volumeLots: null,
    stopDistancePips: null, riskAtStop: null, accountCurrency: input.accountCurrency, reason
  });
  const id = safeDecimalId(input.orderId);
  const volume = safeInt64(input.volumeCents);
  const lotSize = safeInt64(input.lotSizeCents);
  const side = input.tradeSide === 1 || input.tradeSide === 'BUY' ? 'BUY'
    : input.tradeSide === 2 || input.tradeSide === 'SELL' ? 'SELL' : null;
  const orderType = input.orderType === 'LIMIT' || input.orderType === 2 ? 'LIMIT' : input.orderType === 'STOP' || input.orderType === 3 ? 'STOP' : null;
  const maxQuoteAgeMs = input.maxQuoteAgeMs ?? 15_000;
  const quoteAgeMs = input.now - input.quoteCapturedAt;
  if (!id || !orderType || !side || input.instrumentType !== 'FOREX' ||
      typeof input.orderPrice !== 'number' || !Number.isFinite(input.orderPrice) || input.orderPrice <= 0 ||
      typeof input.stopLoss !== 'number' || !Number.isFinite(input.stopLoss) || input.stopLoss <= 0 ||
      ![1, 2].includes(input.stopLossTriggerMethod as number) ||
      !Number.isFinite(input.bid) || !Number.isFinite(input.ask) || input.bid <= 0 || input.ask < input.bid ||
      !Number.isSafeInteger(input.now) || input.now <= 0 || !Number.isSafeInteger(input.quoteCapturedAt) || input.quoteCapturedAt <= 0 ||
      !Number.isSafeInteger(maxQuoteAgeMs) || maxQuoteAgeMs < 0 || maxQuoteAgeMs > 15_000 || quoteAgeMs < 0 || quoteAgeMs > maxQuoteAgeMs ||
      volume === null || volume <= 0 || lotSize === null || lotSize <= 0 ||
      !Number.isFinite(input.pipSize) || input.pipSize <= 0 ||
      !Number.isFinite(input.pipValuePerLot) || input.pipValuePerLot <= 0 ||
      !/^[A-Z]{3}$/.test(input.accountCurrency) || input.valuationCurrency !== input.accountCurrency) {
    return blocked('Pending order is missing valid Forex type, side, entry, protective stop, fresh quote, broker volume, pip valuation or account-currency metadata.');
  }
  const orderStillPending = orderType === 'LIMIT'
    ? side === 'BUY' ? input.orderPrice < input.ask : input.orderPrice > input.bid
    : side === 'BUY' ? input.orderPrice > input.ask : input.orderPrice < input.bid;
  const stopOnRiskSide = side === 'BUY' ? input.stopLoss < input.orderPrice : input.stopLoss > input.orderPrice;
  if (!orderStillPending || !stopOnRiskSide) {
    return blocked('Pending order entry is already marketable/triggered or its protective stop is not on the risk side of the entry price.');
  }
  const volumeLots = volume / lotSize;
  const stopDistancePips = Math.abs(input.orderPrice - input.stopLoss) / input.pipSize;
  const riskAtStop = volumeLots * stopDistancePips * input.pipValuePerLot;
  if (![volumeLots, stopDistancePips, riskAtStop].every(value => Number.isFinite(value) && value > 0)) {
    return blocked('Pending order volume or contingent stop risk is outside valid numeric range.');
  }
  return {
    ready: true as const, orderId: id, orderType, tradeSide: side, volumeLots,
    entryPrice: input.orderPrice, stopDistancePips, riskAtStop,
    accountCurrency: input.accountCurrency, quoteAgeMs,
    stopLossTriggerMethod: input.stopLossTriggerMethod as number,
    reason: 'Contingent Forex order risk calculated from broker entry/stop, volume, account-currency pip value and a fresh quote confirming the order remains pending.'
  };
}


/** Cross-check the PnL position list against cTrader's authoritative reconcile inventory. */
export function verifyCTraderOpenPositionInventory(input: {
  reconcilePositions: unknown;
  pnlPositions: unknown;
  pendingOrders: unknown;
}) {
  const blocked = (reason: string) => ({
    ready: false as const,
    positionIds: [] as string[],
    pendingOrderCount: null,
    reason
  });
  if (!Array.isArray(input.reconcilePositions) || !Array.isArray(input.pnlPositions) || !Array.isArray(input.pendingOrders)) {
    return blocked('cTrader reconcile positions, unrealized PnL positions and pending orders must all be explicit arrays.');
  }
  const readIds = (rows: unknown[]) => {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row || typeof row !== 'object') return null;
      const raw = (row as Record<string, unknown>).positionId;
      const id = safeDecimalId(raw);
      if (!id || seen.has(id)) return null;
      seen.add(id);
      ids.push(id);
    }
    return { ids, seen };
  };
  const reconcile = readIds(input.reconcilePositions);
  const pnl = readIds(input.pnlPositions);
  if (!reconcile || !pnl) return blocked('cTrader position inventory contains malformed or duplicate broker position IDs.');
  const reconcileIds = reconcile.ids;
  const pnlIds = pnl.ids;
  if (reconcileIds.length !== pnlIds.length || reconcileIds.some((id) => !pnl.seen.has(id))) {
    return blocked('cTrader reconcile positions and unrealized PnL inventory do not match exactly.');
  }
  const pendingOrderIds: string[] = [];
  const pendingSeen = new Set<string>();
  for (const [index, raw] of input.pendingOrders.entries()) {
    if (!raw || typeof raw !== 'object') return blocked('cTrader pending order ' + (index + 1) + ' is malformed.');
    const id = safeDecimalId((raw as Record<string, unknown>).orderId, 24);
    if (!id || pendingSeen.has(id)) return blocked('cTrader pending order inventory contains a missing or duplicate broker order ID.');
    pendingSeen.add(id);
    pendingOrderIds.push(id);
  }
  return {
    ready: true as const,
    positionIds: reconcileIds,
    pendingOrderIds,
    pendingOrderCount: pendingOrderIds.length,
    reason: 'cTrader reconcile position inventory exactly matches the unrealized PnL inventory; pending-order IDs are unique and ready for separate contingent-risk valuation.'
  };
}


/** Build a one-to-one broker symbol index; ambiguous IDs or names block risk valuation. */
export function indexCTraderSymbolsById(value: unknown) {
  const blocked = (reason: string) => ({ ready: false as const, symbolsById: new Map<string, Record<string, unknown>>(), reason });
  if (!Array.isArray(value)) return blocked('Broker symbol catalogue is missing or malformed.');
  const symbolsById = new Map<string, Record<string, unknown>>();
  const names = new Set<string>();
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== 'object') return blocked('Broker symbol ' + (index + 1) + ' is malformed.');
    const symbol = raw as Record<string, unknown>;
    const id = safeDecimalId(symbol.symbolId);
    const name = typeof symbol.name === 'string' ? symbol.name.trim() : '';
    const normalizedName = name.toUpperCase();
    if (!id || !name || symbolsById.has(id) || names.has(normalizedName)) {
      return blocked('Broker symbol catalogue contains a missing or ambiguous symbol ID/name mapping.');
    }
    symbolsById.set(id, symbol);
    names.add(normalizedName);
  }
  return { ready: true as const, symbolsById, reason: 'Broker symbol IDs and names map one-to-one.' };
}


/** Strict read-only extraction; raw broker volume is never assumed to be lots. */
export function normalizeCTraderOpenPositions(value: unknown) {
  type Position = { positionId: string; symbolId: string; tradeSide: 'BUY' | 'SELL'; brokerVolumeRaw: number; entryPrice: number | null; stopLoss: number | null; takeProfit: number | null; stopLossPresent: boolean; riskAtStop: null; riskAssessmentReady: false };
  const blocked = (reason: string) => ({ ready: false as const, positions: [] as Position[], reason });
  if (!Array.isArray(value)) return blocked('Broker reconciliation position list is missing or malformed.');
  const positions: Position[] = [], seen = new Set<string>();
  const normalizeId = (raw: unknown, maxDigits: number): string => safeDecimalId(raw, maxDigits);
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== 'object') return blocked('Broker position ' + (index + 1) + ' is malformed.');
    const item = raw as Record<string, unknown>;
    const positionId = normalizeId(item.positionId, 24);
    const td = item.tradeData && typeof item.tradeData === 'object' ? item.tradeData as Record<string, unknown> : {};
    const symbolId = normalizeId(td.symbolId, 12), side = td.tradeSide, volume = safeInt64(td.volume);
    if (!positionId || seen.has(positionId) || !symbolId ||
      (side !== 'BUY' && side !== 'SELL') || volume === null || volume <= 0)
      return blocked('Broker position ' + (index + 1) + ' has invalid ID, symbol, side or raw volume metadata.');
    seen.add(positionId);
    const price = (v: unknown) => v == null ? null : (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : NaN);
    const entryPrice = price(item.price), stopLoss = price(item.stopLoss), takeProfit = price(item.takeProfit);
    if ([entryPrice, stopLoss, takeProfit].some(v => typeof v === 'number' && !Number.isFinite(v))) return blocked('Broker position ' + positionId + ' contains an invalid price or protective level.');
    positions.push({ positionId, symbolId, tradeSide: side, brokerVolumeRaw: volume, entryPrice, stopLoss, takeProfit, stopLossPresent: stopLoss !== null, riskAtStop: null, riskAssessmentReady: false });
  }
  return { ready: true as const, positions, reason: 'Broker positions extracted; monetary stop risk remains unassessed until instrument metadata and volume units are verified.' };
}


/** Calculate existing Forex position risk at its broker-protected stop. */
export function calculateCTraderOpenForexPositionRisk(input: {
  positionId: unknown; instrumentType: unknown; tradeSide: unknown; stopLoss: unknown;
  stopLossTriggerMethod?: unknown; bid: number; ask: number; volumeCents: unknown;
  lotSizeCents: unknown; pipSize: number; pipValuePerLot: number;
  accountCurrency: string; valuationCurrency: string;
}) {
  const blocked = (reason: string) => ({ ready: false as const, positionId: null, volumeLots: null, stopDistancePips: null, riskAtStop: null, accountCurrency: input.accountCurrency, reason });
  const id = safeDecimalId(input.positionId);
  const volume = safeInt64(input.volumeCents);
  const lotSize = safeInt64(input.lotSizeCents);
  const trigger = input.stopLossTriggerMethod;
  const tradeSide = input.tradeSide === 1 || input.tradeSide === 'BUY' ? 1
    : (input.tradeSide === 2 || input.tradeSide === 'SELL' ? 2 : null);
  if (!id || input.instrumentType !== 'FOREX' || tradeSide === null ||
      typeof input.stopLoss !== 'number' || !Number.isFinite(input.stopLoss) || input.stopLoss <= 0 ||
      ![1, 2].includes(trigger as number) ||
      !Number.isFinite(input.bid) || !Number.isFinite(input.ask) || input.bid <= 0 || input.ask < input.bid ||
      volume === null || volume <= 0 || lotSize === null || lotSize <= 0 ||
      !Number.isFinite(input.pipSize) || input.pipSize <= 0 ||
      !Number.isFinite(input.pipValuePerLot) || input.pipValuePerLot <= 0 ||
      !/^[A-Z]{3}$/.test(input.accountCurrency) || input.valuationCurrency !== input.accountCurrency) {
    return blocked('Open position is missing valid Forex class, side, protective stop, fresh quote, broker volume, pip valuation or account-currency metadata, or uses a double-tick stop trigger that this snapshot cannot verify.');
  }
  const oppositeTrigger = trigger === 2;
  const exitPrice = tradeSide === 1 ? (oppositeTrigger ? input.ask : input.bid) : (oppositeTrigger ? input.bid : input.ask);
  const stopDistance = tradeSide === 1 ? exitPrice - input.stopLoss : input.stopLoss - exitPrice;
  if (!Number.isFinite(stopDistance) || stopDistance <= 0) return blocked('Protective stop is not on the risk side of the current broker trigger price; position risk cannot be verified.');
  const volumeLots = volume / lotSize;
  const stopDistancePips = stopDistance / input.pipSize;
  const riskAtStop = volumeLots * stopDistancePips * input.pipValuePerLot;
  if (![volumeLots, stopDistancePips, riskAtStop].every((value) => Number.isFinite(value) && value > 0)) return blocked('Open position volume or stop risk is outside valid numeric range.');
  return { ready: true as const, positionId: id, volumeLots, stopDistancePips, riskAtStop, accountCurrency: input.accountCurrency, exitPrice, stopLossTriggerMethod: trigger as number, reason: 'Existing position stop risk calculated from broker volume, stop trigger method, fresh bid/ask and verified Forex pip value.' };
}
