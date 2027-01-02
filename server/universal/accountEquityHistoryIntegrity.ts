import { createHash } from 'node:crypto';

export interface AccountEquityHistoryRecord {
  userId: string;
  accountId: string;
  terminalId: string;
  bucketAt: string;
  capturedAt: string;
  currency: string;
  balance: number;
  equity: number;
  source: 'MT5_AUTHENTICATED' | 'CTRADER_OAUTH_AUTHENTICATED';
}
export interface AccountEquityHistoryHashRow extends Record<string, unknown> {
  user_id?: unknown;
  account_id?: unknown;
  terminal_id?: unknown;
  bucket_at?: unknown;
  captured_at?: unknown;
  currency?: unknown;
  balance?: unknown;
  equity?: unknown;
  source?: unknown;
  hash_version?: unknown;
  previous_hash?: unknown;
  record_hash?: unknown;
}
const HASH_PATTERN = /^[a-f0-9]{64}$/;
const canonicalUtc = (value: unknown): string | null => {
  const date = value instanceof Date ? value.toISOString() : value;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(date)) return null;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString() === date ? date : null;
};
const money8 = (value: unknown): string | null => {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric >= 1e16) return null;
  return numeric.toFixed(8);
};
export function buildAccountEquityHistoryHash(record: AccountEquityHistoryRecord, previousHash: string | null) {
  const bucketAt = canonicalUtc(record?.bucketAt);
  const capturedAt = canonicalUtc(record?.capturedAt);
  const balance = money8(record?.balance);
  const equity = money8(record?.equity);
  const expectedBucket = capturedAt ? new Date(Math.floor(Date.parse(capturedAt) / 60000) * 60000).toISOString() : null;
  if (!record || typeof record.userId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(record.userId) ||
      typeof record.accountId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(record.accountId) ||
      typeof record.terminalId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(record.terminalId) ||
      !bucketAt || !capturedAt || bucketAt !== expectedBucket || !/^[A-Z]{3}$/.test(record.currency) ||
      !balance || !equity || !['MT5_AUTHENTICATED','CTRADER_OAUTH_AUTHENTICATED'].includes(record.source) ||
      (previousHash !== null && (typeof previousHash !== 'string' || !HASH_PATTERN.test(previousHash)))) {
    return { valid: false as const, reason: 'Equity history hash input is malformed.', hash: null };
  }
  const payload = JSON.stringify([
    1, record.userId, record.accountId, record.terminalId, bucketAt, capturedAt,
    record.currency, balance, equity, record.source, previousHash
  ]);
  return { valid: true as const, reason: null, hash: createHash('sha256').update(payload, 'utf8').digest('hex') };
}

export function verifyAccountEquityHistoryChain(rows: unknown) {
  const empty = { total: 0, verified: 0, legacyUnverified: 0, invalid: 0, verifiedCapturedAt: [] as string[], integrity: 'EMPTY' as const };
  if (!Array.isArray(rows) || rows.length > 100_000) {
    return { ...empty, invalid: 1, integrity: 'INVALID_INPUT' as const, reason: 'Equity history verification requires at most 100,000 rows.' };
  }
  const ordered = [...rows as AccountEquityHistoryHashRow[]].sort((a, b) => {
    const left = canonicalUtc(a?.captured_at) || '';
    const right = canonicalUtc(b?.captured_at) || '';
    return left.localeCompare(right);
  });
  let legacyUnverified = 0, verified = 0, invalid = 0;
  let previousHash: string | null = null;
  let versionedStarted = false;
  let previousCapturedAt = '';
  let chainScope: { userId: string; accountId: string; terminalId: string; source: string } | null = null;
  const verifiedCapturedAt: string[] = [];
  for (const row of ordered) {
    const capturedAt = canonicalUtc(row?.captured_at);
    const bucketAt = canonicalUtc(row?.bucket_at);
    if (!capturedAt || !bucketAt || capturedAt <= previousCapturedAt ||
        typeof row?.user_id !== 'string' || typeof row?.account_id !== 'string' ||
        typeof row?.terminal_id !== 'string' || typeof row?.currency !== 'string' ||
        typeof row?.source !== 'string') {
      invalid++; continue;
    }
    previousCapturedAt = capturedAt;
    if (!chainScope) chainScope = { userId: row.user_id, accountId: row.account_id, terminalId: row.terminal_id, source: row.source };
    else if (chainScope.userId !== row.user_id || chainScope.accountId !== row.account_id ||
        chainScope.terminalId !== row.terminal_id || chainScope.source !== row.source) {
      invalid++; continue;
    }
    if (row.hash_version === 0 && row.previous_hash == null && row.record_hash == null && !versionedStarted) {
      legacyUnverified++;
      continue;
    }
    if (row.hash_version !== 1 || (versionedStarted && row.previous_hash !== previousHash) ||
        (row.previous_hash !== null && (typeof row.previous_hash !== 'string' || !HASH_PATTERN.test(row.previous_hash))) ||
        typeof row.record_hash !== 'string' || !HASH_PATTERN.test(row.record_hash)) {
      invalid++; continue;
    }
    if (!versionedStarted && row.previous_hash !== null) legacyUnverified++;
    const record: AccountEquityHistoryRecord = {
      userId: row.user_id, accountId: row.account_id, terminalId: row.terminal_id,
      bucketAt, capturedAt, currency: row.currency,
      balance: Number(row.balance), equity: Number(row.equity),
      source: row.source as AccountEquityHistoryRecord['source']
    };
    const calculated = buildAccountEquityHistoryHash(record, row.previous_hash as string | null);
    if (!calculated.valid || calculated.hash !== row.record_hash) {
      invalid++; continue;
    }
    versionedStarted = true;
    previousHash = row.record_hash;
    verified++;
    verifiedCapturedAt.push(capturedAt);
  }
  return {
    total: rows.length, verified, legacyUnverified, invalid, verifiedCapturedAt,
    integrity: invalid > 0 ? 'TAMPER_OR_GAP_DETECTED' as const :
      legacyUnverified > 0 ? 'PARTIALLY_VERIFIABLE' as const :
      verified === 0 ? 'UNVERIFIED' as const : 'VERIFIED' as const
  };
}

type EquityHistorySql = {
  begin<T>(callback: (transaction: { unsafe(query: string, parameters?: unknown[]): Promise<any> }) => Promise<T>): Promise<T>;
};

/** Append one immutable account sample under an account-scoped transaction lock. */
export async function persistAccountEquityHistorySnapshot(sql: EquityHistorySql, record: AccountEquityHistoryRecord) {
  return sql.begin(async (transaction) => {
    await transaction.unsafe(
      'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
      [record.userId, record.accountId + ':' + record.terminalId]
    );
    const duplicate = await transaction.unsafe(
      'SELECT 1 FROM algonex_account_equity_history WHERE user_id = $1 AND account_id = $2 AND terminal_id = $3 AND bucket_at = $4 LIMIT 1',
      [record.userId, record.accountId, record.terminalId, record.bucketAt]
    );
    if (duplicate.length) return { saved: false as const, duplicate: true as const, reason: 'A snapshot for this account minute already exists.' };
    const priorRows = await transaction.unsafe(
      'SELECT captured_at, hash_version, record_hash FROM algonex_account_equity_history WHERE user_id = $1 AND account_id = $2 AND terminal_id = $3 ORDER BY captured_at DESC LIMIT 1',
      [record.userId, record.accountId, record.terminalId]
    );
    let previousHash: string | null = null;
    if (priorRows.length) {
      const prior = priorRows[0];
      const priorAt = canonicalUtc(prior.captured_at);
      const currentAt = canonicalUtc(record.capturedAt);
      if (!priorAt || !currentAt || currentAt <= priorAt) return { saved: false as const, duplicate: false as const, reason: 'Snapshot timestamp is not later than the prior account sample.' };
      if (prior.hash_version === 1) {
        if (typeof prior.record_hash !== 'string' || !HASH_PATTERN.test(prior.record_hash)) return { saved: false as const, duplicate: false as const, reason: 'The prior equity history hash is invalid.' };
        previousHash = prior.record_hash;
      } else if (prior.hash_version !== 0) {
        return { saved: false as const, duplicate: false as const, reason: 'The prior equity history version is unsupported.' };
      }
    }
    const calculated = buildAccountEquityHistoryHash(record, previousHash);
    if (!calculated.valid || !calculated.hash) return { saved: false as const, duplicate: false as const, reason: calculated.reason };
    const inserted = await transaction.unsafe(
      `INSERT INTO algonex_account_equity_history
       (user_id, account_id, terminal_id, bucket_at, captured_at, currency, balance, equity, source, hash_version, previous_hash, record_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11)
       ON CONFLICT (user_id, account_id, terminal_id, bucket_at) DO NOTHING
       RETURNING record_hash`,
      [record.userId, record.accountId, record.terminalId, record.bucketAt, record.capturedAt,
       record.currency, record.balance.toFixed(8), record.equity.toFixed(8), record.source, previousHash, calculated.hash]
    );
    return inserted.length
      ? { saved: true as const, duplicate: false as const, hash: calculated.hash }
      : { saved: false as const, duplicate: true as const, reason: 'A concurrent snapshot already exists for this account minute.' };
  });
}

export const ACCOUNT_EQUITY_HISTORY_HASH_COLUMNS_MIGRATION_SQL = `
ALTER TABLE algonex_account_equity_history
  ADD COLUMN IF NOT EXISTS hash_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS previous_hash TEXT,
  ADD COLUMN IF NOT EXISTS record_hash TEXT
`;
export const ACCOUNT_EQUITY_HISTORY_HASH_CONSTRAINTS_SQL = `
DO $block$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'algonex_account_equity_history_hash_shape_check') THEN
    ALTER TABLE algonex_account_equity_history
      ADD CONSTRAINT algonex_account_equity_history_hash_shape_check
      CHECK (
        (hash_version = 0 AND previous_hash IS NULL AND record_hash IS NULL) OR
        (hash_version = 1 AND (previous_hash IS NULL OR previous_hash ~ '^[a-f0-9]{64}$')
          AND record_hash IS NOT NULL AND record_hash ~ '^[a-f0-9]{64}$')
      );
  END IF;
END
$block$;
`;
export const ACCOUNT_EQUITY_HISTORY_IMMUTABILITY_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION algonex_reject_account_equity_history_mutation()
RETURNS trigger AS $body$
BEGIN
  RAISE EXCEPTION 'Account equity history is append-only';
END;
$body$ LANGUAGE plpgsql
`;
export const ACCOUNT_EQUITY_HISTORY_IMMUTABILITY_TRIGGER_SQL = `
DROP TRIGGER IF EXISTS algonex_account_equity_history_immutable ON algonex_account_equity_history;
CREATE TRIGGER algonex_account_equity_history_immutable
BEFORE UPDATE OR DELETE ON algonex_account_equity_history
FOR EACH ROW EXECUTE FUNCTION algonex_reject_account_equity_history_mutation()
`;
