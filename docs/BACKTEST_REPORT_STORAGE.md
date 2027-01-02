# Persistent backtest report contract

This contract is the storage boundary for completed, offline Forex OHLC reports. It does not run simulations or enable backtesting or execution.

## Safety and integrity
- A report must identify the exact immutable approved snapshot and strategy content hash.
- Owner, strategy, idempotency key, broker symbol, timeframe, environment and account currency are explicit storage-envelope fields.
- Only completed reports with all execution/backtesting/eligibility flags still false are accepted.
- Closed trades are bounded to 5,000 and report JSON to 512 KiB.
- Trade chronology, positive prices/volume, non-negative costs, equity progression, return, win-rate, net P/L and equity-curve points are reconciled before persistence.
- Database uniqueness prevents duplicate writes for the same owner idempotency key; the owner/strategy/time index supports bounded history reads.
- No cascade-delete relationship is introduced, preserving historical records if a strategy is later removed.

The validator is intended to be called only by a future server-side simulation workflow after it has independently run the offline engine. It is not a client upload API and must not be exposed as one.
