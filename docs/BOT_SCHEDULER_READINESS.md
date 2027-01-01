# Bot scheduler readiness gates

ALGONEX exposes a read-only per-bot scheduler gate assessment at
`GET /api/bots/scheduler-readiness`. The endpoint is authenticated with the
workspace session and scopes every query to the authenticated owner.

The assessment is intentionally non-operative:
- It reports lifecycle approval, worker health/pause state, and staged-job counts.
- It never creates schedules, claims or dispatches jobs, retries or deletes records,
  starts workers, or calls broker write APIs.
- `eligible`, `schedulerEnabled`, `workerRuntimeEnabled`, and
  `executionEnabled` remain false.
- The current bot lifecycle schema has no APPROVED state, so configured drafts
  cannot pass the approval gate.
- Staged job records remain diagnostics only.

A future scheduling implementation requires a separate explicit approval and
additional safety review. No worker service, cron service, paid infrastructure,
DEMO execution, or REAL execution is enabled by this milestone.
