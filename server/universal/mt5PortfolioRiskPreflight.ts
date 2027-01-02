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
      if (!Number.isFinite(pendingRiskCurrency)) { ordersKnown = false; break; }
    }
  }
  if (!accountScopeValid) blockers.push('Selected account is not an authenticated MT5 account belonging to this owner.');
  if (!accountCapitalFresh) blockers.push('Fresh account equity and ISO currency are required for portfolio risk calculation.');
  if (!settingsResult.ready || !settingsResult.settings) blockers.push('Valid strategy risk settings are required before reserving a proposed trade risk budget.');
  if (!positionsKnown) blockers.push('Existing position stop risk is unknown because a record, stop, symbol valuation or timestamp failed validation.');
  if (!ordersKnown) blockers.push('Pending-order stop risk is unknown because a record, stop, symbol valuation or timestamp failed validation.');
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
  const exposureKnown = Boolean(accountCapitalFresh && settingsResult.ready && positionsKnown && ordersKnown);
  return {
    status: exposureKnown ? 'EXPOSURE_ASSESSED_WITH_MANDATORY_GATES' as const : 'EXPOSURE_UNKNOWN' as const,
    accountCurrency: accountCapitalFresh ? account?.currency : null,
    equity: accountCapitalFresh ? equity : null,
    openPositionCount: positions.length,
    pendingOrderCount: orders.length,
    existingPositionsRiskCurrency: positionsKnown ? positionsRiskCurrency : null,
    existingPendingRiskCurrency: ordersKnown ? pendingRiskCurrency : null,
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
