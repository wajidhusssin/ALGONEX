# Owner bot operator lifecycle controls

ALGONEX supports owner-only lifecycle intent controls for each registered strategy bot. These controls change persistent registry state only; they do not start or stop a process because no worker runtime exists yet.

## Supported actions
- **Pause bot:** `CONFIGURED_DRAFT → PAUSED`; sets `pause_requested=true` and keeps `worker_enabled=false`.
- **Stop bot:** transitions a non-blocked bot to `STOPPED`; sets `pause_requested=true` and keeps `worker_enabled=false`.
- **Return to draft:** `PAUSED|STOPPED → CONFIGURED_DRAFT`; requires the current saved strategy to pass configuration readiness and sets `pause_requested=false`, while `worker_enabled` remains false.

## Server guarantees
- Owner session and owner-scoped strategy/bot row are required.
- The strategy row and bot row are locked in a database transaction, in the same order as strategy updates, before transition validation.
- Current worker, backtesting and execution flags must each be explicitly false.
- Invalid transitions, blocked bots, missing worker-control rows and unready strategies fail closed.
- Every changed state appends a lifecycle audit event in the same transaction; repeated identical pause/stop requests are idempotent and do not create duplicate audit entries.
- The lazy bot registry synchronization preserves operator-selected `PAUSED` and `STOPPED` states while a saved strategy remains a valid draft; invalid configuration can still move the record to a blocked/configuration-needed state.
- The API never enables worker runtime, scheduler, backtesting, job dispatch, broker commands or order execution.

The UI requires Owner access and confirmation before changing a bot's lifecycle state. “Return to draft” is not “resume trading”; it only returns the registry record to a non-running configuration state.
