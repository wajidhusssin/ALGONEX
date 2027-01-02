import { assessBotWorkerHealth } from './botWorkerHealth.ts';

export interface BotSchedulerReadinessInput {
  lifecycleState: unknown;
  workerEnabled: unknown;
  pauseRequested: unknown;
  heartbeatAt?: unknown;
  pendingStagedJobs: number;
  expiredStagedJobs: number;
  executionEnabled: unknown;
  nowMs?: number;
}

export interface BotSchedulerReadiness {
  status: 'BLOCKED' | 'PAUSED' | 'DORMANT' | 'STALE';
  eligible: false;
  blockers: string[];
  workerHealth: 'DORMANT' | 'HEALTHY' | 'STALE' | 'PAUSED';
  pendingStagedJobs: number;
  expiredStagedJobs: number;
  schedulerEnabled: false;
  workerRuntimeEnabled: false;
  executionEnabled: false;
}

/**
 * Read-only gate assessment for a future scheduler.
 * It never schedules, claims, dispatches, retries, mutates, or executes work.
 * Runtime and execution are hard-disabled until a separate explicit approval.
 */
export function assessBotSchedulerReadiness(input: unknown): BotSchedulerReadiness {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      status: 'BLOCKED',
      eligible: false,
      blockers: ['Malformed scheduler readiness input; diagnostic state cannot be trusted.'],
      workerHealth: 'DORMANT',
      pendingStagedJobs: 0,
      expiredStagedJobs: 0,
      schedulerEnabled: false,
      workerRuntimeEnabled: false,
      executionEnabled: false
    };
  }
  const data = input as BotSchedulerReadinessInput;
  const health = assessBotWorkerHealth({
    workerEnabled: data.workerEnabled,
    pauseRequested: data.pauseRequested,
    heartbeatAt: data.heartbeatAt,
    nowMs: data.nowMs
  });
  const pendingCountValid = Number.isSafeInteger(data.pendingStagedJobs) && data.pendingStagedJobs >= 0;
  const expiredCountValid = Number.isSafeInteger(data.expiredStagedJobs) && data.expiredStagedJobs >= 0;
  const pending = pendingCountValid ? data.pendingStagedJobs : 0;
  const expired = expiredCountValid ? data.expiredStagedJobs : 0;
  const blockers: string[] = [];
  if (!pendingCountValid || !expiredCountValid) {
    blockers.push('Staged job diagnostic counts are invalid and cannot be trusted.');
  }

  if (data.lifecycleState !== 'APPROVED') blockers.push('Strategy has no approved execution snapshot.');
  if (health.state === 'PAUSED') blockers.push('Worker is paused.');
  else if (health.state === 'DORMANT') blockers.push('Worker runtime is disabled.');
  else if (health.state === 'STALE') blockers.push('Worker heartbeat is missing, future-dated, or stale.');
  if (data.executionEnabled !== false) blockers.push('Execution safety flag is not explicitly false.');
  if (pending === 0) blockers.push(expired > 0 ? 'Only expired staged jobs exist.' : 'No pending staged jobs exist.');
  else blockers.push('Staged jobs are diagnostic records only and cannot be dispatched.');

  // The current database lifecycle enum has no APPROVED state, and runtime is
  // intentionally hard-disabled. Therefore this assessment can never green-light scheduling.
  const status = health.state === 'PAUSED' ? 'PAUSED'
    : health.state === 'DORMANT' ? 'DORMANT'
    : health.state === 'STALE' ? 'STALE'
    : 'BLOCKED';

  return {
    status,
    eligible: false,
    blockers,
    workerHealth: health.state,
    pendingStagedJobs: pending,
    expiredStagedJobs: expired,
    schedulerEnabled: false,
    workerRuntimeEnabled: false,
    executionEnabled: false
  };
}
