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
export function assessBotSchedulerReadiness(input: BotSchedulerReadinessInput): BotSchedulerReadiness {
  const health = assessBotWorkerHealth({
    workerEnabled: input.workerEnabled,
    pauseRequested: input.pauseRequested,
    heartbeatAt: input.heartbeatAt,
    nowMs: input.nowMs
  });
  const pendingCountValid = Number.isSafeInteger(input.pendingStagedJobs) && input.pendingStagedJobs >= 0;
  const expiredCountValid = Number.isSafeInteger(input.expiredStagedJobs) && input.expiredStagedJobs >= 0;
  const pending = pendingCountValid ? input.pendingStagedJobs : 0;
  const expired = expiredCountValid ? input.expiredStagedJobs : 0;
  const blockers: string[] = [];
  if (!pendingCountValid || !expiredCountValid) {
    blockers.push('Staged job diagnostic counts are invalid and cannot be trusted.');
  }

  if (input.lifecycleState !== 'APPROVED') blockers.push('Strategy has no approved execution snapshot.');
  if (health.state === 'PAUSED') blockers.push('Worker is paused.');
  else if (health.state === 'DORMANT') blockers.push('Worker runtime is disabled.');
  else if (health.state === 'STALE') blockers.push('Worker heartbeat is missing, future-dated, or stale.');
  if (input.executionEnabled !== false) blockers.push('Execution safety flag is not explicitly false.');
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
