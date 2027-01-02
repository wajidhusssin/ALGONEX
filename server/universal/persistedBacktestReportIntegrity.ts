import { buildBacktestReportIntegrityRecord, verifyBacktestReportIntegrityChain } from './backtestReportIntegrity.ts';

export const BACKTEST_REPORT_INTEGRITY_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS algonex_backtest_report_integrity (
  chain_position BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL UNIQUE REFERENCES algonex_backtest_reports(run_id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  previous_hash CHAR(64),
  report_hash CHAR(64) NOT NULL CHECK (report_hash ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (user_id, chain_position),
  CHECK (previous_hash IS NULL OR previous_hash ~ '^[a-f0-9]{64}$')
)`;

export const BACKTEST_REPORT_INTEGRITY_OWNER_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_backtest_report_integrity_owner_idx
ON algonex_backtest_report_integrity (user_id, chain_position)
`;

export const BACKTEST_REPORT_INTEGRITY_IMMUTABILITY_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION algonex_reject_backtest_report_integrity_mutation()
RETURNS trigger AS $body$
BEGIN
  RAISE EXCEPTION 'Backtest report integrity history is append-only';
END;
$body$ LANGUAGE plpgsql
`;

export const BACKTEST_REPORT_INTEGRITY_IMMUTABILITY_TRIGGER_SQL = `
DROP TRIGGER IF EXISTS algonex_backtest_report_integrity_immutable ON algonex_backtest_report_integrity;
CREATE TRIGGER algonex_backtest_report_integrity_immutable
BEFORE UPDATE OR DELETE ON algonex_backtest_report_integrity
FOR EACH ROW EXECUTE FUNCTION algonex_reject_backtest_report_integrity_mutation()
`;

type Transaction = { unsafe(query: string, parameters?: unknown[]): Promise<any[]> };
type TransactionalSql = { begin<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T> };

/**
 * Append an integrity record inside a caller-owned transaction.
 * This permits report persistence and its integrity entry to commit or roll back together.
 */
export async function appendPersistedBacktestReportIntegrityInTransaction(
  transaction: Transaction,
  input: { ownerId: unknown; runId: unknown }
) {
  if (typeof input?.ownerId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.ownerId) ||
      (typeof input.runId !== 'string' && typeof input.runId !== 'number') ||
      !/^[1-9][0-9]{0,18}$/.test(String(input.runId))) {
    return { saved: false as const, reason: 'Owner or persisted report identifier is invalid.' };
  }

  await transaction.unsafe(
    'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
    [input.ownerId, 'backtest-report-integrity']
  );
  const reports = await transaction.unsafe(
    'SELECT run_id, user_id, strategy_id, snapshot_id, strategy_content_hash, result_payload, created_at FROM algonex_backtest_reports WHERE user_id = $1 AND run_id = $2 LIMIT 1',
    [input.ownerId, String(input.runId)]
  );
  if (!reports.length) return { saved: false as const, reason: 'Persisted report was not found for this owner.' };
  const report = reports[0];
  const createdAt = report.created_at instanceof Date
    ? report.created_at.toISOString()
    : new Date(report.created_at).toISOString();
  const existingRecord = await transaction.unsafe(
    'SELECT previous_hash, report_hash, user_id, strategy_id FROM algonex_backtest_report_integrity WHERE run_id = $1 LIMIT 1',
    [String(report.run_id)]
  );
  if (existingRecord.length) {
    try {
      const expected = buildBacktestReportIntegrityRecord({
        ownerId: report.user_id, strategyId: report.strategy_id, runId: String(report.run_id),
        snapshotId: String(report.snapshot_id).trim(),
        strategyContentHash: String(report.strategy_content_hash).trim(),
        createdAtUtc: createdAt, result: report.result_payload
      }, existingRecord[0].previous_hash == null ? null : String(existingRecord[0].previous_hash));
      if (existingRecord[0].user_id === input.ownerId && existingRecord[0].strategy_id === report.strategy_id &&
          existingRecord[0].report_hash === expected.reportHash) {
        return { saved: true as const, reused: true as const, reportHash: expected.reportHash };
      }
    } catch { /* Fail closed below. */ }
    return { saved: false as const, reason: 'Report already has a different integrity record.' };
  }
  const previous = await transaction.unsafe(
    'SELECT report_hash FROM algonex_backtest_report_integrity WHERE user_id = $1 ORDER BY chain_position DESC LIMIT 1',
    [input.ownerId]
  );
  const previousHash = previous.length ? String(previous[0].report_hash) : null;
  let integrity;
  try {
    integrity = buildBacktestReportIntegrityRecord({
      ownerId: report.user_id,
      strategyId: report.strategy_id,
      runId: String(report.run_id),
      snapshotId: String(report.snapshot_id).trim(),
      strategyContentHash: String(report.strategy_content_hash).trim(),
      createdAtUtc: createdAt,
      result: report.result_payload
    }, previousHash);
  } catch {
    return { saved: false as const, reason: 'Persisted report fields failed integrity validation.' };
  }
  const inserted = await transaction.unsafe(
    'INSERT INTO algonex_backtest_report_integrity (run_id, user_id, strategy_id, previous_hash, report_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6::timestamptz) ON CONFLICT (run_id) DO NOTHING RETURNING report_hash',
    [String(report.run_id), input.ownerId, report.strategy_id, previousHash, integrity.reportHash, createdAt]
  );
  if (!inserted.length) {
    const existing = await transaction.unsafe(
      'SELECT report_hash, user_id, strategy_id FROM algonex_backtest_report_integrity WHERE run_id = $1 LIMIT 1',
      [String(report.run_id)]
    );
    if (existing.length && existing[0].user_id === input.ownerId &&
        existing[0].strategy_id === report.strategy_id && existing[0].report_hash === integrity.reportHash) {
      return { saved: true as const, reused: true as const, reportHash: integrity.reportHash };
    }
    return { saved: false as const, reason: 'Report already has a different integrity record.' };
  }
  return { saved: true as const, reused: false as const, reportHash: integrity.reportHash };
}

/** Standalone wrapper for integrity backfills; report writers should use the transaction helper above. */
export async function appendPersistedBacktestReportIntegrity(
  sql: TransactionalSql,
  input: { ownerId: unknown; runId: unknown }
) {
  if (typeof input?.ownerId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.ownerId) ||
      (typeof input.runId !== 'string' && typeof input.runId !== 'number') ||
      !/^[1-9][0-9]{0,18}$/.test(String(input.runId))) {
    return { saved: false as const, reason: 'Owner or persisted report identifier is invalid.' };
  }
  return sql.begin(transaction => appendPersistedBacktestReportIntegrityInTransaction(transaction, input));
}


/**
 * Verify the complete owner-wide chain using persisted report payloads joined to
 * their immutable ledger rows. Missing ledger entries and identity mismatches fail closed.
 */
export function verifyPersistedBacktestReportRows(rows: any[], missingCount = 0) {
  if (!Array.isArray(rows) || !Number.isSafeInteger(missingCount) || missingCount < 0) {
    return { valid: false as const, checked: 0, errors: ['Persisted report integrity input is malformed.'], latestHash: null, missingCount: 0 };
  }
  const identityErrors: string[] = [];
  let records;
  try {
    records = rows.map((row, index) => {
      if (!row || typeof row !== 'object') throw new Error('Persisted integrity row is malformed.');
      if (row.integrity_user_id !== row.report_user_id || row.integrity_strategy_id !== row.report_strategy_id) {
        identityErrors.push(\`Integrity row \${index + 1} owner or strategy identity does not match its report.\`);
      }
      const createdAt = row.created_at instanceof Date
        ? row.created_at.toISOString()
        : new Date(row.created_at).toISOString();
      return {
        ownerId: String(row.report_user_id),
        strategyId: String(row.report_strategy_id),
        runId: String(row.run_id),
        snapshotId: String(row.snapshot_id).trim(),
        strategyContentHash: String(row.strategy_content_hash).trim(),
        createdAtUtc: createdAt,
        result: row.result_payload,
        previousHash: row.previous_hash == null ? null : String(row.previous_hash).trim(),
        reportHash: String(row.report_hash).trim()
      };
    });
  } catch {
    return { valid: false as const, checked: 0, errors: ['Persisted report integrity rows contain malformed fields.'], latestHash: null, missingCount };
  }
  const verified = verifyBacktestReportIntegrityChain(records);
  const errors = [...identityErrors, ...verified.errors];
  if (missingCount > 0) errors.push(\`\${missingCount} persisted report(s) have no integrity ledger entry.\`);
  return {
    valid: verified.valid && identityErrors.length === 0 && missingCount === 0,
    checked: verified.checked,
    errors,
    latestHash: verified.latestHash ?? null,
    missingCount
  };
}
