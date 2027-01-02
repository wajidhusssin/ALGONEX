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

## Stale-worker fencing contract
- Every future lease acquisition must increment a durable per-job generation counter; generation values are monotonic and never reset during recovery or cancellation.
- A completion is eligible for consideration only when owner, strategy, bot, job, authenticated worker identity, lease-token hash, generation, staged state and unexpired lease all match the current record.
- A worker presenting an older generation or token is stale and must be rejected, even if it later resumes after a pause or network interruption.
- The generation planner fails closed at the signed 32-bit database limit; manual review is required rather than wrapping the counter.
- The fence validator is pure and does not apply completion, mutate storage or send broker commands. No completion endpoint or worker runtime is enabled.

## Durable job outcome and idempotency contract
- Prospective outcomes are accepted for consideration only under the current, unexpired worker fence and matching owner, strategy, bot, job, token hash and lease generation.
- Outcome records are scoped to owner/job/generation, carry a bounded attempt number, an owner-scoped idempotency key, a fixed status/result-code pair and a SHA-256 result digest. Arbitrary worker output and raw result payloads are not stored.
- A unique owner/job/generation key permits at most one terminal outcome for a lease generation; a second owner-scoped idempotency key collision is also rejected by the database.
- Exact repeated outcome requests are classified as idempotent replays. Any changed identity, generation, status, result code, digest, attempt or completion timestamp is a conflict.
- Durable outcome rows are append-only; database triggers reject UPDATE and DELETE. Job rows referenced by outcomes cannot be deleted.
- The validator and idempotency classifier are pure. They do not write outcomes, apply job completion, enqueue work or call a broker. No completion endpoint or worker runtime is enabled.

- Owner-scoped job diagnostics include a bounded, read-only outcome history (latest 50 rows), validating owner scope, generation/attempt bounds, status/result-code consistency, digest shape, timestamp ordering and duplicate keys. Raw result digests are never returned to the UI.
- The job diagnostics query also selects the durable lease generation so active lease records are not misclassified as invalid due to a missing fence value.

## Sampled outcome reconciliation and audit integrity
- Owner diagnostics compare the latest bounded outcome page with the latest bounded staged-job diagnostic page.
- Reconciliation distinguishes older generations superseded by a newer lease, current-generation outcomes whose job remains staged (manual review), identity/generation/cancellation inconsistencies, and parent jobs not present in the sampled page.
- A parent job missing from the sampled page is explicitly unverified, not labelled orphaned. The page is a sample and does not prove completeness of the full outcome ledger.
- Reconciliation is read-only: it does not mark jobs complete, change lease state, delete records, retry work, or call a broker. Any inconsistent or pending-review result requires owner review outside automated execution.
- Runtime, scheduler, completion writes, backtesting and broker execution remain disabled.

- Database constraints independently enforce the restricted idempotency-key alphabet and `completed_at <= recorded_at`; reconciliation also checks that outcome attempts do not exceed the parent job's recorded attempts and match the current attempt for the same generation.


## Tamper-evident lifecycle audit chain
- New lifecycle events are recorded with a SHA-256 hash over a canonical, fixed-field event payload and the previous event hash for the same owner.
- Appends take a transaction-scoped owner advisory lock before reading the prior hash, preventing concurrent appends from forking an owner's chain. Hashes are computed in the application; no database extension or external service is required.
- Database constraints validate hash-version shape, and a trigger rejects UPDATE and DELETE for lifecycle audit rows. Legacy rows are preserved as version zero and are explicitly reported as unverified rather than being assigned fabricated historical hashes.
- Owner-only `GET /api/bots/lifecycle-audit-integrity` verifies the first 1,000 events in event order. Larger histories are clearly labelled partial; the endpoint never claims full verification when the sample is truncated.
- Verification is read-only and reports verified, legacy-unverified and invalid counts. It never repairs history, changes events, starts workers or enables trading.


## Broker connection and snapshot integrity
- Added read-only checks for MT5 terminal/account identity, heartbeat and synchronization freshness, latency, account values, currency, margin consistency, symbol quote/specification integrity, and position/order identity and values.
- The MT5 client can return integrity reports alongside a fetched gateway snapshot without issuing additional broker requests.
- Reports classify snapshots as VALID, DEGRADED, or INVALID and never indicate trading readiness. A broker-side tradeAllowed flag is informational only; ALGONEX execution remains disabled.
- These checks are diagnostic only and do not mutate broker state, place orders, or activate workers.


## Cross-broker data synchronization reconciliation
- Added a provider-neutral reconciliation contract for normalized MT5 and cTrader snapshots. The caller must map each provider's account identifier to the same owner-authorized canonical account reference; raw broker account IDs are not assumed interchangeable.
- Compares position, order and symbol identities, detects duplicate identities, missing/extra records and field-level differences, and checks snapshot time skew and per-record freshness.
- Input row counts, issue output and numeric tolerances are bounded. Invalid scope or malformed snapshots fail closed.
- The MT5 client exposes `reconcileWithBrokerSnapshot()`, using one authenticated MT5 snapshot and a caller-supplied normalized cTrader (or other broker) snapshot.
- The operation is read-only: it does not merge records, repair broker data, modify orders or positions, and never sets trading readiness or execution permission.


## Broker synchronization health trends
- Added a bounded, deterministic analyzer for caller-supplied MT5 and cTrader telemetry history, grouped by provider, owner-authorized canonical account reference and stream (heartbeat, account, positions, orders, symbols).
- Reports latest freshness, average/p95/maximum observed latency, average/max synchronization interval and latest record count.
- Flags stale streams, excessive synchronization gaps, latency spikes, duplicate timestamps, invalid/future samples, and unusually large record-count drops or surges.
- Samples and anomaly output are bounded; malformed inputs fail closed. The analyzer does not persist telemetry. A trusted caller must supply retained, normalized samples to build longitudinal trends.
- Read-only diagnostics only: no broker changes, automated repair, order actions, trading readiness or execution permission.


## Persistent broker synchronization telemetry history
- Added an owner-scoped PostgreSQL ledger for normalized MT5/cTrader heartbeat, account, positions, orders and symbols telemetry. It stores only provider, owner-authorized canonical account reference, stream, observation time, latency and record count; no broker payloads, credentials, tokens or account secrets are accepted or stored.
- The authenticated Owner-only POST endpoint accepts explicit caller-submitted batches (maximum 100 samples), validates canonical timestamps and bounded metrics, and uses a unique owner/provider/account/stream/timestamp key for idempotent inserts.
- On each explicit batch ingest, expired telemetry for that owner is purged; each touched owner/provider/account/stream is trimmed to its newest 500 rows. Reads independently exclude samples older than 30 days and return at most 500 rows. There is no background retention worker.
- Collection is not automatic: no broker polling, background worker, scheduler or broker request is started by this feature. Telemetry persistence is an explicit authenticated API action only.
- Historical telemetry is diagnostic only. It does not repair broker state, modify orders or positions, enable trading, or grant execution readiness.


## Broker telemetry versus snapshot consistency
- Added a deterministic, read-only comparison contract for retained MT5/cTrader telemetry and a separately supplied normalized broker snapshot.
- Compares provider/account scope, per-stream observation timestamps, freshness, record counts and latency; flags future telemetry, missing streams, duplicate stream entries and cross-account/provider data.
- Input is bounded to 500 telemetry samples and five snapshot streams; diagnostics are capped at 200 issues.
- The validator does not request a broker snapshot, perform broker polling, persist data, reconcile/repair broker state, or grant trading/execution readiness. A trusted caller must supply both the retained telemetry and the independently obtained snapshot.


## Owner telemetry snapshot validation API
- Added `POST /api/brokers/sync-health-history/validate-snapshot`, restricted to verified Owner sessions.
- The route loads only the authenticated owner's telemetry for the exact provider and canonical account reference in the submitted snapshot, bounded to the newest 500 rows within 30 days, then invokes the pure consistency validator.
- The snapshot is explicitly marked caller-supplied and not server-verified. The route does not fetch broker data, make broker requests, or activate automatic collection.
- The response is diagnostic only; no broker state, orders, positions, worker settings or trading permissions are changed.
