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
