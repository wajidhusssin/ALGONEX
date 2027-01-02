export const BOT_JOB_MAX_LEASE_GENERATION = 2_147_483_647;

export interface BotJobLeaseFenceInput {
  ownerId: unknown;
  strategyId: unknown;
  botId: unknown;
  jobId: unknown;
  expectedOwnerId: unknown;
  expectedStrategyId: unknown;
  expectedBotId: unknown;
  expectedJobId: unknown;
  recordState: unknown;
  workerRuntimeEnabled: unknown;
  executionEnabled: unknown;
  leaseOwnerId: unknown;
  workerId: unknown;
  leaseTokenHash: unknown;
  presentedTokenHash: unknown;
  leaseGeneration: unknown;
  expectedLeaseGeneration: unknown;
  leaseExpiresAt: unknown;
  nowMs: unknown;
}

/** Pure completion fence. A matching lease generation and token hash are both required. */
export function validateBotJobLeaseFence(input: BotJobLeaseFenceInput) {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') return { valid: false as const, accepted: false as const, errors: ['Fence input must be an object.'], stale: true as const };
  const id = /^[A-Za-z0-9_-]{1,128}$/;
  for (const [name, value] of [
    ['owner', input.ownerId], ['strategy', input.strategyId], ['bot', input.botId], ['job', input.jobId],
    ['expected owner', input.expectedOwnerId], ['expected strategy', input.expectedStrategyId],
    ['expected bot', input.expectedBotId], ['expected job', input.expectedJobId], ['lease owner', input.leaseOwnerId], ['worker', input.workerId]
  ] as const) {
    if (typeof value !== 'string' || !id.test(value)) errors.push(`Invalid ${name} identity.`);
  }
  if (input.ownerId !== input.expectedOwnerId || input.strategyId !== input.expectedStrategyId ||
      input.botId !== input.expectedBotId || input.jobId !== input.expectedJobId) errors.push('Job scope does not match the expected owner, strategy, bot and job.');
  if (input.recordState !== 'STAGED') errors.push('Only a staged job may accept a completion.');
  if (input.workerRuntimeEnabled !== false || input.executionEnabled !== false) errors.push('Worker runtime and broker execution must remain disabled.');
  if (typeof input.leaseTokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(input.leaseTokenHash) ||
      typeof input.presentedTokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(input.presentedTokenHash)) errors.push('Lease credentials must be SHA-256 hashes.');
  if (!Number.isSafeInteger(input.leaseGeneration) || (input.leaseGeneration as number) < 1 ||
      (input.leaseGeneration as number) > BOT_JOB_MAX_LEASE_GENERATION ||
      !Number.isSafeInteger(input.expectedLeaseGeneration) || (input.expectedLeaseGeneration as number) < 1 ||
      (input.expectedLeaseGeneration as number) > BOT_JOB_MAX_LEASE_GENERATION) errors.push('Lease generation is outside its supported range.');
  if (input.leaseGeneration !== input.expectedLeaseGeneration) errors.push('Stale worker fence: lease generation no longer matches.');
  if (input.leaseTokenHash !== input.presentedTokenHash) errors.push('Stale worker fence: lease token hash no longer matches.');
  if (input.leaseOwnerId !== input.workerId) errors.push('Stale worker fence: lease owner no longer matches the presenting worker.');
  const expiry = typeof input.leaseExpiresAt === 'string' ? Date.parse(input.leaseExpiresAt) : Number.NaN;
  if (typeof input.leaseExpiresAt !== 'string' || !Number.isFinite(expiry) ||
      new Date(expiry).toISOString() !== input.leaseExpiresAt ||
      !Number.isSafeInteger(input.nowMs) || (input.nowMs as number) <= 0 || expiry <= (input.nowMs as number)) {
    errors.push('Lease is expired or its timestamp/server clock is invalid.');
  }
  if (errors.length) return { valid: false as const, accepted: false as const, errors, stale: true as const };
  return {
    valid: true as const, accepted: true as const, errors: [],
    generation: input.leaseGeneration as number,
    ownerId: input.ownerId as string, strategyId: input.strategyId as string,
    botId: input.botId as string, jobId: input.jobId as string,
    storageMutationPerformed: false as const, completionApplied: false as const,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
}

/** Calculates the next monotonic fence value; overflow fails closed. */
export function nextBotJobLeaseGeneration(current: unknown) {
  if (!Number.isSafeInteger(current) || (current as number) < 0 ||
      (current as number) >= BOT_JOB_MAX_LEASE_GENERATION) {
    return { valid: false as const, generation: null, reason: 'Lease generation is invalid or exhausted; manual review is required.' };
  }
  return { valid: true as const, generation: (current as number) + 1, reason: null };
}
