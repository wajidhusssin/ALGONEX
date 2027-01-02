import { assessBotJobLease } from './botWorkerJobLease.ts';

export type StagedJobDiagnosticState = 'PENDING_STAGED' | 'EXPIRED_STAGED' | 'CANCELLED_STAGED' | 'INVALID_RECORD';

export interface StagedJobDiagnosticInput {
  job_id?: unknown;
  job_kind?: unknown;
  strategy_id?: unknown;
  bot_id?: unknown;
  record_state?: unknown;
  cancelled_at?: unknown;
  lease_owner_id?: unknown;
  lease_token_hash?: unknown;
  lease_started_at?: unknown;
  lease_expires_at?: unknown;
  attempt_count?: unknown;
  max_attempts?: unknown;
  lease_generation?: unknown;
  worker_runtime_enabled?: unknown;
  execution_enabled?: unknown;
  created_at?: unknown;
  expires_at?: unknown;
  payload?: unknown;
}

export interface StagedJobDiagnostic {
  jobId: string | null;
  kind: string | null;
  strategyId: string | null;
  botId: string | null;
  cancelledAtUtc: string | null;
  leaseState: 'UNLEASED' | 'ACTIVE' | 'EXPIRED' | 'INVALID';
  leaseRecoverable: boolean;
  attemptCount: number;
  leaseGeneration: number;
  state: StagedJobDiagnosticState;
  reason: string | null;
  workerRuntimeEnabled: false;
  executionEnabled: false;
}

/**
 * Read-only classification for durable staged job records.
 * This function never mutates records, claims work, retries jobs, or enables execution.
 */
export function diagnoseStagedBotJob(
  record: StagedJobDiagnosticInput,
  nowMs = Date.now()
): StagedJobDiagnostic {
  const invalid = (reason: string): StagedJobDiagnostic => ({
    jobId: typeof record?.job_id === 'string' ? record.job_id : null,
    kind: typeof record?.job_kind === 'string' ? record.job_kind : null,
    strategyId: typeof record?.strategy_id === 'string' ? record.strategy_id : null,
    botId: typeof record?.bot_id === 'string' ? record.bot_id : null,
    cancelledAtUtc: null,
    leaseState: 'INVALID', leaseRecoverable: false, attemptCount: 0, leaseGeneration: 0,
    state: 'INVALID_RECORD',
    reason,
    workerRuntimeEnabled: false,
    executionEnabled: false
  });

  if (!record || typeof record !== 'object' || Array.isArray(record)) return invalid('Record must be an object.');
  if (typeof record.job_id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(record.job_id)) return invalid('Job identifier is invalid.');
  if (!['REFRESH_MARKET_DATA', 'RECONCILE_READ_ONLY_STATE', 'GENERATE_RESEARCH_REPORT'].includes(String(record.job_kind))) return invalid('Job kind is not on the non-trading allowlist.');
  if (record.record_state !== 'STAGED' && record.record_state !== 'CANCELLED') return invalid('Only STAGED or CANCELLED records are permitted.');
  if (record.worker_runtime_enabled !== false || record.execution_enabled !== false) {
    return invalid('Worker runtime and execution flags must both remain false.');
  }

  const parseTimestamp = (value: unknown): number => {
    if (value instanceof Date) return value.getTime();
    if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return Number.NaN;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : Number.NaN;
  };
  const createdAt = parseTimestamp(record.created_at);
  const expiresAt = parseTimestamp(record.expires_at);
  const cancelledAt = record.cancelled_at === undefined || record.cancelled_at === null
    ? null : parseTimestamp(record.cancelled_at);

  if (!Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isFinite(createdAt) || !Number.isFinite(expiresAt) ||
      createdAt > nowMs || expiresAt <= createdAt) {
    return invalid('Creation or expiry timestamps are invalid.');
  }
  if (expiresAt - createdAt > 15 * 60_000) return invalid('Record exceeds the 15-minute lifetime limit.');
  if (record.record_state === 'STAGED' && cancelledAt !== null) return invalid('Staged job unexpectedly has a cancellation timestamp.');
  if (record.record_state === 'CANCELLED' &&
      (!Number.isFinite(cancelledAt) || (cancelledAt as number) < createdAt || (cancelledAt as number) > nowMs)) {
    return invalid('Cancelled job timestamp is missing, malformed or future-dated.');
  }

  if (record.payload !== undefined) {
    let serialized: string;
    try { serialized = JSON.stringify(record.payload); } catch { return invalid('Payload is not serializable.'); }
    if (typeof serialized !== 'string' || new TextEncoder().encode(serialized).byteLength > 16 * 1024) {
      return invalid('Payload exceeds the 16 KB limit.');
    }
  }

  const lease = record.record_state === 'STAGED'
    ? assessBotJobLease({
        jobId: record.job_id, recordState: record.record_state,
        workerRuntimeEnabled: record.worker_runtime_enabled, executionEnabled: record.execution_enabled,
        leaseOwnerId: record.lease_owner_id, leaseTokenHash: record.lease_token_hash,
        leaseStartedAt: record.lease_started_at, leaseExpiresAt: record.lease_expires_at, attemptCount: record.attempt_count,
        maxAttempts: record.max_attempts, createdAt: record.created_at, jobExpiresAt: record.expires_at, nowMs
      })
    : { valid: record.lease_owner_id == null && record.lease_token_hash == null && record.lease_started_at == null && record.lease_expires_at == null,
        state: 'UNLEASED' as const, recoverable: false, attemptCount: 0, errors: ['Cancelled jobs cannot retain a lease.'] };
  if (!lease.valid) return invalid(lease.errors.join(' '));
  const leaseState = lease.state;
  const leaseRecoverable = lease.recoverable;
  const attemptCount = lease.attemptCount;
  const leaseGeneration = record.lease_generation ?? 0;
  if (!Number.isSafeInteger(leaseGeneration) || (leaseGeneration as number) < 0 || (leaseGeneration as number) > 2147483647 ||
      (leaseState !== 'UNLEASED' && (leaseGeneration as number) < 1)) return invalid('Lease generation is invalid or missing for an active lease.');
  const identity = { jobId: record.job_id, kind: record.job_kind as string, strategyId: typeof record.strategy_id === 'string' ? record.strategy_id : null, botId: typeof record.bot_id === 'string' ? record.bot_id : null };
  if (record.record_state === 'CANCELLED') return { ...identity, cancelledAtUtc: new Date(cancelledAt as number).toISOString(), leaseState: 'UNLEASED' as const, leaseRecoverable: false, attemptCount: 0, leaseGeneration: (leaseGeneration as number) || 0, state: 'CANCELLED_STAGED' as const, reason: 'Cancelled by the Owner; no worker or broker action was performed.', workerRuntimeEnabled: false as const, executionEnabled: false as const };
  if (expiresAt <= nowMs) {
    return { ...identity, cancelledAtUtc: null, leaseState, leaseRecoverable, attemptCount, leaseGeneration: leaseGeneration as number, state: 'EXPIRED_STAGED' as const, reason: 'Record expired; it remains staged and is not automatically retried or deleted.', workerRuntimeEnabled: false as const, executionEnabled: false as const };
  }
  return { ...identity, cancelledAtUtc: null, leaseState, leaseRecoverable, attemptCount, leaseGeneration: leaseGeneration as number, state: 'PENDING_STAGED' as const, reason: null, workerRuntimeEnabled: false as const, executionEnabled: false as const };
}

/** Applies an explicit bounded page and reports truncation only when extra records exist. */
export function pageStagedBotJobDiagnostics(
  records: StagedJobDiagnosticInput[],
  limit = 100
) {
  if (!Array.isArray(records) || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error('A valid staged-job diagnostic page and limit are required.');
  }
  return {
    records: records.slice(0, limit),
    truncated: records.length > limit
  };
}

/** Produces aggregate diagnostics without changing any database state. */
export function summarizeStagedBotJobs(records: StagedJobDiagnosticInput[], nowMs = Date.now()) {
  const jobs = records.map(record => diagnoseStagedBotJob(record, nowMs));
  return {
    total: jobs.length,
    pendingStaged: jobs.filter(job => job.state === 'PENDING_STAGED').length,
    expiredStaged: jobs.filter(job => job.state === 'EXPIRED_STAGED').length,
    cancelledStaged: jobs.filter(job => job.state === 'CANCELLED_STAGED').length,
    invalidRecords: jobs.filter(job => job.state === 'INVALID_RECORD').length,
    workerRuntimeEnabled: false as const,
    executionEnabled: false as const,
    jobs
  };
}
