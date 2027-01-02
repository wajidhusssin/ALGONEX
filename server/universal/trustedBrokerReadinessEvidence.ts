export interface TrustedMt5ReadinessInput {
  ownerUserId: string;
  strategyInstrument: string;
  strategyTimeframe: string;
  account: Record<string, unknown> | null;
  terminal: Record<string, unknown> | null;
  symbols: Array<Record<string, unknown>>;
  candles: Record<string, unknown> | null;
  positions: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
  nowMs?: number;
}
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const positive = (value: unknown): value is number => number(value) && value > 0;
const utcMs = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : null;
};
const ageWithin = (value: unknown, nowMs: number, maxAgeMs: number): boolean => {
  const parsed = utcMs(value);
  return parsed !== null && parsed <= nowMs + 30000 && nowMs - parsed <= maxAgeMs;
};
export const normalizeBrokerSymbol = (value: unknown): string => typeof value === 'string' ? value.trim().toUpperCase().replace(/[\s/_.-]+/g, '') : '';

/**
 * Evaluates already-ingested, server-authenticated MT5 state only.
 * Does not poll a terminal, call a broker, or authorize trading.
 */
export function assessTrustedMt5ReadinessEvidence(input: TrustedMt5ReadinessInput) {
  const nowMs = input?.nowMs ?? Date.now();
  const account = input?.account;
  const terminal = input?.terminal;
  const accountId = object(account) && typeof account.accountId === 'string' ? account.accountId : '';
  const terminalId = object(terminal) && typeof terminal.terminalId === 'string' ? terminal.terminalId : '';
  const ownerScoped = Boolean(
    object(account) && object(terminal) &&
    account.userId === input.ownerUserId && terminal.userId === input.ownerUserId &&
    account.terminalId === terminalId && terminal.accountId === accountId &&
    account.source === 'MT5_AUTHENTICATED'
  );
  const accountConnected = Boolean(ownerScoped && terminal?.status === 'CONNECTED' && terminal?.terminalConnected === true);
  const accountFresh = Boolean(
    ownerScoped && ageWithin(account?.updatedAtUtc, nowMs, 300000) &&
    ageWithin(terminal?.lastHeartbeatUtc, nowMs, 120000) &&
    ageWithin(terminal?.lastSyncUtc, nowMs, 300000) &&
    number(account?.equity) && (account?.equity as number) > 0 &&
    number(account?.balance) && (account?.balance as number) >= 0 &&
    number(account?.margin) && (account?.margin as number) >= 0 &&
    number(account?.freeMargin) && (account?.freeMargin as number) >= 0
  );
  const wantedSymbol = normalizeBrokerSymbol(input?.strategyInstrument);
  const symbol = (input?.symbols ?? []).find(row =>
    object(row) && row.accountId === accountId && row.terminalId === terminalId &&
    row.userId === input.ownerUserId && row.source === 'MT5_AUTHENTICATED' &&
    normalizeBrokerSymbol(row.symbol) === wantedSymbol
  );
  const symbolMapped = Boolean(wantedSymbol && symbol);
  const symbolMetadataFresh = Boolean(
    symbolMapped && ageWithin(symbol?.updatedAtUtc, nowMs, 300000) &&
    Number.isSafeInteger(symbol?.digits) && (symbol?.digits as number) >= 0 && (symbol?.digits as number) <= 12 &&
    positive(symbol?.point) && positive(symbol?.tickSize) && positive(symbol?.contractSize) &&
    positive(symbol?.volumeMin) && positive(symbol?.volumeMax) &&
    number(symbol?.volumeStep) && (symbol?.volumeStep as number) > 0 &&
    (symbol?.volumeMax as number) >= (symbol?.volumeMin as number)
  );
  const quoteFresh = Boolean(
    symbolMetadataFresh && positive(symbol?.bid) && positive(symbol?.ask) &&
    (symbol?.ask as number) >= (symbol?.bid as number) &&
    ageWithin(symbol?.tickTimeUtc, nowMs, 120000)
  );
  const history = input?.candles;
  const candles = object(history) && Array.isArray(history.candles) ? history.candles : [];
  const historyReady = Boolean(
    ownerScoped && object(history) &&
    history.accountId === accountId && history.userId === input.ownerUserId &&
    history.source === 'MT5_AUTHENTICATED' &&
    normalizeBrokerSymbol(history.symbol) === wantedSymbol &&
    typeof history.timeframe === 'string' && history.timeframe.toUpperCase() === String(input.strategyTimeframe || '').toUpperCase() &&
    candles.length >= 100 && candles.length <= 2000 &&
    ageWithin(history.updatedAtUtc, nowMs, 1800000) &&
    candles.every((c: unknown) => object(c) && positive(c.open) && positive(c.high) && positive(c.low) && positive(c.close) &&
      number(c.volume) && c.volume >= 0 && (c.high as number) >= Math.max(c.open as number, c.close as number) &&
      (c.low as number) <= Math.min(c.open as number, c.close as number) && (c.high as number) >= (c.low as number))
  );
  const positionRowsValid = (input?.positions ?? []).every(row =>
    object(row) && row.accountId === accountId && row.terminalId === terminalId && row.userId === input.ownerUserId &&
    typeof row.ticket === 'string' && Boolean(row.ticket) && ['BUY', 'SELL'].includes(String(row.side)) &&
    positive(row.volume) && positive(row.openPrice) && positive(row.currentPrice) && ageWithin(row.updatedAtUtc, nowMs, 300000)
  );
  const orderRowsValid = (input?.orders ?? []).every(row =>
    object(row) && row.accountId === accountId && row.terminalId === terminalId && row.userId === input.ownerUserId &&
    typeof row.ticket === 'string' && Boolean(row.ticket) && positive(row.volume) &&
    typeof row.state === 'string' && Boolean(row.state) && ageWithin(row.updatedAtUtc, nowMs, 300000)
  );
  const portfolioRiskReady = false;
  const blockers = [
    ...(!accountConnected ? ['No owner-scoped, authenticated MT5 account is confirmed connected.'] : []),
    ...(!accountFresh ? ['Authenticated account, heartbeat or synchronization data is missing or stale.'] : []),
    ...(!symbolMapped ? ['The strategy instrument has no exact authenticated MT5 symbol mapping.'] : []),
    ...(!symbolMetadataFresh ? ['Authenticated symbol metadata is missing, invalid or stale.'] : []),
    ...(!quoteFresh ? ['A fresh, valid authenticated bid/ask quote is unavailable.'] : []),
    ...(!historyReady ? ['At least 100 fresh, valid authenticated candles for the exact strategy symbol/timeframe are required.'] : []),
    ...(!positionRowsValid ? ['One or more stored positions failed account scope, freshness or value validation.'] : []),
    ...(!orderRowsValid ? ['One or more stored orders failed account scope, freshness or value validation.'] : []),
    'Portfolio risk approval is not connected to this preflight and remains blocked.'
  ];
  return {
    provider: 'MT5' as const,
    status: ownerScoped ? 'AUTHENTICATED_SNAPSHOT_INSPECTED' as const : 'NO_TRUSTED_SNAPSHOT' as const,
    accountRef: ownerScoped ? accountId : null,
    checks: { accountConnected, accountFresh, symbolMapped, symbolMetadataFresh, quoteFresh, historyReady, portfolioRiskReady, positionRowsValid, orderRowsValid },
    evidence: {
      source: 'MT5_AUTHENTICATED_SERVER_STORE' as const,
      ownerScoped,
      accountUpdatedAtUtc: ownerScoped ? account?.updatedAtUtc : null,
      heartbeatAtUtc: ownerScoped ? terminal?.lastHeartbeatUtc : null,
      lastSyncAtUtc: ownerScoped ? terminal?.lastSyncUtc : null,
      symbol: symbolMapped ? symbol?.symbol : null,
      quoteAtUtc: symbolMapped ? symbol?.tickTimeUtc : null,
      historyBars: historyReady ? candles.length : 0,
      historyUpdatedAtUtc: historyReady ? history?.updatedAtUtc : null,
      positionsChecked: (input?.positions ?? []).length,
      ordersChecked: (input?.orders ?? []).length
    },
    blockers,
    readOnly: true as const,
    brokerRequestsMade: false as const,
    snapshotFetchedDuringAssessment: false as const,
    workerRuntimeEnabled: false as const,
    schedulerEnabled: false as const,
    backtestingEnabled: false as const,
    executionEnabled: false as const,
    tradingReady: false as const
  };
}
