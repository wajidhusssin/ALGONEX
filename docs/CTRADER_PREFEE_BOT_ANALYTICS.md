# cTrader strategy performance analytics basis

ALGONEX now exposes two explicitly provisional, pre-conversion-fee ratios for exact-label attributed bot positions.

## Included metrics
- Pre-conversion win rate: winning closed positions divided by all complete closed positions in the selected broker-history window. Breakeven positions remain in the denominator and are not counted as wins.
- Pre-conversion profit factor: sum of positive closed-position net results divided by the absolute sum of negative closed-position net results. It is shown as unavailable when there are no losing positions.
- The underlying position result is cTrader gross profit + swap + close commission, exactly as the existing position reconciler defines it.

## Exclusions and fail-closed behavior
- Conversion fees are reported separately and are not subtracted until their sign and treatment are independently verified.
- Deal-level commissions are separately reported and excluded from these ratios; they are not added to close-detail commission, avoiding double counting.
- Ratios are withheld if broker history is incomplete, any attributed position is invalid/incomplete, or any closed position lacks the required monetary fields.
- Only exact generated opening-deal labels can attribute a position to a saved strategy. Names, comments and fuzzy matches are not used.
- Open positions are not counted in closed-position win-rate or profit-factor denominators.
- The overall `analyticsReady`, after-fee `netPnl`, `winRate` and `profitFactor` gates remain false/null. These ratios must not be presented as fully netted broker performance.

No simulation, worker, broker write, or order execution is enabled by these analytics.

## Monthly trend
- The latest 12 UTC calendar months are grouped by each closed position's broker close timestamp.
- Each month reports closed-position count, pre-conversion net result, win rate and profit factor.
- Monthly values are emitted only when the full returned history window is complete and every closed position has a valid timestamp and finite monetary result.
- Months with no losing positions show profit factor as unavailable ("No losses"), not an invented infinite value.
- Open positions are excluded. A malformed timestamp, incomplete page or non-finite aggregate withholds the monthly breakdown.
