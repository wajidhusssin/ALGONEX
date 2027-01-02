import { nextBotJobLeaseGeneration } from './botWorkerJobLeaseFencing.ts';

export const BOT_JOB_LEASE_MAX_MS = 5 * 60_000;
export const BOT_JOB_MAX_ATTEMPTS = 3;

export interface BotJobLeaseInput {
  jobId: unknown;
  recordState: unknown;
  workerRuntimeEnabled: unknown;
  executionEnabled: unknown;
  leaseOwnerId?: unknown;
  leaseTokenHash?: unknown;
  leaseStartedAt?: unknown;
  leaseExpiresAt?: unknown;
  attemptCount?: unknown;
  maxAttempts?: unknown;
  leaseGeneration?: unknown;
  createdAt: unknown;
  jobExpiresAt: unknown;
  nowMs: unknown;
}

const parseUtc = (value: unknown): number => {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string') return Number.NaN;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : Number.NaN;
};

export function assessBotJobLease(input: BotJobLeaseInput) {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') return { valid: false as const, errors: ['Lease input must be an object.'], state: 'INVALID' as const, recoverable: false as const };
  if (typeof input.jobId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.jobId)) errors.push('Invalid job identity.');
  if (input.recordState !== 'STAGED') errors.push('Only staged job records can have a worker lease.');
  if (input.workerRuntimeEnabled !== false || input.executionEnabled !== false) errors.push('Worker runtime and broker execution must remain explicitly disabled.');
  if (!Number.isSafeInteger(input.nowMs) || (input.nowMs as number) <= 0) errors.push('Invalid server clock.');
  const createdAt = parseUtc(input.createdAt);
  const jobExpiresAt = parseUtc(input.jobExpiresAt);
  if (!Number.isFinite(createdAt) || createdAt <= 0 || createdAt > (input.nowMs as number) ||
      !Number.isFinite(jobExpiresAt) || jobExpiresAt <= createdAt || jobExpiresAt - createdAt > 15 * 60_000) {
    errors.push('Invalid job creation or expiry timestamp.');
  }
  const attempts = input.attemptCount ?? 0;
  const maxAttempts = input.maxAttempts ?? BOT_JOB_MAX_ATTEMPTS;
  if (!Number.isSafeInteger(attempts) || (attempts as number) < 0 || (attempts as number) > BOT_JOB_MAX_ATTEMPTS) errors.push('Attempt count is outside the bounded retry limit.');
  if (maxAttempts !== BOT_JOB_MAX_ATTEMPTS) errors.push('Maximum attempts must remain fixed at the safe default.');
  const fields = [input.leaseOwnerId, input.leaseTokenHash, input.leaseStartedAt, input.leaseExpiresAt];
  const present = fields.filter(value => value !== undefined && value !== null).length;
  if (present !== 0 && present !== 3) errors.push('Lease metadata must be entirely present or entirely absent.');
  if (errors.length) return { valid: false as const, errors, state: 'INVALID' as const, recoverable: false as const };
  if (present === 0) return {
    valid: true as const, errors: [], state: 'UNLEASED' as const, recoverable: false as const,
    attemptCount: attempts as number, maxAttempts: BOT_JOB_MAX_ATTEMPTS,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
  if (typeof input.leaseOwnerId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.leaseOwnerId)) errors.push('Invalid lease owner identity.');
  if (typeof input.leaseTokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(input.leaseTokenHash)) errors.push('Lease token must be stored only as a SHA-256 hash.');
  const leaseStartedAt = parseUtc(input.leaseStartedAt);
  const leaseExpiresAt = parseUtc(input.leaseExpiresAt);
  if (!Number.isFinite(leaseStartedAt) || leaseStartedAt < createdAt || leaseStartedAt > (input.nowMs as number) ||
      !Number.isFinite(leaseExpiresAt) || leaseExpiresAt <= leaseStartedAt || leaseExpiresAt - leaseStartedAt > BOT_JOB_LEASE_MAX_MS) {
    errors.push('Lease timestamps are malformed or exceed the five-minute bound.');
  }
  if (errors.length) return { valid: false as const, errors, state: 'INVALID' as const, recoverable: false as const };
  const expired = leaseExpiresAt <= (input.nowMs as number);
  return {
    valid: true as const, errors: [], state: expired ? 'EXPIRED' as const : 'ACTIVE' as const,
    recoverable: expired && jobExpiresAt > (input.nowMs as number) && (attempts as number) < BOT_JOB_MAX_ATTEMPTS,
    leaseOwnerId: input.leaseOwnerId as string, leaseStartedAtUtc: new Date(leaseStartedAt).toISOString(), leaseExpiresAtUtc: new Date(leaseExpiresAt).toISOString(),
    attemptCount: attempts as number, maxAttempts: BOT_JOB_MAX_ATTEMPTS,
    workerRuntimeEnabled: false as const, executionEnabled: false as const
  };
}

/** Describes an explicit recovery decision; it does not mutate storage or enqueue work. */
export function planExpiredBotJobLeaseRecovery(input: BotJobLeaseInput) {
  const lease = assessBotJobLease(input);
  if (!lease.valid) return { valid: false as const, reason: lease.errors.join(' '), recovery: null };
  if (lease.state !== 'EXPIRED') return { valid: false as const, reason: 'Only an expired lease can be considered for recovery.', recovery: null };
  if (!lease.recoverable) return { valid: false as const, reason: 'The bounded attempt limit has been reached; manual review is required.', recovery: null };
  const generation = nextBotJobLeaseGeneration(input.leaseGeneration);
  if (!generation.valid) return { valid: false as const, reason: generation.reason, recovery: null };
  return {
    valid: true as const, reason: null,
    recovery: {
      jobId: input.jobId as string,
      previousAttemptCount: lease.attemptCount,
      nextAttemptCount: lease.attemptCount + 1,
      previousLeaseGeneration: input.leaseGeneration as number,
      nextLeaseGeneration: generation.generation,
      clearedLeaseOwnerId: true as const,
      clearedLeaseTokenHash: true as const,
      clearedLeaseStartedAt: true as const,
      clearedLeaseExpiry: true as const,
      recordState: 'STAGED' as const,
      automaticRetry: false as const,
      dispatchEnabled: false as const,
      workerRuntimeEnabled: false as const,
      executionEnabled: false as const,
      brokerCommandsSent: false as const
    }
  };
}
