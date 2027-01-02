export type StagedJobDiagnosticState = 'PENDING_STAGED' | 'EXPIRED_STAGED' | 'INVALID_RECORD';

export interface StagedJobDiagnosticInput {
  job_id?: unknown;
  record_state?: unknown;
  worker_runtime_enabled?: unknown;
  execution_enabled?: unknown;
  created_at?: unknown;
  expires_at?: unknown;
  payload?: unknown;
}

export interface StagedJobDiagnostic {
  jobId: string | null;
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
    state: 'INVALID_RECORD',
    reason,
    workerRuntimeEnabled: false,
    executionEnabled: false
  });

  if (!record || typeof record !== 'object' || Array.isArray(record)) return invalid('Record must be an object.');
  if (typeof record.job_id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(record.job_id)) return invalid('Job identifier is invalid.');
  if (record.record_state !== 'STAGED') return invalid('Only STAGED records are permitted.');
  if (record.worker_runtime_enabled !== false || record.execution_enabled !== false) {
    return invalid('Worker runtime and execution flags must both remain false.');
  }

  const parseTimestamp = (value: unknown): number => {
    if (value instanceof Date) return value.getTime();
    if (typeof value !== 'string' ||
      !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(value)) return Number.NaN;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : Number.NaN;
  };
  const createdAt = parseTimestamp(record.created_at);
  const expiresAt = parseTimestamp(record.expires_at);

  if (!Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isFinite(createdAt) || !Number.isFinite(expiresAt) ||
      createdAt > nowMs || expiresAt <= createdAt) {
    return invalid('Creation or expiry timestamps are invalid.');
  }
  if (expiresAt - createdAt > 15 * 60_000) return invalid('Record exceeds the 15-minute lifetime limit.');

  if (record.payload !== undefined) {
    let serialized: string;
    try { serialized = JSON.stringify(record.payload); } catch { return invalid('Payload is not serializable.'); }
    if (typeof serialized !== 'string' || new TextEncoder().encode(serialized).byteLength > 16 * 1024) {
      return invalid('Payload exceeds the 16 KB limit.');
    }
  }

  if (expiresAt <= nowMs) {
    return { jobId: record.job_id, state: 'EXPIRED_STAGED', reason: 'Record expired; it remains staged and is not automatically retried or deleted.', workerRuntimeEnabled: false, executionEnabled: false };
  }
  return { jobId: record.job_id, state: 'PENDING_STAGED', reason: null, workerRuntimeEnabled: false, executionEnabled: false };
}

function hasDenseRecordEntries(records: unknown): records is StagedJobDiagnosticInput[] {
  if (!Array.isArray(records)) return false;
  for (let index = 0; index < records.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(records, index)) return false;
  }
  return true;
}

/** Applies an explicit bounded page and reports truncation only when extra records exist. */
export function pageStagedBotJobDiagnostics(
  records: StagedJobDiagnosticInput[],
  limit = 100
) {
  if (!hasDenseRecordEntries(records) || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error('A valid dense staged-job diagnostic page and limit are required.');
  }
  return {
    records: records.slice(0, limit),
    truncated: records.length > limit
  };
}

/** Produces aggregate diagnostics without silently skipping missing array entries. */
export function summarizeStagedBotJobs(records: StagedJobDiagnosticInput[], nowMs = Date.now()) {
  if (!hasDenseRecordEntries(records)) {
    throw new Error('A valid dense staged-job diagnostic list is required.');
  }
  const jobs = records.map(record => diagnoseStagedBotJob(record, nowMs));
  return {
    total: jobs.length,
    pendingStaged: jobs.filter(job => job.state === 'PENDING_STAGED').length,
    expiredStaged: jobs.filter(job => job.state === 'EXPIRED_STAGED').length,
    invalidRecords: jobs.filter(job => job.state === 'INVALID_RECORD').length,
    workerRuntimeEnabled: false as const,
    executionEnabled: false as const,
    jobs
  };
}
