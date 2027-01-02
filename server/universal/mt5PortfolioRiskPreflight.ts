import { MAX_COMBINED_RISK_PCT } from '../mt5/types.ts';
import { validateStrategyRiskSettings } from './strategyRiskSettings.ts';

type Row = Record<string, unknown>;
const isObject = (value: unknown): value is Row => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPositive = (value: unknown): value is number => isFiniteNumber(value) && value > 0;
const timestampMs = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : null;
};
const fresh = (value: unknown, nowMs: number, maxAgeMs: number): boolean => {
  const parsed = timestampMs(value);
  return parsed !== null && parsed <= nowMs && nowMs - parsed <= maxAgeMs;
};
const exposureCurrency = (entry: unknown, stop: unknown, volume: unknown, spec: Row | undefined): number | null => {
  if (!isPositive(entry) || !isPositive(stop) || !isPositive(volume) || !spec ||
      !isPositive(spec.tickSize) || !isPositive(spec.tickValue)) return null;
  const risk = Math.abs(entry - stop) / spec.tickSize * spec.tickValue * volume;
  return Number.isFinite(risk) && risk > 0 ? risk : null;
};

/**
 * Conservative shared-currency diagnostic for verified MT5 Forex stop risk.
 * Each trade's full account-currency stop risk is attributed to both pair legs;
 * opposing legs are not netted and this is not a notional/correlation model.
 */
export function assessMt5CurrencyRiskConcentration(input: { exposures: unknown }) {
  const blocked = (reason: string) => ({ ready: false as const, exposureCount: 0, currencies: [], reason });
  if (!Array.isArray(input.exposures) || input.exposures.length > 2000) return blocked('A bounded, explicit MT5 currency-risk exposure array is required.');
  const currencies = new Map<string, { grossStopRisk: number; exposureCount: number; buyRisk: number; sellRisk: number }>();
  const identities = new Set<string>();
  for (const [index, raw] of input.exposures.entries()) {
    if (!isObject(raw)) return blocked('MT5 currency-risk exposure ' + (index + 1) + ' is malformed.');
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const kind = raw.kind === 'POSITION' || raw.kind === 'ORDER' ? raw.kind : '';
    const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim().toUpperCase() : '';
    const side = raw.side === 'BUY' || raw.side === 'SELL' ? raw.side : '';
    const risk = raw.riskAtStop;
    const identity = kind + ':' + id;
    if (!id || !kind || identities.has(identity) || !/^[A-Z]{6}(?:[._-][A-Z0-9]+)?$/.test(symbol) ||
        !side || !isPositive(risk)) return blocked('MT5 exposure ' + (index + 1) + ' has an invalid ID, Forex pair, side or verified stop-risk amount.');
    identities.add(identity);
    const base = symbol.slice(0, 3);
    const quote = symbol.slice(3, 6);
    for (const [currency, direction] of [[base, side === 'BUY' ? 'buyRisk' : 'sellRisk'], [quote, side === 'BUY' ? 'sellRisk' : 'buyRisk']] as const) {
      const item = currencies.get(currency) ?? { grossStopRisk: 0, exposureCount: 0, buyRisk: 0, sellRisk: 0 };
      item.grossStopRisk += risk;
      item.exposureCount += 1;
      item[direction] += risk;
      if (![item.grossStopRisk, item.buyRisk, item.sellRisk].every(Number.isFinite)) return blocked('MT5 currency-leg risk aggregation exceeded safe numeric range.');
      currencies.set(currency, item);
    }
  }
  const rows = Array.from(currencies.entries()).map(([currency, value]) => ({
    currency, grossStopRisk: value.grossStopRisk, exposureCount: value.exposureCount,
    buyRisk: value.buyRisk, sellRisk: value.sellRisk
  })).sort((a, b) => b.grossStopRisk - a.grossStopRisk || a.currency.localeCompare(b.currency));
  return {
    ready: true as const, exposureCount: input.exposures.length, currencyCount: rows.length,
    currencies: rows, nettingApplied: false as const,
    reason: 'Verified MT5 stop risk is attributed conservatively to both Forex currency legs without netting.'
  };
}

/**
 * Calculates current MT5 stop-risk against the immutable 2% combined ceiling.
 * This is a read-only diagnostic. Daily-loss and high-water drawdown proof are
 * mandatory gates sourced only from durable authenticated one-minute equity history.
 */
export function assessMt5PortfolioRiskPreflight(input: {
  ownerUserId: string;
  account: unknown;
  strategyRiskSettings: unknown;
  positions: unknown;
  orders: unknown;
  symbols: unknown;
  capitalCoherence?: { ready: boolean; reason: string; balanceDriftPercent: number | null; equityDriftPercent: number | null } | null;
  equityHistory?: { dailyLossVerified: boolean; maxDrawdownVerified: boolean; dailyLossPercent: number | null; observedMaxDrawdownPercent: number | null; snapshotCount: number; maxObservedGapMs: number | null; hashChainIntegrity?: string; hashChainVerifiedRows?: number; hashChainLegacyRows?: number; hashChainInvalidRows?: number; blockers: string[] } | null;
  nowMs?: number;
}) {
  const nowMs = input.nowMs ?? Date.now();
  const account = isObject(input.account) ? input.account : null;
  const settingsResult = validateStrategyRiskSettings(input.strategyRiskSettings);
  const positions = Array.isArray(input.positions) ? input.positions : [];
  const orders = Array.isArray(input.orders) ? input.orders : [];
  const symbols = Array.isArray(input.symbols) ? input.symbols.filter(isObject) as Row[] : [];
  const accountId = typeof account?.accountId === 'string' ? account.accountId : '';
  const terminalId = typeof account?.terminalId === 'string' ? account.terminalId : '';
  const accountScopeValid = Boolean(account &&
    account.userId === input.ownerUserId &&
    account.source === 'MT5_AUTHENTICATED' &&
    typeof accountId === 'string' && accountId.length > 0 &&
    typeof terminalId === 'string' && terminalId.length > 0);
  const accountCapitalFresh = Boolean(accountScopeValid &&
    typeof account?.currency === 'string' && /^[A-Z]{3}$/.test(account.currency) &&
    isPositive(account?.equity) && fresh(account?.updatedAtUtc, nowMs, 300000));
  const symbolMap = new Map<string, Row>();
  // MT5 tick value is expressed in the account's deposit currency, but it is
  // only safe to use with a current broker tick. A recently synchronized symbol
  // record can still contain an old market quote, so validate both clocks.
  const portfolioValuationTickMaxAgeMs = 15_000;
  for (const spec of symbols) {
    if (spec.accountId === accountId && spec.terminalId === terminalId &&
        spec.userId === input.ownerUserId && spec.source === 'MT5_AUTHENTICATED' &&
        typeof spec.symbol === 'string' && fresh(spec.updatedAtUtc, nowMs, 300000) &&
        fresh(spec.tickTimeUtc, nowMs, portfolioValuationTickMaxAgeMs) &&
        isPositive(spec.bid) && isPositive(spec.ask) && spec.ask >= spec.bid &&
        isPositive(spec.tickSize) && isPositive(spec.tickValue)) {
      symbolMap.set(spec.symbol.toUpperCase(), spec);
    }
  }
  const blockers: string[] = [];
  let positionsRiskCurrency = 0;
  let pendingRiskCurrency = 0;
  const currencyRiskExposures: Array<{ kind: 'POSITION' | 'ORDER'; id: string; symbol: string; side: string; riskAtStop: number }> = [];
  let positionsKnown = true;
  let ordersKnown = true;
  const seenPositions = new Set<string>();
  const seenOrders = new Set<string>();
  if (positions.length > 1000 || orders.length > 1000) {
    positionsKnown = false;
    ordersKnown = false;
    blockers.push('Stored position or order count exceeds the 1,000-record risk assessment limit.');
  }
  if (positionsKnown) {
    for (const raw of positions) {
      if (!isObject(raw)) { positionsKnown = false; break; }
      const row = raw as Row;
      const ticket = typeof row.ticket === 'string' ? row.ticket : '';
      const side = row.side;
      const spec = typeof row.symbol === 'string' ? symbolMap.get(row.symbol.toUpperCase()) : undefined;
      const risk = exposureCurrency(row.openPrice, row.stopLoss, row.volume, spec);
      const stopDirectionValid = side === 'BUY'
        ? isPositive(row.stopLoss) && isPositive(row.openPrice) && isPositive(row.currentPrice) &&
          (row.stopLoss as number) < (row.openPrice as number) && (row.stopLoss as number) < (row.currentPrice as number)
        : side === 'SELL'
          ? isPositive(row.stopLoss) && isPositive(row.openPrice) && isPositive(row.currentPrice) &&
            (row.stopLoss as number) > (row.openPrice as number) && (row.stopLoss as number) > (row.currentPrice as number)
          : false;
      if (!ticket || seenPositions.has(ticket) || row.accountId !== accountId || row.terminalId !== terminalId ||
          row.userId !== input.ownerUserId || !fresh(row.updatedAtUtc, nowMs, 300000) || !stopDirectionValid || risk === null) {
        positionsKnown = false; break;
      }
      seenPositions.add(ticket);
      positionsRiskCurrency += risk;
      currencyRiskExposures.push({ kind: 'POSITION', id: ticket, symbol: String(row.symbol), side: String(side), riskAtStop: risk });
      if (!Number.isFinite(positionsRiskCurrency)) { positionsKnown = false; break; }
    }
  }
  if (ordersKnown) {
    for (const raw of orders) {
      if (!isObject(raw)) { ordersKnown = false; break; }
      const row = raw as Row;
      const ticket = typeof row.ticket === 'string' ? row.ticket : '';
      const orderType = typeof row.orderType === 'string' ? row.orderType.toUpperCase() : '';
      const side = orderType.startsWith('BUY') ? 'BUY' : orderType.startsWith('SELL') ? 'SELL' : '';
      const spec = typeof row.symbol === 'string' ? symbolMap.get(row.symbol.toUpperCase()) : undefined;
      const risk = exposureCurrency(row.openPrice, row.stopLoss, row.volume, spec);
      const stopDirectionValid = side === 'BUY' ? isPositive(row.stopLoss) && isPositive(row.openPrice) && (row.stopLoss as number) < (row.openPrice as number)
        : side === 'SELL' ? isPositive(row.stopLoss) && isPositive(row.openPrice) && (row.stopLoss as number) > (row.openPrice as number) : false;
      if (!ticket || seenOrders.has(ticket) || row.accountId !== accountId || row.terminalId !== terminalId ||
          row.userId !== input.ownerUserId || !fresh(row.updatedAtUtc, nowMs, 300000) ||
          row.state === 'CANCELLED' || row.state === 'FILLED' || !stopDirectionValid || risk === null) {
        ordersKnown = false; break;
      }
      seenOrders.add(ticket);
      pendingRiskCurrency += risk;
      currencyRiskExposures.push({ kind: 'ORDER', id: ticket, symbol: String(row.symbol), side, riskAtStop: risk });
      if (!Number.isFinite(pendingRiskCurrency)) { ordersKnown = false; break; }
    }
  }
  if (!accountScopeValid) blockers.push('Selected account is not an authenticated MT5 account belonging to this owner.');
  if (!accountCapitalFresh) blockers.push('Fresh account equity and ISO currency are required for portfolio risk calculation.');
  if (!settingsResult.ready || !settingsResult.settings) blockers.push('Valid strategy risk settings are required before reserving a proposed trade risk budget.');
  if (!positionsKnown) blockers.push('Existing position stop risk is unknown because a record, stop, symbol valuation or timestamp failed validation.');
  if (!ordersKnown) blockers.push('Pending-order stop risk is unknown because a record, stop, symbol valuation or timestamp failed validation.');
  const currencyRiskConcentration = positionsKnown && ordersKnown
    ? assessMt5CurrencyRiskConcentration({ exposures: currencyRiskExposures })
    : { ready: false as const, exposureCount: 0, currencies: [], reason: 'Position or pending-order risk evidence is incomplete.' };
  if (!currencyRiskConcentration.ready) blockers.push(currencyRiskConcentration.reason);
  const equity = accountCapitalFresh ? account?.equity as number : 0;
  const existingRiskCurrency = positionsRiskCurrency + pendingRiskCurrency;
  const existingRiskPercent = equity > 0 ? existingRiskCurrency / equity * 100 : null;
  const proposedRiskPercent = settingsResult.ready ? settingsResult.riskPercent : null;
  const projectedRiskPercent = existingRiskPercent !== null && proposedRiskPercent !== null
    ? existingRiskPercent + proposedRiskPercent : null;
  const withinCombinedRiskCeiling = projectedRiskPercent !== null &&
    Number.isFinite(projectedRiskPercent) && projectedRiskPercent <= MAX_COMBINED_RISK_PCT + 1e-9;
  if (projectedRiskPercent !== null && !withinCombinedRiskCeiling) blockers.push('Existing stop risk plus the strategy risk budget exceeds the immutable 2% combined-risk ceiling.');
  const positionCountWithinLimit = Boolean(settingsResult.ready && positionsKnown && ordersKnown &&
    positions.length + orders.length < settingsResult.settings.maxOpenPositions);
  if (settingsResult.ready && positionsKnown && ordersKnown && !positionCountWithinLimit) blockers.push('Existing positions and pending orders already meet the strategy maximum-open-position limit.');
  const equityHistory = input.equityHistory ?? null;
  const capitalCoherence = input.capitalCoherence ?? null;
  if (!capitalCoherence?.ready) blockers.push(capitalCoherence?.reason || 'Live MT5 account capital has not been reconciled with a prior durable sample.');
  const dailyLossLimitVerified = Boolean(equityHistory?.dailyLossVerified && settingsResult.ready &&
    equityHistory.dailyLossPercent !== null && equityHistory.dailyLossPercent <= settingsResult.settings.dailyLossLimitPercent);
  const maxDrawdownVerified = Boolean(equityHistory?.maxDrawdownVerified && settingsResult.ready &&
    equityHistory.observedMaxDrawdownPercent !== null && equityHistory.observedMaxDrawdownPercent <= settingsResult.settings.maxDrawdownPercent);
  if (!equityHistory) blockers.push('Durable authenticated account equity history is unavailable.');
  else blockers.push(...equityHistory.blockers);
  if (equityHistory?.dailyLossVerified && !dailyLossLimitVerified) blockers.push('The observed current UTC-day equity loss exceeds the configured daily loss limit.');
  if (equityHistory?.maxDrawdownVerified && !maxDrawdownVerified) blockers.push('The observed account-lifetime drawdown exceeds the configured maximum drawdown limit.');
  const exposureKnown = Boolean(accountCapitalFresh && settingsResult.ready && positionsKnown && ordersKnown && currencyRiskConcentration.ready);
  return {
    status: exposureKnown ? 'EXPOSURE_ASSESSED_WITH_MANDATORY_GATES' as const : 'EXPOSURE_UNKNOWN' as const,
    accountCurrency: accountCapitalFresh ? account?.currency : null,
    equity: accountCapitalFresh ? equity : null,
    openPositionCount: positions.length,
    pendingOrderCount: orders.length,
    existingPositionsRiskCurrency: positionsKnown ? positionsRiskCurrency : null,
    existingPendingRiskCurrency: ordersKnown ? pendingRiskCurrency : null,
    currencyRiskConcentration,
    currencyRiskExposures: positionsKnown && ordersKnown ? currencyRiskExposures : [],
    existingRiskPercent: positionsKnown && ordersKnown ? existingRiskPercent : null,
    proposedRiskPercent,
    projectedCombinedRiskPercent: positionsKnown && ordersKnown ? projectedRiskPercent : null,
    maxCombinedRiskPercent: MAX_COMBINED_RISK_PCT,
    portfolioValuationTickMaxAgeMs,
    portfolioValuationTickCurrency: accountCapitalFresh ? account?.currency : null,
    checks: {
      accountCapitalFresh,
      portfolioValuationTicksFresh: positionsKnown && ordersKnown,
      accountCapitalCoherent: capitalCoherence?.ready === true,
      strategyRiskSettingsValid: settingsResult.ready,
      existingPositionsRiskKnown: positionsKnown,
      pendingOrdersRiskKnown: ordersKnown,
      withinCombinedRiskCeiling,
      positionCountWithinLimit,
      dailyLossLimitVerified,
      maxDrawdownVerified
    },
    exposureKnown,
    dailyLossPercent: equityHistory?.dailyLossPercent ?? null,
    dailyLossLimitPercent: settingsResult.ready ? settingsResult.settings.dailyLossLimitPercent : null,
    observedMaxDrawdownPercent: equityHistory?.observedMaxDrawdownPercent ?? null,
    maxDrawdownLimitPercent: settingsResult.ready ? settingsResult.settings.maxDrawdownPercent : null,
    equityHistorySnapshotCount: equityHistory?.snapshotCount ?? 0,
    equityHistoryMaxGapMs: equityHistory?.maxObservedGapMs ?? null,
    equityHistoryHashIntegrity: equityHistory?.hashChainIntegrity ?? 'UNAVAILABLE',
    equityHistoryHashVerifiedRows: equityHistory?.hashChainVerifiedRows ?? 0,
    equityHistoryHashLegacyRows: equityHistory?.hashChainLegacyRows ?? 0,
    equityHistoryHashInvalidRows: equityHistory?.hashChainInvalidRows ?? 0,
    portfolioRiskReady: Boolean(capitalCoherence?.ready === true && exposureKnown && withinCombinedRiskCeiling && positionCountWithinLimit && dailyLossLimitVerified && maxDrawdownVerified),
    blockers,
    readOnly: true as const,
    brokerRequestsMade: false as const,
    workerRuntimeEnabled: false as const,
    schedulerEnabled: false as const,
    backtestingEnabled: false as const,
    executionEnabled: false as const,
    tradingReady: false as const
  };
}
