# Persistent backtest report storage

This is the durable storage boundary for completed offline Forex OHLC reports. It does not start a simulation, worker, broker command or order.

## Storage and API
- PostgreSQL initializes `algonex_backtest_reports` and an owner/strategy/time index during normal schema setup.
- The server-only persistence helper validates a report before inserting it and verifies the stored row after an idempotent write.
- Idempotency keys are unique per owner. Reusing a key for a different strategy, snapshot, content hash or JSONB report is rejected.
- `GET /api/strategies/:id/backtest-reports` is Owner-only, strategy- and owner-scoped, read-only, and bounded to 1–50 records (default 20).
- The history API never accepts report uploads from clients. Only a future trusted server-side simulation workflow may call the persistence helper after running the offline engine.

## Integrity and safety
- A report must identify the exact immutable approved snapshot and strategy content hash.
- Owner, strategy, idempotency key, broker symbol, timeframe, environment and account currency are explicit storage-envelope fields.
- Only completed reports with eligibility, backtesting and execution flags still false are accepted.
- Closed trades are bounded to 5,000 and report JSON to 512 KiB.
- Trade chronology, positive prices/volume, non-negative costs, equity progression, return, win-rate, net P/L, profit factor, drawdown and equity-curve points are reconciled before persistence.
- No cascade-delete relationship is introduced, preserving historical records if a strategy is later removed.

The simulator is still not invoked by any route. The current backtest endpoint remains approved-snapshot preflight only; the new history endpoint will return an empty list until a separately developed trusted simulation workflow stores reports.
