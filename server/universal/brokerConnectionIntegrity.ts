export type BrokerIntegritySeverity = 'WARNING' | 'ERROR';
export type BrokerIntegrityIssue = { code: string; severity: BrokerIntegritySeverity; scope: string; message: string };

export interface BrokerConnectionIntegrityInput {
  terminal: {
    terminalId: unknown; accountId: unknown; status: unknown; terminalConnected: unknown;
    pingMs: unknown; lastHeartbeatUtc: unknown; lastSyncUtc: unknown; tradeAllowed?: unknown;
  };
  account: {
    accountId: unknown; terminalId: unknown; currency: unknown; balance: unknown;
    equity: unknown; margin: unknown; freeMargin: unknown; marginLevel: unknown;
    profit: unknown; updatedAtUtc: unknown;
  };
  symbols?: Array<{
    accountId: unknown; terminalId: unknown; symbol: unknown; digits: unknown; point: unknown;
    tickSize: unknown; tickValue: unknown; contractSize: unknown; volumeMin: unknown;
    volumeMax: unknown; volumeStep: unknown; bid: unknown; ask: unknown; tickTimeUtc: unknown;
    updatedAtUtc: unknown;
  }>;
  positions?: Array<{
    accountId: unknown; terminalId: unknown; ticket: unknown; symbol: unknown;
    side: unknown; volume: unknown; openPrice: unknown; currentPrice: unknown;
    updatedAtUtc: unknown;
  }>;
  orders?: Array<{
    accountId: unknown; terminalId: unknown; ticket: unknown; symbol: unknown;
    volume: unknown; state: unknown; updatedAtUtc: unknown;
  }>;
}

const canonicalUtc = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value ? ms : null;
};
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;

/** Validates read-only broker telemetry consistency; never grants trading or data-readiness approval. */
export function inspectBrokerConnectionIntegrity(input: BrokerConnectionIntegrityInput, nowMs = Date.now()) {
  const issues: BrokerIntegrityIssue[] = [];
  const add = (code: string, severity: BrokerIntegritySeverity, scope: string, message: string) =>
    issues.push({ code, severity, scope, message });
  if (!input || !input.terminal || !input.account || !Number.isSafeInteger(nowMs) || nowMs <= 0) {
    return { status: 'INVALID_INPUT' as const, issues: [{ code: 'INVALID_INPUT', severity: 'ERROR' as const, scope: 'snapshot', message: 'A complete broker snapshot and valid reference time are required.' }], checkedAtUtc: null, readOnly: true as const, tradingReady: false as const, executionEnabled: false as const };
  }
  const { terminal, account } = input;
  if (typeof terminal.terminalId !== 'string' || !terminal.terminalId || terminal.terminalId !== account.terminalId) add('TERMINAL_ID_MISMATCH','ERROR','account','Terminal identity does not match the account snapshot.');
  if (typeof terminal.accountId !== 'string' || terminal.accountId !== account.accountId) add('ACCOUNT_ID_MISMATCH','ERROR','account','Connected terminal account does not match the account snapshot.');
  if (terminal.status !== 'CONNECTED' || terminal.terminalConnected !== true) add('CONNECTION_NOT_ACTIVE','WARNING','connection','Broker terminal is not reporting an active connection.');
  if (terminal.tradeAllowed === true) add('BROKER_TRADE_FLAG_OBSERVED','WARNING','connection','Broker reports trading permission; ALGONEX execution remains disabled.');
  if (!nonNegative(terminal.pingMs) || terminal.pingMs > 120000) add('PING_INVALID_OR_HIGH','WARNING','connection','Broker latency is invalid or exceeds the 120-second diagnostic threshold.');
  const heartbeat = canonicalUtc(terminal.lastHeartbeatUtc);
  const sync = canonicalUtc(terminal.lastSyncUtc);
  if (heartbeat === null) add('HEARTBEAT_TIMESTAMP_INVALID','ERROR','connection','Heartbeat timestamp is missing or not canonical UTC.');
  else if (heartbeat > nowMs + 30000) add('HEARTBEAT_FROM_FUTURE','ERROR','connection','Heartbeat timestamp is unexpectedly in the future.');
  else if (nowMs - heartbeat > 120000) add('HEARTBEAT_STALE','WARNING','connection','No recent broker heartbeat was observed within two minutes.');
  if (sync === null) add('SYNC_TIMESTAMP_INVALID','ERROR','account','Last broker synchronization timestamp is missing or invalid.');
  else if (sync > nowMs + 30000) add('SYNC_FROM_FUTURE','ERROR','account','Broker synchronization timestamp is unexpectedly in the future.');
  else if (nowMs - sync > 300000) add('SYNC_STALE','WARNING','account','Broker account data is older than five minutes.');
  for (const [key,value] of Object.entries({ balance:account.balance,equity:account.equity,margin:account.margin,freeMargin:account.freeMargin,profit:account.profit })) {
    if (!finite(value) || (key !== 'profit' && value < 0)) add('ACCOUNT_VALUE_INVALID','ERROR','account',`Account field ${key} is not a valid finite ${key === 'profit' ? 'number' : 'non-negative amount'}.`);
  }
  if (finite(account.margin) && finite(account.freeMargin) && finite(account.equity) && account.margin + account.freeMargin > account.equity + Math.max(0.01, Math.abs(account.equity)*0.0001)) {
    add('MARGIN_TOTAL_EXCEEDS_EQUITY','WARNING','account','Reported margin plus free margin exceeds equity beyond rounding tolerance.');
  }
  if (typeof account.currency !== 'string' || !/^[A-Z]{3}$/.test(account.currency)) add('ACCOUNT_CURRENCY_INVALID','ERROR','account','Account currency must be a three-letter ISO-style code.');
  const accountUpdated = canonicalUtc(account.updatedAtUtc);
  if (accountUpdated === null) add('ACCOUNT_TIMESTAMP_INVALID','ERROR','account','Account update timestamp is missing or invalid.');
  else if (accountUpdated > nowMs + 30000) add('ACCOUNT_TIMESTAMP_FUTURE','ERROR','account','Account update timestamp is unexpectedly in the future.');
  else if (nowMs - accountUpdated > 300000) add('ACCOUNT_DATA_STALE','WARNING','account','Account values are older than five minutes.');
  if (!nonNegative(account.marginLevel)) add('MARGIN_LEVEL_INVALID','ERROR','account','Margin level must be a finite non-negative number.');
  const checkRows = (rows: any[] | undefined, kind: 'symbol'|'position'|'order') => {
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      const scope = kind;
      if (row.accountId !== account.accountId || row.terminalId !== terminal.terminalId) add('ROW_IDENTITY_MISMATCH','ERROR',scope,'A broker row belongs to a different account or terminal.');
      const ticket = kind === 'symbol' ? String(row.symbol ?? '') : String(row.ticket ?? '');
      if (!ticket) add('ROW_ID_MISSING','ERROR',scope,'A broker row is missing its symbol or ticket identity.');
      if (ticket && seen.has(ticket)) add('DUPLICATE_ROW_ID','ERROR',scope,'Duplicate broker row identity detected.');
      if (ticket) seen.add(ticket);
      if (canonicalUtc(row.updatedAtUtc) === null) add('ROW_TIMESTAMP_INVALID','ERROR',scope,'A broker row has a missing or invalid update timestamp.');
      if (kind === 'symbol') {
        const tickTime = canonicalUtc(row.tickTimeUtc);
        if (tickTime === null || tickTime > nowMs + 30000) add('SYMBOL_TICK_TIME_INVALID','ERROR',scope,'Symbol tick timestamp is missing, invalid, or in the future.');
        else if (nowMs - tickTime > 300000) add('SYMBOL_TICK_STALE','WARNING',scope,'Symbol quote is older than five minutes.');
        if (!Number.isSafeInteger(row.digits) || row.digits < 0 || row.digits > 12 ||
          !positive(row.point) || !positive(row.tickSize) || !positive(row.contractSize) ||
          !positive(row.volumeMin) || !positive(row.volumeMax) || !positive(row.volumeStep) ||
          row.volumeMax < row.volumeMin || row.tickValue < 0 || !finite(row.tickValue) ||
          !positive(row.bid) || !positive(row.ask) || row.ask < row.bid ||
          canonicalUtc(row.tickTimeUtc) === null) add('SYMBOL_SPEC_INVALID','ERROR',scope,'Symbol specification, quote, or tick timestamp is invalid.');
      } else if (kind === 'position') {
        if (!positive(row.volume) || !positive(row.openPrice) || !positive(row.currentPrice) || !['BUY','SELL'].includes(row.side)) add('POSITION_VALUE_INVALID','ERROR',scope,'Position side, volume, or price is invalid.');
      } else if (!positive(row.volume) || typeof row.state !== 'string' || !row.state) {
        add('ORDER_VALUE_INVALID','ERROR',scope,'Order volume or state is invalid.');
      }
    }
  };
  checkRows(input.symbols,'symbol');
  checkRows(input.positions,'position');
  checkRows(input.orders,'order');
  const errors = issues.filter(x=>x.severity==='ERROR').length;
  const warnings = issues.length-errors;
  return {
    status: errors ? 'INVALID' as const : warnings ? 'DEGRADED' as const : 'VALID' as const,
    issues, errorCount: errors, warningCount: warnings,
    checkedAtUtc: new Date(nowMs).toISOString(),
    readOnly: true as const, tradingReady: false as const, executionEnabled: false as const
  };
}
