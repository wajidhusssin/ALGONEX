# Safe staged bot jobs

ALGONEX can create short-lived, owner-scoped records for three non-trading job types:

- `REFRESH_MARKET_DATA`
- `RECONCILE_READ_ONLY_STATE`
- `GENERATE_RESEARCH_REPORT`

## Staging rules
- Owner-only endpoint: `POST /api/bots/:strategyId/jobs`.
- The strategy and bot rows are locked in a consistent strategy-then-bot order.
- Only a registered `CONFIGURED_DRAFT` bot can stage a job.
- Broker symbol and execution timeframe are validated against explicit allowlists.
- Payload is generated server-side; clients cannot inject arbitrary task payloads or credentials.
- Job lifetime is fixed at 10 minutes and remains below the database 15-minute ceiling.
- Idempotency is scoped to owner. Reusing a key for a different strategy, bot, kind or payload is rejected; an identical live staged job is returned.
- Expired idempotency keys cannot silently create a new job; the caller must use a fresh key.
- Read-only diagnostics display the job kind, staged/expired/invalid state and expiry without processing the record.

## Runtime safety
- Database state is always `STAGED`.
- Worker runtime and execution flags are hard-coded false and checked before persistence.
- The endpoint does not claim, dispatch, execute, retry, delete or process a job.
- Scheduler, backtesting, broker commands and order execution remain disabled.
- Staged records expire for diagnostics only; no automatic worker or cleanup process is running.

## Explicit cancellation
- Owners can cancel a pending staged record through `POST /api/bots/:strategyId/jobs/:jobId/cancel`.
- The strategy, bot and job rows are locked in a consistent order; cancellation is owner-scoped and idempotent.
- Cancellation changes only the database record from `STAGED` to `CANCELLED` and records a canonical UTC `cancelled_at` timestamp.
- The cancellation event is appended to the owner lifecycle audit in the same transaction.
- Cancelled jobs remain stored for audit/diagnostics and are counted separately from pending and expired jobs.
- Expired staged jobs may still be cancelled for record hygiene.
- Cancellation never cancels broker orders, closes positions, claims jobs, dispatches work or starts a worker.

## Bounded worker lease and recovery contract
- Lease metadata is optional and must be all present or all absent. Persist only a SHA-256 token hash, never the raw lease token.
- A lease is bounded to five minutes; the configured attempt ceiling is fixed at three.
- Diagnostics classify leases as unleased, active, expired or invalid and report whether an expired lease is eligible for a separately reviewed recovery.
- Recovery planning clears the prior lease metadata and increments the attempt count only in its proposed result. The planner does not write to the database, retry a job or dispatch work.
- Jobs at the attempt ceiling require manual review.
- There is deliberately no lease-acquisition endpoint, worker process, heartbeat writer, automatic recovery loop or scheduler activation in this change. Worker runtime and broker execution remain hard-disabled.
