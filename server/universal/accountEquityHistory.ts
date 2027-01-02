import type { AccountSnapshotRecord, TerminalRecord } from '../mt5/types.ts';

export const ACCOUNT_EQUITY_HISTORY_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS algonex_account_equity_history (
  user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  terminal_id TEXT NOT NULL,
  bucket_at TIMESTAMPTZ NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  balance NUMERIC(24, 8) NOT NULL CHECK (balance > 0),
  equity NUMERIC(24, 8) NOT NULL CHECK (equity > 0),
  source TEXT NOT NULL CHECK (source IN ('MT5_AUTHENTICATED', 'CTRADER_OAUTH_AUTHENTICATED')),
  PRIMARY KEY (user_id, account_id, terminal_id, bucket_at)
)`;
export const ACCOUNT_EQUITY_HISTORY_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_account_equity_history_time_idx
ON algonex_account_equity_history (user_id, account_id, terminal_id, captured_at DESC)
`;
export const ACCOUNT_EQUITY_HISTORY_SOURCE_MIGRATION_SQL = `
DO $block$
BEGIN
  ALTER TABLE algonex_account_equity_history
    DROP CONSTRAINT IF EXISTS algonex_account_equity_history_source_check;
  ALTER TABLE algonex_account_equity_history
    ADD CONSTRAINT algonex_account_equity_history_source_check
    CHECK (source IN ('MT5_AUTHENTICATED', 'CTRADER_OAUTH_AUTHENTICATED'));
END
$block$;
`;

export function buildAccountEquityHistoryRecord(snapshot: AccountSnapshotRecord, terminal: TerminalRecord) {
  const capturedAtMs = Date.parse(snapshot.updatedAtUtc);
  if (snapshot.source !== 'MT5_AUTHENTICATED' || snapshot.userId !== terminal.userId ||
      snapshot.terminalId !== terminal.terminalId || (terminal.accountId !== null && snapshot.accountId !== terminal.accountId) ||
      !Number.isFinite(capturedAtMs) || new Date(capturedAtMs).toISOString() !== snapshot.updatedAtUtc ||
      !/^[A-Z]{3}$/.test(snapshot.currency) || !Number.isFinite(snapshot.balance) || snapshot.balance <= 0 ||
      !Number.isFinite(snapshot.equity) || snapshot.equity <= 0 || capturedAtMs > Date.now()) return null;
  const bucketAt = new Date(Math.floor(capturedAtMs / 60000) * 60000).toISOString();
  return {
    userId: snapshot.userId,
    accountId: snapshot.accountId,
    terminalId: snapshot.terminalId,
    bucketAt,
    capturedAt: snapshot.updatedAtUtc,
    currency: snapshot.currency,
    balance: snapshot.balance,
    equity: snapshot.equity,
    source: 'MT5_AUTHENTICATED' as const
  };
}

export function buildCTraderAccountEquityHistoryRecord(input: {
  ownerUserId: string;
  accountId: string;
  environment: 'DEMO' | 'REAL';
  currency: string;
  balance: number;
  equity: number;
  capturedAt: number;
}) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.ownerUserId) ||
      !/^\d{1,24}$/.test(input.accountId) || !Number.isSafeInteger(Number(input.accountId)) ||
      !['DEMO', 'REAL'].includes(input.environment) || !/^[A-Z]{3}$/.test(input.currency) ||
      !Number.isFinite(input.balance) || input.balance <= 0 ||
      !Number.isFinite(input.equity) || input.equity <= 0 ||
      !Number.isSafeInteger(input.capturedAt) || input.capturedAt <= 0 || input.capturedAt > Date.now()) return null;
  const terminalId = 'CTRADER_' + input.environment;
  const capturedAt = new Date(input.capturedAt).toISOString();
  return {
    userId: input.ownerUserId,
    accountId: input.accountId,
    terminalId,
    bucketAt: new Date(Math.floor(input.capturedAt / 60000) * 60000).toISOString(),
    capturedAt,
    currency: input.currency,
    balance: input.balance,
    equity: input.equity,
    source: 'CTRADER_OAUTH_AUTHENTICATED' as const
  };
}

/**
 * Cross-checks the current authenticated broker capital against the newest
 * durable sample for the exact owner/account/terminal/source/currency scope.
 * A mismatch or stale sample blocks risk readiness; this never combines accounts.
 */
export function assessAccountEquityCapitalCoherence(input: {
  current: { userId: string; accountId: string; terminalId: string; source: string; currency: string; balance: number; equity: number; capturedAt: number };
  durable: { userId: string; accountId: string; terminalId: string; source: string; currency: string; balance: number; equity: number; capturedAt: string } | null;
  nowMs: number;
  minimumCapturedAt?: string;
  maxAgeMs?: number;
  maxDriftPercent?: number;
}) {
  const maxAgeMs = input.maxAgeMs ?? 60_000;
  const maxDriftPercent = input.maxDriftPercent ?? 0.25;
  const blocked = (reason: string) => ({ ready: false as const, balanceDriftPercent: null, equityDriftPercent: null, reason, tradingEnabled: false as const });
  const current = input.current;
  const durable = input.durable;
  if (!durable || !Number.isSafeInteger(input.nowMs) || input.nowMs <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      !Number.isFinite(maxDriftPercent) || maxDriftPercent < 0 ||
      !Number.isSafeInteger(current.capturedAt) || current.capturedAt <= 0 ||
      ![current.userId, current.accountId, current.terminalId].every((value) => typeof value === 'string' && value.trim().length > 0) ||
      !['MT5_AUTHENTICATED', 'CTRADER_OAUTH_AUTHENTICATED'].includes(current.source) ||
      (current.source === 'CTRADER_OAUTH_AUTHENTICATED' && !/^CTRADER_(DEMO|REAL)$/.test(current.terminalId)) ||
      (current.source === 'MT5_AUTHENTICATED' && current.terminalId.startsWith('CTRADER_')) ||
      !/^[A-Z]{3}$/.test(current.currency) ||
      ![current.balance, current.equity, durable.balance, durable.equity].every((value) => Number.isFinite(value) && value > 0)) {
    return blocked('Current and durable account-capital evidence is incomplete or invalid.');
  }
  const durableAt = parseUtc(durable.capturedAt);
  const minimumCapturedAt = input.minimumCapturedAt === undefined ? null : parseUtc(input.minimumCapturedAt);
  if (durableAt === null || (input.minimumCapturedAt !== undefined && (minimumCapturedAt === null || durableAt < minimumCapturedAt || current.capturedAt < minimumCapturedAt)) || current.userId !== durable.userId || current.accountId !== durable.accountId ||
      current.terminalId !== durable.terminalId || current.source !== durable.source || current.currency !== durable.currency) {
    return blocked('Current and durable capital evidence has a mismatched owner, account, terminal, source, currency or timestamp.');
  }
  const currentAge = input.nowMs - current.capturedAt;
  const durableAge = input.nowMs - durableAt;
  if (currentAge < 0 || durableAge < 0 || currentAge > maxAgeMs || durableAge > maxAgeMs ||
      Math.abs(current.capturedAt - durableAt) > maxAgeMs) {
    return blocked('Current and durable account-capital samples are future-dated, stale or too far apart.');
  }
  const drift = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)) * 100;
  const balanceDriftPercent = drift(current.balance, durable.balance);
  const equityDriftPercent = drift(current.equity, durable.equity);
  if (balanceDriftPercent > maxDriftPercent || equityDriftPercent > maxDriftPercent) {
    return { ready: false as const, balanceDriftPercent, equityDriftPercent, reason: 'Live broker balance or equity materially differs from the durable account-capital sample.', tradingEnabled: false as const };
  }
  return { ready: true as const, balanceDriftPercent, equityDriftPercent, reason: 'Live broker balance and equity agree with the recent durable sample for the same account.', tradingEnabled: false as const };
}

type EquityPoint = { capturedAt: string; currency: string; equity: number; source: string; userId: string; accountId: string; terminalId: string };

const parseUtc = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : null;
};

/**
 * Verifies daily loss and account-lifetime drawdown only when authenticated
 * snapshots continuously cover the required interval. This is deliberately
 * strict: missing or delayed connector syncs leave the risk gates blocked.
 */
export function assessAccountEquityHistory(input: {
  ownerUserId: string;
  accountId: string;
  terminalId: string;
  accountCurrency: string;
  accountUpdatedAtUtc: string;
  terminalRegisteredAtUtc: string;
  snapshots: unknown;
  nowMs?: number;
  maxGapMs?: number;
  maxRows?: number;
  source?: 'MT5_AUTHENTICATED' | 'CTRADER_OAUTH_AUTHENTICATED';
  integrity?: { total: number; verified: number; legacyUnverified: number; invalid: number; verifiedCapturedAt: string[] };
}) {
  const nowMs = input.nowMs ?? Date.now();
  const maxGapMs = input.maxGapMs ?? 60_000;
  const maxRows = input.maxRows ?? 100_000;
  const expectedSource = input.source ?? 'MT5_AUTHENTICATED';
  const integrity = input.integrity ?? null;
  const integrityDetails = {
    hashChainIntegrity: !integrity ? 'UNAVAILABLE' as const :
      integrity.invalid > 0 ? 'TAMPER_OR_GAP_DETECTED' as const :
      integrity.legacyUnverified > 0 ? 'PARTIALLY_VERIFIABLE' as const :
      integrity.verified > 0 ? 'VERIFIED' as const : 'UNVERIFIED' as const,
    hashChainVerifiedRows: integrity?.verified ?? 0,
    hashChainLegacyRows: integrity?.legacyUnverified ?? 0,
    hashChainInvalidRows: integrity?.invalid ?? 0
  };
  const blocked = (reason: string) => ({
    dailyLossVerified: false as const,
    maxDrawdownVerified: false as const,
    dailyLossPercent: null,
    observedMaxDrawdownPercent: null,
    snapshotCount: 0,
    maxObservedGapMs: null,
    dailyLossLimitPercent: null,
    maxDrawdownLimitPercent: null,
    blockers: [reason],
    ...integrityDetails,
    source: (expectedSource + '_EQUITY_HISTORY') as 'MT5_AUTHENTICATED_EQUITY_HISTORY' | 'CTRADER_OAUTH_AUTHENTICATED_EQUITY_HISTORY'
  });
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0 || !Number.isSafeInteger(maxGapMs) || maxGapMs < 1000 ||
      !Number.isSafeInteger(maxRows) || maxRows < 2 || !Array.isArray(input.snapshots) ||
      !/^[A-Z]{3}$/.test(input.accountCurrency)) return blocked('Equity history request or account currency is invalid.');
  if (input.snapshots.length < 2 || input.snapshots.length > maxRows) return blocked('At least two and no more than the configured bounded equity snapshots are required.');
  const registeredAt = parseUtc(input.terminalRegisteredAtUtc);
  const accountUpdatedAt = parseUtc(input.accountUpdatedAtUtc);
  if (registeredAt === null || accountUpdatedAt === null) return blocked('Terminal registration or current account snapshot timestamp is invalid.');
  if (registeredAt > nowMs || accountUpdatedAt > nowMs) return blocked('Terminal registration or current account snapshot timestamp is in the future.');
  if (!integrity || integrity.total !== input.snapshots.length || integrity.invalid > 0) {
    return blocked('Durable equity history hash verification is missing or detected tampering.');
  }
  const points: Array<{ time: number; equity: number }> = [];
  for (const raw of input.snapshots) {
    if (!raw || typeof raw !== 'object') return blocked('An equity history row is malformed.');
    const row = raw as EquityPoint;
    const time = parseUtc(row.capturedAt);
    if (row.userId !== input.ownerUserId || row.accountId !== input.accountId || row.terminalId !== input.terminalId ||
        row.currency !== input.accountCurrency || row.source !== expectedSource ||
        time === null || !Number.isFinite(row.equity) || row.equity <= 0) return blocked('Equity history contains a mismatched owner/account, currency, source, timestamp or value.');
    points.push({ time, equity: row.equity });
  }
  points.sort((a, b) => a.time - b.time);
  if (points.some((point, index) => index > 0 && point.time <= points[index - 1].time)) return blocked('Equity history contains duplicate or non-increasing timestamps.');
  const latest = points[points.length - 1];
  if (latest.time > nowMs || nowMs - latest.time > 90_000 ||
      Math.abs(latest.time - accountUpdatedAt) > 60_000) return blocked('The latest durable equity snapshot is not synchronized with the current account snapshot.');
  const maxObservedGapMs = points.slice(1).reduce((max, point, index) => Math.max(max, point.time - points[index].time), 0);
  if (maxObservedGapMs > maxGapMs) return blocked('Equity history has a sampling gap larger than the permitted one-minute risk-monitoring interval.');
  const utcDayStart = Date.parse(new Date(nowMs).toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const today = points.filter((point) => point.time >= utcDayStart);
  const firstToday = today[0];
  if (!firstToday || firstToday.time - utcDayStart > maxGapMs || today.length < 2) return blocked('Daily loss cannot be verified: the first UTC-day equity baseline or continuous one-minute same-day samples are missing.');
  const dailyGap = today.slice(1).reduce((max, point, index) => Math.max(max, point.time - today[index].time), 0);
  if (dailyGap > maxGapMs || latest.time - firstToday.time > 0 && latest.time - today[today.length - 1].time > 90_000) {
    return blocked('Daily equity samples do not cover the current UTC trading day at one-minute intervals.');
  }
  const verifiedTimestamps = new Set(integrity.verifiedCapturedAt);
  if (!today.every((point) => verifiedTimestamps.has(new Date(point.time).toISOString()))) {
    return blocked('Daily equity samples include legacy or unverified records; a complete authenticated hash chain is required.');
  }
  const dailyLossPercent = Math.max(0, ...today.map((point) => (firstToday.equity - point.equity) / firstToday.equity * 100));
  const firstLifetime = points[0];
  if (integrity.legacyUnverified > 0 || integrity.verified !== points.length || firstLifetime.time - registeredAt > maxGapMs || firstLifetime.time < registeredAt - 30_000) {
    return {
      dailyLossVerified: true as const,
      maxDrawdownVerified: false as const,
      dailyLossPercent,
      observedMaxDrawdownPercent: null,
      snapshotCount: points.length,
      maxObservedGapMs,
      dailyLossLimitPercent: null,
      maxDrawdownLimitPercent: null,
      blockers: ['Maximum drawdown cannot be verified because durable equity history does not begin at terminal registration or contains a legacy prefix.'],
      ...integrityDetails,
      source: (expectedSource + '_EQUITY_HISTORY') as 'MT5_AUTHENTICATED_EQUITY_HISTORY' | 'CTRADER_OAUTH_AUTHENTICATED_EQUITY_HISTORY'
    };
  }
  let peak = points[0].equity;
  let maxDrawdownPercent = 0;
  for (const point of points) {
    peak = Math.max(peak, point.equity);
    maxDrawdownPercent = Math.max(maxDrawdownPercent, (peak - point.equity) / peak * 100);
  }
  return {
    dailyLossVerified: true as const,
    maxDrawdownVerified: true as const,
    dailyLossPercent,
    observedMaxDrawdownPercent: maxDrawdownPercent,
    snapshotCount: points.length,
    maxObservedGapMs,
    dailyLossLimitPercent: null,
    maxDrawdownLimitPercent: null,
    blockers: [],
    ...integrityDetails,
    source: (expectedSource + '_EQUITY_HISTORY') as 'MT5_AUTHENTICATED_EQUITY_HISTORY' | 'CTRADER_OAUTH_AUTHENTICATED_EQUITY_HISTORY'
  };
}
