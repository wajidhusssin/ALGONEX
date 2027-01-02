import { assessBotWorkerHealth } from './botWorkerHealth.ts';
import { diagnoseStagedBotJob } from './botWorkerJobDiagnostics.ts';

export interface BotWorkerFleetRecord {
  owner_id?: unknown;
  strategy_id?: unknown;
  bot_id?: unknown;
  worker_enabled?: unknown;
  pause_requested?: unknown;
  heartbeat_at?: unknown;
  jobs?: unknown;
}

export interface BotWorkerFleetOptions {
  ownerId: string;
  records: unknown;
  nowMs?: number;
  maxBots?: number;
  maxJobsPerBot?: number;
}

/**
 * Read-only fleet diagnostics for owner-scoped bot records.
 * It never claims, dispatches, retries, mutates or deletes staged jobs.
 */
export function diagnoseBotWorkerFleet(input: BotWorkerFleetOptions) {
  const nowMs = input.nowMs ?? Date.now();
  const maxBots = input.maxBots ?? 250;
  const maxJobsPerBot = input.maxJobsPerBot ?? 1000;
  const blockers: string[] = [];
  const validClock = Number.isSafeInteger(nowMs) && nowMs > 0;
  const validLimits = Number.isSafeInteger(maxBots) && maxBots > 0 && maxBots <= 1000 &&
    Number.isSafeInteger(maxJobsPerBot) && maxJobsPerBot > 0 && maxJobsPerBot <= 5000;
  const validOwner = typeof input.ownerId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(input.ownerId);
  const recordsValid = Array.isArray(input.records) && input.records.length <= maxBots &&
    Array.from({ length: input.records.length }, (_, index) => index).every((index) =>
      Object.prototype.hasOwnProperty.call(input.records, index) &&
      Boolean(input.records[index]) && typeof input.records[index] === 'object' && !Array.isArray(input.records[index])
    );
  if (!validClock) blockers.push('Fleet diagnostic clock is invalid.');
  if (!validLimits) blockers.push('Fleet diagnostic page limits are invalid.');
  if (!validOwner) blockers.push('A valid owner scope is required.');
  if (!recordsValid) blockers.push('Bot fleet records must be a bounded array of objects.');
  if (!validClock || !validLimits || !validOwner || !recordsValid) {
    return {
      status: 'BLOCKED' as const, ownerId: validOwner ? input.ownerId : null,
      totalBots: 0, healthyWorkers: 0, dormantWorkers: 0, pausedWorkers: 0, staleWorkers: 0,
      pendingStagedJobs: 0, expiredStagedJobs: 0, cancelledStagedJobs: 0, activeLeases: 0, expiredLeases: 0, recoverableLeases: 0, invalidJobs: 0,
      bots: [], blockers, schedulerEnabled: false as const,
      workerRuntimeEnabled: false as const, executionEnabled: false as const
    };
  }

  const seenBotIds = new Set<string>();
  const bots = (input.records as BotWorkerFleetRecord[]).map((record) => {
    const strategyId = typeof record.strategy_id === 'string' ? record.strategy_id : '';
    const botId = typeof record.bot_id === 'string' ? record.bot_id : '';
    const identityValid = record.owner_id === input.ownerId &&
      /^[A-Za-z0-9_-]{1,128}$/.test(strategyId) &&
      botId === 'ALG-BOT-' + strategyId;
    const duplicate = Boolean(botId && seenBotIds.has(botId));
    if (botId) seenBotIds.add(botId);
    const jobsValid = Array.isArray(record.jobs) && record.jobs.length <= maxJobsPerBot &&
      Array.from({ length: record.jobs.length }, (_, index) => index).every((index) =>
        Object.prototype.hasOwnProperty.call(record.jobs, index)
      );
    const worker = assessBotWorkerHealth({
      workerEnabled: record.worker_enabled,
      pauseRequested: record.pause_requested,
      heartbeatAt: record.heartbeat_at,
      nowMs
    });
    const jobs = jobsValid ? record.jobs as Record<string, unknown>[] : [];
    const jobResults = jobs.map((job) => {
      const scopeValid = job && typeof job === 'object' && !Array.isArray(job) &&
        job.user_id === input.ownerId && job.strategy_id === strategyId && job.bot_id === botId;
      if (!scopeValid) return { jobId: typeof job?.job_id === 'string' ? job.job_id : null, state: 'INVALID_RECORD' as const, reason: 'Staged job owner, strategy or bot scope does not match its parent bot.', leaseState: 'INVALID' as const, leaseRecoverable: false, attemptCount: 0, leaseGeneration: 0, workerRuntimeEnabled: false as const, executionEnabled: false as const };
      return diagnoseStagedBotJob(job, nowMs);
    });
    const pendingStagedJobs = jobResults.filter((job) => job.state === 'PENDING_STAGED').length;
    const expiredStagedJobs = jobResults.filter((job) => job.state === 'EXPIRED_STAGED').length;
    const cancelledStagedJobs = jobResults.filter((job) => job.state === 'CANCELLED_STAGED').length;
    const activeLeases = jobResults.filter((job) => job.leaseState === 'ACTIVE').length;
    const expiredLeases = jobResults.filter((job) => job.leaseState === 'EXPIRED').length;
    const recoverableLeases = jobResults.filter((job) => job.leaseRecoverable === true).length;
    const invalidJobs = jobResults.length - pendingStagedJobs - expiredStagedJobs - cancelledStagedJobs;
    const botBlockers: string[] = [];
    if (!identityValid) botBlockers.push('Bot owner or strategy identity is invalid.');
    if (duplicate) botBlockers.push('Duplicate bot identity exists in the owner fleet.');
    if (!jobsValid) botBlockers.push('Staged job diagnostics exceed the configured page bound.');
    if (worker.state === 'DORMANT') botBlockers.push('Worker runtime is disabled.');
    if (worker.state === 'PAUSED') botBlockers.push('Worker is paused.');
    if (worker.state === 'STALE') botBlockers.push('Worker heartbeat is missing, future-dated or stale.');
    if (invalidJobs > 0) botBlockers.push('One or more staged job records are invalid or outside this bot scope.');
    return {
      botId: identityValid ? botId : null, strategyId: identityValid ? strategyId : null,
      workerHealth: worker.state, heartbeatAgeMs: worker.heartbeatAgeMs,
      pendingStagedJobs, expiredStagedJobs, cancelledStagedJobs, activeLeases, expiredLeases, recoverableLeases, invalidJobs, jobs: jobResults,
      blockers: botBlockers, schedulerEnabled: false as const,
      workerRuntimeEnabled: false as const, executionEnabled: false as const
    };
  });

  const totals = {
    totalBots: bots.length,
    healthyWorkers: bots.filter((bot) => bot.workerHealth === 'HEALTHY').length,
    dormantWorkers: bots.filter((bot) => bot.workerHealth === 'DORMANT').length,
    pausedWorkers: bots.filter((bot) => bot.workerHealth === 'PAUSED').length,
    staleWorkers: bots.filter((bot) => bot.workerHealth === 'STALE').length,
    pendingStagedJobs: bots.reduce((sum, bot) => sum + bot.pendingStagedJobs, 0),
    expiredStagedJobs: bots.reduce((sum, bot) => sum + bot.expiredStagedJobs, 0),
    cancelledStagedJobs: bots.reduce((sum, bot) => sum + bot.cancelledStagedJobs, 0),
    activeLeases: bots.reduce((sum, bot) => sum + bot.activeLeases, 0),
    expiredLeases: bots.reduce((sum, bot) => sum + bot.expiredLeases, 0),
    recoverableLeases: bots.reduce((sum, bot) => sum + bot.recoverableLeases, 0),
    invalidJobs: bots.reduce((sum, bot) => sum + bot.invalidJobs, 0)
  };
  for (const bot of bots) {
    for (const blocker of bot.blockers) blockers.push((bot.botId || 'Unknown bot') + ': ' + blocker);
  }
  return {
    status: blockers.length === 0 ? 'OBSERVABLE' as const : 'BLOCKED' as const,
    ownerId: input.ownerId, ...totals, bots, blockers,
    schedulerEnabled: false as const, workerRuntimeEnabled: false as const,
    executionEnabled: false as const
  };
}
