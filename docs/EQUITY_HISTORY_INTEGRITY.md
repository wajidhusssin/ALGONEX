# Durable broker equity history integrity

ALGONEX stores account balance/equity snapshots only after an authenticated MT5 connector sync or an explicit Owner cTrader bot preflight. Each row is scoped to the workspace owner, account, terminal/environment, currency and provider provenance.

## Append-only persistence
- Each account/provider stream is serialized with a PostgreSQL transaction-scoped advisory lock.
- A unique UTC-minute bucket prevents duplicate samples.
- New rows include a SHA-256 hash over the canonical account identity, bucket/capture timestamps, currency, balance, equity, provider source and predecessor hash.
- The predecessor is the latest verified record hash for that account stream.
- Database triggers reject UPDATE and DELETE operations. Normal application writes are INSERT-only.

## Verification and risk gates
- Every preflight verifies the retained hash chain before using the equity series.
- A broken hash, malformed record or chain link blocks both daily-loss and drawdown verification.
- Legacy pre-hash records remain explicitly unverified. Daily loss can resume only when every current UTC-day sample is in a verified hash chain; lifetime drawdown remains blocked while a legacy prefix exists.
- The read path is bounded to the latest 100,000 samples. If older history is outside the retained verification window, the first retained hash is treated as an unverified anchor: current-day checks may still pass if today's samples are verified, but account-lifetime drawdown remains blocked.
- Sampling still requires a first UTC-day baseline within one minute, one-minute maximum gaps and a fresh latest snapshot.

## Safety boundaries
This ledger is diagnostic only. It does not place, modify or cancel orders; start workers; stage jobs; run schedulers; enable backtesting; or enable live/demo execution. cTrader samples are collected only during an explicit read-only Owner preflight, not by background polling.
