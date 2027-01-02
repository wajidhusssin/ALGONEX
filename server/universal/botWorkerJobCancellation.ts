export interface BotJobCancellationInput {
  ownerId: unknown;
  strategyId: unknown;
  botId: unknown;
  jobId: unknown;
  recordState: unknown;
  createdAt?: unknown;
  cancelledAt?: unknown;
  workerRuntimeEnabled: unknown;
  executionEnabled: unknown;
  nowMs: unknown;
}

/** Validates cancellation of a staged record only; it never cancels broker orders. */
export function validateBotJobCancellation(input: BotJobCancellationInput) {
  const errors: string[] = [];
  const id = /^[A-Za-z0-9_-]{1,128}$/;
  if (!input || typeof input !== 'object') return { valid: false as const, errors: ['Cancellation request must be an object.'], cancellation: null };
  if (typeof input.ownerId !== 'string' || !id.test(input.ownerId)) errors.push('Invalid owner identity.');
  if (typeof input.strategyId !== 'string' || !id.test(input.strategyId)) errors.push('Invalid strategy identity.');
  if (typeof input.botId !== 'string' || !id.test(input.botId)) errors.push('Invalid bot identity.');
  if (typeof input.jobId !== 'string' || !id.test(input.jobId)) errors.push('Invalid job identity.');
  if (input.recordState !== 'STAGED' && input.recordState !== 'CANCELLED') errors.push('Only staged or already-cancelled job records can be changed.');
  if (input.workerRuntimeEnabled !== false || input.executionEnabled !== false) errors.push('Worker runtime and execution must remain explicitly disabled.');
  if (!Number.isSafeInteger(input.nowMs) || (input.nowMs as number) <= 0) errors.push('A valid server timestamp is required.');
  const unchanged = input.recordState === 'CANCELLED';
  let existingCancelledAtMs = Number.NaN;
  if (unchanged) {
    let createdAtMs = Number.NaN;
    if (input.createdAt instanceof Date) createdAtMs = input.createdAt.getTime();
    else if (typeof input.createdAt === 'string') {
      const created = Date.parse(input.createdAt);
      if (Number.isFinite(created) && new Date(created).toISOString() === input.createdAt) createdAtMs = created;
    }
    if (input.cancelledAt instanceof Date) existingCancelledAtMs = input.cancelledAt.getTime();
    else if (typeof input.cancelledAt === 'string') {
      const parsed = Date.parse(input.cancelledAt);
      if (Number.isFinite(parsed) && new Date(parsed).toISOString() === input.cancelledAt) existingCancelledAtMs = parsed;
    }
    if (!Number.isFinite(createdAtMs) || createdAtMs <= 0 || !Number.isFinite(existingCancelledAtMs) || existingCancelledAtMs < createdAtMs || existingCancelledAtMs > (input.nowMs as number)) {
      errors.push('Existing cancellation timestamp is missing, malformed or future-dated.');
    }
  } else if (input.cancelledAt !== undefined && input.cancelledAt !== null) {
    errors.push('A staged job cannot already have a cancellation timestamp.');
  }
  if (errors.length) return { valid: false as const, errors, cancellation: null };
  return {
    valid: true as const,
    errors: [],
    cancellation: {
      ownerId: input.ownerId as string,
      strategyId: input.strategyId as string,
      botId: input.botId as string,
      jobId: input.jobId as string,
      previousState: input.recordState as 'STAGED' | 'CANCELLED',
      recordState: 'CANCELLED' as const,
      cancelledAtUtc: unchanged ? new Date(existingCancelledAtMs).toISOString() : new Date(input.nowMs as number).toISOString(),
      unchanged,
      workerRuntimeEnabled: false as const,
      schedulerEnabled: false as const,
      backtestingEnabled: false as const,
      executionEnabled: false as const,
      dispatchEnabled: false as const,
      jobsClaimed: false as const,
      brokerCommandsSent: false as const
    }
  };
}
