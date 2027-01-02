import type { StagedJobDiagnostic } from './botWorkerJobDiagnostics.ts';
import type { BotJobOutcomeDiagnostic } from './botWorkerJobOutcomeDiagnostics.ts';

export type BotJobOutcomeReconciliationState =
  | 'CONSISTENT_HISTORICAL'
  | 'PENDING_REVIEW'
  | 'INCONSISTENT'
  | 'UNVERIFIED_JOB_NOT_IN_PAGE';

export interface BotJobOutcomeReconciliationRecord {
  jobId: string | null;
  leaseGeneration: number | null;
  state: BotJobOutcomeReconciliationState;
  reason: string | null;
}

/**
 * Compares bounded, already owner-scoped diagnostic pages. This is a read-only
 * sampled reconciliation, not a complete ledger proof or state transition.
 */
export function reconcileBotJobOutcomeDiagnostics(
  outcomes: unknown,
  jobs: unknown
) {
  const empty = {
    total: 0, consistentHistorical: 0, pendingReview: 0, inconsistent: 0,
    unverified: 0, records: [] as BotJobOutcomeReconciliationRecord[],
    readOnly: true as const, completeLedgerVerified: false as const,
    persistenceEnabled: false as const, completionApplied: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
  if (!Array.isArray(outcomes) || outcomes.length > 100 ||
      !Array.isArray(jobs) || jobs.length > 200) {
    return { ...empty, inconsistent: 1, records: [{
      jobId: null, leaseGeneration: null, state: 'INCONSISTENT' as const,
      reason: 'Reconciliation requires bounded diagnostic arrays.'
    }] };
  }
  const jobMap = new Map<string, StagedJobDiagnostic>();
  for (const job of jobs as StagedJobDiagnostic[]) {
    if (job && typeof job.jobId === 'string' && !jobMap.has(job.jobId)) jobMap.set(job.jobId, job);
  }
  const records: BotJobOutcomeReconciliationRecord[] = (outcomes as BotJobOutcomeDiagnostic[]).map((outcome) => {
    const invalid = (state: BotJobOutcomeReconciliationState, reason: string): BotJobOutcomeReconciliationRecord => ({
      jobId: outcome?.jobId ?? null, leaseGeneration: outcome?.leaseGeneration ?? null, state, reason
    });
    if (!outcome || outcome.state !== 'VALID' || !outcome.jobId ||
        !Number.isSafeInteger(outcome.leaseGeneration) || (outcome.leaseGeneration as number) < 1) {
      return invalid('INCONSISTENT', 'Outcome diagnostic is invalid and cannot be reconciled.');
    }
    const job = jobMap.get(outcome.jobId);
    if (!job) return invalid('UNVERIFIED_JOB_NOT_IN_PAGE', 'Parent job is not present in the bounded job diagnostic page; no orphan conclusion is made.');
    if (job.state === 'INVALID_RECORD' || job.strategyId !== outcome.strategyId || job.botId !== outcome.botId) {
      return invalid('INCONSISTENT', 'Outcome owner-scoped job identity does not match the parent job diagnostic.');
    }
    if (outcome.leaseGeneration! > job.leaseGeneration) {
      return invalid('INCONSISTENT', 'Outcome lease generation is ahead of the parent job generation.');
    }
    if (!Number.isSafeInteger(outcome.attemptCount) || (outcome.attemptCount as number) < 1 ||
        (outcome.attemptCount as number) > job.attemptCount) {
      return invalid('INCONSISTENT', 'Outcome attempt count is ahead of or inconsistent with the parent job attempt history.');
    }
    if (outcome.leaseGeneration === job.leaseGeneration && outcome.attemptCount !== job.attemptCount) {
      return invalid('INCONSISTENT', 'Current-generation outcome attempt does not match the current parent job attempt.');
    }
    if (job.state === 'CANCELLED_STAGED') {
      return invalid('INCONSISTENT', 'A terminal outcome is associated with a cancelled staged job.');
    }
    if (outcome.leaseGeneration === job.leaseGeneration) {
      return invalid('PENDING_REVIEW', 'Outcome generation matches a job that remains staged; terminal state has not been applied.');
    }
    return invalid('CONSISTENT_HISTORICAL', 'Outcome belongs to an older lease generation; a newer generation superseded it.');
  });
  const consistentHistorical = records.filter((r) => r.state === 'CONSISTENT_HISTORICAL').length;
  const pendingReview = records.filter((r) => r.state === 'PENDING_REVIEW').length;
  const inconsistent = records.filter((r) => r.state === 'INCONSISTENT').length;
  const unverified = records.filter((r) => r.state === 'UNVERIFIED_JOB_NOT_IN_PAGE').length;
  return {
    total: records.length, consistentHistorical, pendingReview, inconsistent, unverified, records,
    readOnly: true as const, completeLedgerVerified: false as const,
    persistenceEnabled: false as const, completionApplied: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
}
