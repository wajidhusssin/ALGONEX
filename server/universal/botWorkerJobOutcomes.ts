import { validateBotJobLeaseFence, type BotJobLeaseFenceInput } from './botWorkerJobLeaseFencing.ts';

export const BOT_JOB_OUTCOME_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS algonex_bot_job_outcomes (
  user_id TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  lease_generation INTEGER NOT NULL CHECK (lease_generation BETWEEN 1 AND 2147483647),
  attempt_count INTEGER NOT NULL CHECK (attempt_count BETWEEN 1 AND 3),
  outcome_idempotency_key TEXT NOT NULL,
  outcome_status TEXT NOT NULL CHECK (outcome_status IN ('SUCCEEDED','FAILED')),
  result_code TEXT NOT NULL CHECK (result_code IN ('COMPLETED','SOURCE_UNAVAILABLE','VALIDATION_FAILED','INTERNAL_ERROR','TIMEOUT')),
  result_digest TEXT NOT NULL CHECK (result_digest ~ '^[a-f0-9]{64}$'),
  completed_at TIMESTAMPTZ NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, job_id, lease_generation),
  UNIQUE (user_id, outcome_idempotency_key),
  FOREIGN KEY (user_id, job_id) REFERENCES algonex_bot_job_records(user_id, job_id) ON DELETE RESTRICT,
  CHECK (outcome_idempotency_key ~ '^[A-Za-z0-9_-]{1,128}$'),
  CHECK ((outcome_status = 'SUCCEEDED' AND result_code = 'COMPLETED') OR
         (outcome_status = 'FAILED' AND result_code <> 'COMPLETED'))
)`;
export const BOT_JOB_OUTCOME_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_bot_job_outcomes_owner_completed_idx
ON algonex_bot_job_outcomes (user_id, completed_at DESC)
`;
export const BOT_JOB_OUTCOME_IMMUTABILITY_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION algonex_reject_bot_job_outcome_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bot job outcomes are append-only';
END;
$$ LANGUAGE plpgsql
`;
export const BOT_JOB_OUTCOME_IMMUTABILITY_TRIGGER_SQL = `
DROP TRIGGER IF EXISTS algonex_bot_job_outcomes_immutable ON algonex_bot_job_outcomes;
CREATE TRIGGER algonex_bot_job_outcomes_immutable
BEFORE UPDATE OR DELETE ON algonex_bot_job_outcomes
FOR EACH ROW EXECUTE FUNCTION algonex_reject_bot_job_outcome_mutation()
`;

export interface BotJobOutcomeProposalInput {
  fence: BotJobLeaseFenceInput;
  attemptCount: unknown;
  currentAttemptCount: unknown;
  leaseStartedAt: unknown;
  completedAt: unknown;
  idempotencyKey: unknown;
  outcomeStatus: unknown;
  resultCode: unknown;
  resultDigest: unknown;
}

export interface BotJobOutcomeIdentity {
  ownerId: string;
  strategyId: string;
  botId: string;
  jobId: string;
  leaseGeneration: number;
  attemptCount: number;
  idempotencyKey: string;
  outcomeStatus: 'SUCCEEDED' | 'FAILED';
  resultCode: 'COMPLETED' | 'SOURCE_UNAVAILABLE' | 'VALIDATION_FAILED' | 'INTERNAL_ERROR' | 'TIMEOUT';
  resultDigest: string;
  completedAtUtc: string;
}

const parseCanonicalUtc = (value: unknown): number => {
  if (typeof value !== 'string') return Number.NaN;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : Number.NaN;
};

/** Validates a prospective outcome only; it never persists or applies completion. */
export function validateBotJobOutcomeProposal(input: BotJobOutcomeProposalInput) {
  const errors: string[] = [];
  if (!input || typeof input !== 'object' || !input.fence || typeof input.fence !== 'object') {
    return { valid: false as const, errors: ['A valid current lease fence is required.'], proposal: null };
  }
  const fence = validateBotJobLeaseFence(input.fence);
  if (!fence.valid) errors.push(...fence.errors);
  if (!Number.isSafeInteger(input.attemptCount) || (input.attemptCount as number) < 1 || (input.attemptCount as number) > 3 ||
      !Number.isSafeInteger(input.currentAttemptCount) || input.attemptCount !== input.currentAttemptCount) {
    errors.push('Outcome attempt count must match the current job attempt and remain between one and three.');
  }
  const started = parseCanonicalUtc(input.leaseStartedAt);
  const completed = parseCanonicalUtc(input.completedAt);
  if (!Number.isFinite(started) || !Number.isFinite(completed) || completed < started ||
      (fence.valid && (started > (input.fence.nowMs as number) || completed > (input.fence.nowMs as number) || completed > parseCanonicalUtc(input.fence.leaseExpiresAt)))) {
    errors.push('Completion timestamp must be canonical UTC and fall within the current lease.');
  }
  if (typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.idempotencyKey)) {
    errors.push('Outcome idempotency key is invalid.');
  }
  const statusValid = input.outcomeStatus === 'SUCCEEDED' || input.outcomeStatus === 'FAILED';
  const codes = ['COMPLETED', 'SOURCE_UNAVAILABLE', 'VALIDATION_FAILED', 'INTERNAL_ERROR', 'TIMEOUT'];
  if (!statusValid || !codes.includes(String(input.resultCode)) ||
      (input.outcomeStatus === 'SUCCEEDED' && input.resultCode !== 'COMPLETED') ||
      (input.outcomeStatus === 'FAILED' && input.resultCode === 'COMPLETED')) {
    errors.push('Outcome status and result code are inconsistent or unsupported.');
  }
  if (typeof input.resultDigest !== 'string' || !/^[a-f0-9]{64}$/.test(input.resultDigest)) {
    errors.push('Outcome result must be represented by a SHA-256 digest.');
  }
  if (errors.length || !fence.valid) return { valid: false as const, errors, proposal: null };
  return {
    valid: true as const, errors: [],
    proposal: {
      ownerId: fence.ownerId, strategyId: fence.strategyId, botId: fence.botId, jobId: fence.jobId,
      leaseGeneration: fence.generation, attemptCount: input.attemptCount as number,
      idempotencyKey: input.idempotencyKey as string,
      outcomeStatus: input.outcomeStatus as BotJobOutcomeIdentity['outcomeStatus'],
      resultCode: input.resultCode as BotJobOutcomeIdentity['resultCode'],
      resultDigest: input.resultDigest as string,
      completedAtUtc: new Date(completed).toISOString(),
      persistenceEnabled: false as const, completionApplied: false as const,
      workerRuntimeEnabled: false as const, executionEnabled: false as const
    }
  };
}

/** Classifies retries of an outcome request without writing or changing any record. */
export function assessBotJobOutcomeIdempotency(
  existing: BotJobOutcomeIdentity | null | undefined,
  proposed: BotJobOutcomeIdentity
) {
  if (!existing) return { state: 'NEW' as const, idempotentReplay: false, conflict: false, writePerformed: false };
  const same = existing.ownerId === proposed.ownerId &&
    existing.strategyId === proposed.strategyId && existing.botId === proposed.botId &&
    existing.jobId === proposed.jobId && existing.leaseGeneration === proposed.leaseGeneration &&
    existing.attemptCount === proposed.attemptCount && existing.idempotencyKey === proposed.idempotencyKey &&
    existing.outcomeStatus === proposed.outcomeStatus && existing.resultCode === proposed.resultCode &&
    existing.resultDigest === proposed.resultDigest && existing.completedAtUtc === proposed.completedAtUtc;
  return same
    ? { state: 'REPLAY' as const, idempotentReplay: true, conflict: false, writePerformed: false }
    : { state: 'CONFLICT' as const, idempotentReplay: false, conflict: true, writePerformed: false };
}
),
  CHECK (completed_at <= recorded_at),
  CHECK ((outcome_status = 'SUCCEEDED' AND result_code = 'COMPLETED') OR
         (outcome_status = 'FAILED' AND result_code <> 'COMPLETED'))
)`;
export const BOT_JOB_OUTCOME_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_bot_job_outcomes_owner_completed_idx
ON algonex_bot_job_outcomes (user_id, completed_at DESC)
`;
export const BOT_JOB_OUTCOME_IMMUTABILITY_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION algonex_reject_bot_job_outcome_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bot job outcomes are append-only';
END;
$$ LANGUAGE plpgsql
`;
export const BOT_JOB_OUTCOME_IMMUTABILITY_TRIGGER_SQL = `
DROP TRIGGER IF EXISTS algonex_bot_job_outcomes_immutable ON algonex_bot_job_outcomes;
CREATE TRIGGER algonex_bot_job_outcomes_immutable
BEFORE UPDATE OR DELETE ON algonex_bot_job_outcomes
FOR EACH ROW EXECUTE FUNCTION algonex_reject_bot_job_outcome_mutation()
`;

export interface BotJobOutcomeProposalInput {
  fence: BotJobLeaseFenceInput;
  attemptCount: unknown;
  currentAttemptCount: unknown;
  leaseStartedAt: unknown;
  completedAt: unknown;
  idempotencyKey: unknown;
  outcomeStatus: unknown;
  resultCode: unknown;
  resultDigest: unknown;
}

export interface BotJobOutcomeIdentity {
  ownerId: string;
  strategyId: string;
  botId: string;
  jobId: string;
  leaseGeneration: number;
  attemptCount: number;
  idempotencyKey: string;
  outcomeStatus: 'SUCCEEDED' | 'FAILED';
  resultCode: 'COMPLETED' | 'SOURCE_UNAVAILABLE' | 'VALIDATION_FAILED' | 'INTERNAL_ERROR' | 'TIMEOUT';
  resultDigest: string;
  completedAtUtc: string;
}

const parseCanonicalUtc = (value: unknown): number => {
  if (typeof value !== 'string') return Number.NaN;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : Number.NaN;
};

/** Validates a prospective outcome only; it never persists or applies completion. */
export function validateBotJobOutcomeProposal(input: BotJobOutcomeProposalInput) {
  const errors: string[] = [];
  if (!input || typeof input !== 'object' || !input.fence || typeof input.fence !== 'object') {
    return { valid: false as const, errors: ['A valid current lease fence is required.'], proposal: null };
  }
  const fence = validateBotJobLeaseFence(input.fence);
  if (!fence.valid) errors.push(...fence.errors);
  if (!Number.isSafeInteger(input.attemptCount) || (input.attemptCount as number) < 1 || (input.attemptCount as number) > 3 ||
      !Number.isSafeInteger(input.currentAttemptCount) || input.attemptCount !== input.currentAttemptCount) {
    errors.push('Outcome attempt count must match the current job attempt and remain between one and three.');
  }
  const started = parseCanonicalUtc(input.leaseStartedAt);
  const completed = parseCanonicalUtc(input.completedAt);
  if (!Number.isFinite(started) || !Number.isFinite(completed) || completed < started ||
      (fence.valid && (started > (input.fence.nowMs as number) || completed > (input.fence.nowMs as number) || completed > parseCanonicalUtc(input.fence.leaseExpiresAt)))) {
    errors.push('Completion timestamp must be canonical UTC and fall within the current lease.');
  }
  if (typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.idempotencyKey)) {
    errors.push('Outcome idempotency key is invalid.');
  }
  const statusValid = input.outcomeStatus === 'SUCCEEDED' || input.outcomeStatus === 'FAILED';
  const codes = ['COMPLETED', 'SOURCE_UNAVAILABLE', 'VALIDATION_FAILED', 'INTERNAL_ERROR', 'TIMEOUT'];
  if (!statusValid || !codes.includes(String(input.resultCode)) ||
      (input.outcomeStatus === 'SUCCEEDED' && input.resultCode !== 'COMPLETED') ||
      (input.outcomeStatus === 'FAILED' && input.resultCode === 'COMPLETED')) {
    errors.push('Outcome status and result code are inconsistent or unsupported.');
  }
  if (typeof input.resultDigest !== 'string' || !/^[a-f0-9]{64}$/.test(input.resultDigest)) {
    errors.push('Outcome result must be represented by a SHA-256 digest.');
  }
  if (errors.length || !fence.valid) return { valid: false as const, errors, proposal: null };
  return {
    valid: true as const, errors: [],
    proposal: {
      ownerId: fence.ownerId, strategyId: fence.strategyId, botId: fence.botId, jobId: fence.jobId,
      leaseGeneration: fence.generation, attemptCount: input.attemptCount as number,
      idempotencyKey: input.idempotencyKey as string,
      outcomeStatus: input.outcomeStatus as BotJobOutcomeIdentity['outcomeStatus'],
      resultCode: input.resultCode as BotJobOutcomeIdentity['resultCode'],
      resultDigest: input.resultDigest as string,
      completedAtUtc: new Date(completed).toISOString(),
      persistenceEnabled: false as const, completionApplied: false as const,
      workerRuntimeEnabled: false as const, executionEnabled: false as const
    }
  };
}

/** Classifies retries of an outcome request without writing or changing any record. */
export function assessBotJobOutcomeIdempotency(
  existing: BotJobOutcomeIdentity | null | undefined,
  proposed: BotJobOutcomeIdentity
) {
  if (!existing) return { state: 'NEW' as const, idempotentReplay: false, conflict: false, writePerformed: false };
  const same = existing.ownerId === proposed.ownerId &&
    existing.strategyId === proposed.strategyId && existing.botId === proposed.botId &&
    existing.jobId === proposed.jobId && existing.leaseGeneration === proposed.leaseGeneration &&
    existing.attemptCount === proposed.attemptCount && existing.idempotencyKey === proposed.idempotencyKey &&
    existing.outcomeStatus === proposed.outcomeStatus && existing.resultCode === proposed.resultCode &&
    existing.resultDigest === proposed.resultDigest && existing.completedAtUtc === proposed.completedAtUtc;
  return same
    ? { state: 'REPLAY' as const, idempotentReplay: true, conflict: false, writePerformed: false }
    : { state: 'CONFLICT' as const, idempotentReplay: false, conflict: true, writePerformed: false };
}
