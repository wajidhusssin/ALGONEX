import { verifyApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';
import { validateStrategyRiskSettings } from './strategyRiskSettings.ts';
import { assessStrategyReadiness } from './strategyReadiness.ts';
import { prepareConservativeBacktestHistory, type BacktestHistoryInput } from './backtestDataReadiness.ts';
import { isCanonicalUtcTimestamp, validateBacktestCostAssumptions } from './backtestCostAssumptions.ts';
import { evaluateConditionGroup } from './strategyConditionGroupEvaluator.ts';
import { resolveBracketExit, type BacktestCandle, type TradeDirection } from './backtestFillModel.ts';
import { calculateForexVolumeFromPipRisk, calculateBacktestPerformance } from './backtestRiskLedger.ts';

export interface OfflineForexBacktestInput {
  snapshot: unknown;
  ownerUserId: string;
  history: BacktestHistoryInput;
  costs: unknown;
  instrumentMetadata: {
    symbol: string;
    instrumentType: string;
    accountCurrency: string;
    pipSize: number;
    pipValuePerLot: number;
    volumeLimits: {
      ready: boolean;
      minLots: number;
      maxLots: number;
      stepLots: number;
      source: string;
      rawCents: { lotSize: number; minVolume: number; maxVolume: number; stepVolume: number };
    };
    observedAtUtc: string;
    symbolMetadataSource: string;
    valuationSource: string;
  };
  initialCapital: number;
  initialCapitalCurrency: string;
  nowMs: number;
}

type OpenTrade = {
  direction: TradeDirection;
  entryTime: number;
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  volume: number;
  entrySlippageCost: number;
};

const directionForKind = (kind: string, side?: 'LONG'|'SHORT'|'ANY'): TradeDirection | null => {
  if (kind === 'CLOSE_ABOVE_PREVIOUS_HIGH' || kind === 'BULLISH_ENGULFING' || kind === 'BULLISH_FVG' || kind === 'BOS_UP' || kind === 'CHOCH_UP' || kind === 'EMA_CROSS_ABOVE' || kind === 'MACD_CROSS_ABOVE') return 'LONG';
  if (kind === 'CLOSE_BELOW_PREVIOUS_LOW' || kind === 'BEARISH_ENGULFING' || kind === 'BEARISH_FVG' || kind === 'BOS_DOWN' || kind === 'CHOCH_DOWN' || kind === 'EMA_CROSS_BELOW' || kind === 'MACD_CROSS_BELOW') return 'SHORT';
  if (kind.startsWith('RSI_') && (side === 'LONG' || side === 'SHORT')) return side;
  return null;
};

const dayKey = (timeSeconds: number) => new Date(timeSeconds * 1000).toISOString().slice(0, 10);

function blocked(errors: string[]) {
  return {
    ready: false as const,
    errors,
    metrics: null,
    trades: [],
    eligibleForBacktest: false,
    backtestingEnabled: false,
    executionEnabled: false
  };
}

/**
 * Deterministic, offline Forex-only OHLC simulator.
 * Signals are evaluated on completed bars and entries/exits by close signals
 * occur at the next bar open. Brackets are active from that entry open.
 * This is not tick replay and never submits broker orders.
 */
export function runOfflineForexBacktest(input: OfflineForexBacktestInput) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return blocked(['Backtest request must be a valid input object.']);
  }
  if (!input.history || typeof input.history !== 'object' || Array.isArray(input.history) ||
      !input.instrumentMetadata || typeof input.instrumentMetadata !== 'object' || Array.isArray(input.instrumentMetadata)) {
    return blocked(['Historical data and broker instrument metadata must be supplied as valid objects.']);
  }
  if (typeof input.ownerUserId !== 'string' || input.ownerUserId.trim().length === 0) {
    return blocked(['A valid owner identity is required for approved snapshot verification.']);
  }

  const errors: string[] = [];
  if (!Number.isSafeInteger(input.nowMs) || input.nowMs <= 0) errors.push('A fixed valid simulation clock is required.');
  if (!Number.isFinite(input.initialCapital) || input.initialCapital <= 0) errors.push('Initial capital must be positive.');
  if (typeof input.initialCapitalCurrency !== 'string' || !/^[A-Z]{3}$/.test(input.initialCapitalCurrency)) errors.push('Initial capital currency must be explicit.');
  const snapshotIntegrity = verifyApprovedStrategySnapshot(input.snapshot, input.ownerUserId);
  if (!snapshotIntegrity.valid) errors.push('Approved strategy snapshot integrity failed: ' + snapshotIntegrity.reason);
  if (errors.length) return blocked(errors);

  const snapshot = input.snapshot as Record<string, any>;
  const strategy = snapshot.strategy as Record<string, any>;
  const readiness = assessStrategyReadiness(strategy);
  if (readiness.status !== 'RULES_REVIEW_REQUIRED') errors.push('Approved strategy no longer passes the strategy completeness screen.');
  const settings = validateStrategyRiskSettings(strategy.botSettings);
  if (!settings.ready) return blocked(['Structured strategy risk settings are incomplete.']);
  const riskSettings = settings.settings;
  const spec = strategy.executionSpec;
  if (!spec || !Array.isArray(spec.entryConditions) || !Array.isArray(spec.exitConditions) ||
      !['ALL', 'ANY'].includes(spec.entryMatchMode) || !['ALL', 'ANY'].includes(spec.exitMatchMode)) {
    return blocked(['Executable entry and exit condition groups are required.']);
  }
  if (riskSettings.maxOpenPositions !== 1) {
    errors.push('This deterministic engine currently supports one open position per strategy; set max open positions to 1.');
  }
  if (typeof strategy.rules?.riskPercent === 'number' && settings.riskPercent > strategy.rules.riskPercent) {
    errors.push('Configured bot risk exceeds the strategy risk ceiling.');
  }

  const metadata = input.instrumentMetadata;
  if (!metadata || metadata.instrumentType !== 'FOREX') errors.push('Only broker-classified FOREX instruments are supported by this first offline engine.');
  if (!metadata || metadata.symbol !== strategy.instrument || metadata.symbol !== input.history.symbol) errors.push('Strategy, broker metadata and historical symbol must match exactly.');
  if (!metadata || metadata.symbolMetadataSource !== 'cTrader Open API symbol metadata' ||
      metadata.valuationSource !== 'cTrader Open API Forex valuation') errors.push('Instrument metadata must carry the supported cTrader provenance.');
  if (!metadata || !/^[A-Z]{3}$/.test(metadata.accountCurrency) ||
      metadata.accountCurrency !== input.initialCapitalCurrency) errors.push('Account currency must match the initial capital currency.');
  if (metadata && ![metadata.pipSize, metadata.pipValuePerLot].every(value => Number.isFinite(value) && value > 0)) {
    errors.push('Broker pip size and account-currency pip value must be positive.');
  }
  const volumeLimits = metadata?.volumeLimits;
  const rawVolume = volumeLimits?.rawCents;
  if (!volumeLimits || volumeLimits.ready !== true || volumeLimits.source !== 'cTrader Open API symbol metadata' ||
      !rawVolume || ![rawVolume.lotSize, rawVolume.minVolume, rawVolume.maxVolume, rawVolume.stepVolume].every(value => Number.isSafeInteger(value) && value > 0)) {
    errors.push('Broker volume limits must be normalized from the original cTrader cent values and broker lotSize.');
  } else {
    const expectedMin = rawVolume.minVolume / rawVolume.lotSize;
    const expectedMax = rawVolume.maxVolume / rawVolume.lotSize;
    const expectedStep = rawVolume.stepVolume / rawVolume.lotSize;
    const closeEnough = (a: number, b: number) => Number.isFinite(a) && Math.abs(a - b) <= 1e-10;
    if (!closeEnough(volumeLimits.minLots, expectedMin) || !closeEnough(volumeLimits.maxLots, expectedMax) ||
        !closeEnough(volumeLimits.stepLots, expectedStep) || expectedMin > expectedMax) {
      errors.push('Normalized standard-lot limits do not match the broker-reported cTrader cent values.');
    }
  }
  const observedAt = isCanonicalUtcTimestamp(metadata?.observedAtUtc) ? Date.parse(metadata.observedAtUtc) : NaN;
  if (!isCanonicalUtcTimestamp(metadata?.observedAtUtc) || !Number.isFinite(observedAt) ||
      observedAt > input.nowMs || input.nowMs - observedAt > 24 * 60 * 60 * 1000) {
    errors.push('Broker instrument metadata timestamp is invalid, future-dated or older than 24 hours.');
  }
  if (input.history.timeframe !== riskSettings.executionTimeframe) {
    errors.push('Historical timeframe must exactly match the strategy bot execution timeframe.');
  }
  if (errors.length) return blocked(errors);

  const history = prepareConservativeBacktestHistory({ ...input.history, asOfMs: input.nowMs });
  if (!history.ready) return blocked(history.errors);
  const requestedStartSeconds = Math.floor(input.history.requestedStart / 1000);
  const requestedEndSeconds = Math.floor(input.history.requestedEnd / 1000);
  if (history.candles.some(candle => candle.time < requestedStartSeconds || candle.time > requestedEndSeconds)) {
    return blocked(['Historical candles fall outside the explicitly requested simulation window.']);
  }
  const costValidation = validateBacktestCostAssumptions(input.costs, {
    nowMs: input.nowMs, accountCurrency: metadata.accountCurrency
  });
  if (!costValidation.ready || !costValidation.assumptions) return blocked(costValidation.missing);
  if (!spec.entryConditions.length || !spec.exitConditions.length) return blocked(['Entry and exit condition groups cannot be empty.']);

  const directions = [...new Set(spec.entryConditions.map((condition: any) => directionForKind(condition?.kind, condition?.side)))];
  if (directions.length !== 1 || directions[0] === null) {
    return blocked(['Entry conditions must resolve to one supported direction; mixed or ambiguous long/short groups are blocked.']);
  }
  const direction = directions[0] as TradeDirection;
  const pipSize = metadata.pipSize;
  const pipValuePerLot = metadata.pipValuePerLot;
  const priceValuePerLot = pipValuePerLot / pipSize;
  const costs = costValidation.assumptions;
  const candles = history.candles;
  const closedTrades: Array<{
    id: number; direction: TradeDirection; entryTime: number; exitTime: number;
    entryPrice: number; exitPrice: number; stopPrice: number; targetPrice: number;
    volumeLots: number; exitReason: string; conservativeCollision: boolean;
    gapThroughStop: boolean; grossPnl: number; spreadCost: number;
    commissionCost: number; slippageCost: number;
  }> = [];
  let equity = input.initialCapital;
  let peakEquity = equity;
  let maxObservedAdverseIntrabarDrawdownPercent = 0;
  let currentDay = dayKey(candles[0].time);
  let dayStartEquity = equity;
  let dailyHalt = false;
  let drawdownHalt = false;
  let position: OpenTrade | null = null;
  let pendingEntry: TradeDirection | null = null;
  let pendingExit = false;

  const closePosition = (exitTime: number, baseExitPrice: number, fillPrice: number, reason: string, collision = false, gap = false) => {
    if (!position) throw new Error('Internal simulation state lost its open position.');
    const directionSign = position.direction === 'LONG' ? 1 : -1;
    const grossPnl = (baseExitPrice - position.entryPrice) * directionSign * position.volume * priceValuePerLot;
    const spreadCost = costs.spreadPips * pipValuePerLot * position.volume;
    const commissionCost = costs.commissionPerLot * position.volume * (costs.commissionBasis === 'PER_SIDE' ? 2 : 1);
    const exitSlippageCost = costs.slippagePips * pipValuePerLot * position.volume;
    const slippageCost = position.entrySlippageCost + exitSlippageCost;
    const trade = {
      id: closedTrades.length + 1, direction: position.direction,
      entryTime: position.entryTime, exitTime, entryPrice: position.entryPrice, exitPrice: fillPrice,
      stopPrice: position.stopPrice, targetPrice: position.targetPrice, volumeLots: position.volume,
      exitReason: reason, conservativeCollision: collision, gapThroughStop: gap,
      grossPnl, spreadCost, commissionCost, slippageCost
    };
    closedTrades.push(trade);
    equity += grossPnl - spreadCost - commissionCost - slippageCost;
    peakEquity = Math.max(peakEquity, equity);
    const dailyLossPercent = dayStartEquity > 0 ? (dayStartEquity - equity) / dayStartEquity * 100 : 100;
    const drawdownPercent = peakEquity > 0 ? (peakEquity - equity) / peakEquity * 100 : 100;
    if (dailyLossPercent >= riskSettings.dailyLossLimitPercent) dailyHalt = true;
    if (drawdownPercent >= riskSettings.maxDrawdownPercent) drawdownHalt = true;
    position = null;
  };

  try {
    for (let index = 0; index < candles.length; index++) {
      const candle = candles[index] as BacktestCandle;
      const thisDay = dayKey(candle.time);
      if (thisDay !== currentDay) {
        if (position) return blocked(['A position crossed a UTC day boundary; this engine blocks overnight trades until explicit swap/financing costs are modeled.']);
        currentDay = thisDay;
        dayStartEquity = equity;
        dailyHalt = false;
      }
      if (pendingEntry) {
        const roundTurnCommission = costs.commissionPerLot * (costs.commissionBasis === 'PER_SIDE' ? 2 : 1);
        const riskSizingDistancePips = settings.stopLossPips + costs.spreadPips + (2 * costs.slippagePips) + (roundTurnCommission / pipValuePerLot);
        const sized = calculateForexVolumeFromPipRisk({
          equity, accountCurrency: metadata.accountCurrency, pipValueCurrency: metadata.accountCurrency,
          riskPercent: settings.riskPercent, stopDistancePips: riskSizingDistancePips,
          pipValuePerLot, minLots: metadata.volumeLimits.minLots, maxLots: metadata.volumeLimits.maxLots, lotStep: metadata.volumeLimits.stepLots
        });
        if (!sized.ready) return blocked([sized.reason]);
        const entryPrice = candle.open;
        const stopPrice = entryPrice + (pendingEntry === 'LONG' ? -1 : 1) * settings.stopLossPips * pipSize;
        const targetPrice = entryPrice + (pendingEntry === 'LONG' ? 1 : -1) * settings.takeProfitPips * pipSize;
        position = {
          direction: pendingEntry, entryTime: candle.time, entryPrice, stopPrice, targetPrice,
          volume: sized.volume, entrySlippageCost: costs.slippagePips * pipValuePerLot * sized.volume
        };
        pendingEntry = null;
      }
      if (pendingExit && position) {
        const baseExitPrice = candle.open;
        const fillPrice = baseExitPrice + (position.direction === 'LONG' ? -1 : 1) * costs.slippagePips * pipSize;
        closePosition(candle.time, baseExitPrice, fillPrice, 'CONDITION_NEXT_OPEN');
        pendingExit = false;
      }
      if (position) {
        const adversePrice = position.direction === 'LONG' ? candle.low : candle.high;
        const directionSign = position.direction === 'LONG' ? 1 : -1;
        const adverseGrossPnl = (adversePrice - position.entryPrice) * directionSign * position.volume * priceValuePerLot;
        const roundTurnCommission = costs.commissionPerLot * (costs.commissionBasis === 'PER_SIDE' ? 2 : 1) * position.volume;
        const estimatedRoundTurnCosts = costs.spreadPips * pipValuePerLot * position.volume +
          roundTurnCommission + position.entrySlippageCost + costs.slippagePips * pipValuePerLot * position.volume;
        const adverseEquity = equity + adverseGrossPnl - estimatedRoundTurnCosts;
        if (![adverseGrossPnl, roundTurnCommission, estimatedRoundTurnCosts, adverseEquity].every(Number.isFinite)) {
          return blocked(['Intrabar risk calculation exceeded safe numeric precision.']);
        }
        const adverseDailyLossPercent = dayStartEquity > 0 ? (dayStartEquity - adverseEquity) / dayStartEquity * 100 : 100;
        const adverseDrawdownPercent = peakEquity > 0 ? (peakEquity - adverseEquity) / peakEquity * 100 : 100;
        maxObservedAdverseIntrabarDrawdownPercent = Math.max(
          maxObservedAdverseIntrabarDrawdownPercent,
          Math.max(0, adverseDrawdownPercent)
        );
        if (adverseDailyLossPercent >= riskSettings.dailyLossLimitPercent ||
            adverseDrawdownPercent >= riskSettings.maxDrawdownPercent) {
          return blocked(['The candle adverse excursion breaches the configured daily-loss or maximum-drawdown limit after estimated round-turn costs. OHLC data cannot establish a safe liquidation sequence, so this simulation is blocked rather than assuming an execution.']);
        }
      }
      if (position) {
        if (dayKey(position.entryTime) !== thisDay) return blocked(['A position crossed a UTC day boundary; swap/financing costs are not modeled.']);
        const bracket = resolveBracketExit({
          candle, direction: position.direction, stopPrice: position.stopPrice,
          targetPrice: position.targetPrice, pipSize, slippagePips: costs.slippagePips
        });
        if (bracket) {
          const baseExitPrice = bracket.gapThroughStop ? candle.open : bracket.triggerPrice;
          closePosition(candle.time, baseExitPrice, bracket.fillPrice, bracket.reason, bracket.conservativeCollision, bracket.gapThroughStop);
        }
      }
      if (position) {
        const exitGroup = evaluateConditionGroup({
          conditions: spec.exitConditions, matchMode: spec.exitMatchMode,
          candles, index
        });
        if (!exitGroup.supported) return blocked([exitGroup.reason]);
        if (exitGroup.matched) pendingExit = true;
      }
      if (index >= 1 && !position && !pendingEntry && !dailyHalt && !drawdownHalt) {
        const entryGroup = evaluateConditionGroup({
          conditions: spec.entryConditions, matchMode: spec.entryMatchMode,
          candles, index
        });
        if (!entryGroup.supported) return blocked([entryGroup.reason]);
        if (entryGroup.matched) pendingEntry = direction;
      }
    }
  } catch (error) {
    return blocked([error instanceof Error ? error.message : 'Offline simulation failed validation.']);
  }

  if (position || pendingExit) return blocked(['Historical range ended with an open position; extend the verified data range to close it.']);
  if (closedTrades.length === 0) return blocked(['No completed trades were produced by the approved rules in this verified range.']);
  const performance = calculateBacktestPerformance({
    initialCapital: input.initialCapital,
    trades: closedTrades.map(trade => ({
      exitTime: trade.exitTime, grossPnl: trade.grossPnl,
      spreadCost: trade.spreadCost, commissionCost: trade.commissionCost,
      slippageCost: trade.slippageCost
    }))
  });
  if (!performance.ready) return blocked([performance.reason]);
  return {
    ready: true as const,
    errors: [],
    strategySnapshotId: snapshot.snapshotId,
    strategyContentHash: snapshot.contentHash,
    symbol: history.symbol,
    timeframe: history.timeframe,
    source: history.source,
    environment: history.environment,
    candleCount: history.completedCandleCount,
    excludedFormingCandleCount: history.excludedFormingCandleCount,
    accountCurrency: metadata.accountCurrency,
    assumptions: {
      spreadPips: costs.spreadPips, commissionPerLot: costs.commissionPerLot,
      commissionCurrency: costs.commissionCurrency, commissionBasis: costs.commissionBasis,
      slippagePips: costs.slippagePips, costSource: costs.source,
      costObservedAtUtc: costs.observedAtUtc,
      costProvenance: costs.provenance || 'OWNER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED',
      pipSize, pipValuePerLot, riskSizingDistancePips: settings.stopLossPips + costs.spreadPips + (2 * costs.slippagePips) + ((costs.commissionPerLot * (costs.commissionBasis === 'PER_SIDE' ? 2 : 1)) / pipValuePerLot), volumeUnit: 'STANDARD_LOTS',
      metadataObservedAtUtc: metadata.observedAtUtc,
      entryTiming: 'Next completed candle open after a close-based signal',
      exitTiming: 'Bracket intrabar with stop-first collision; close-based exit at next candle open',
      overnightPositions: 'Blocked; swap/financing costs are not modeled',
      riskHaltBasis: 'Closed-trade equity controls entry halts; adverse intrabar OHLC excursions include estimated round-turn costs and block the result if a risk limit is breached',
      maxOpenPositions: 1
    },
    metrics: performance,
    // OHLC adverse extremes are reported separately from closed-trade equity drawdown.
    // This is not tick-replay or a complete intrabar equity curve.
    maxObservedAdverseIntrabarDrawdownPercent,
    drawdownMeasurement: 'Closed-trade maxDrawdownPercent is realized-equity only; maxObservedAdverseIntrabarDrawdownPercent compares each OHLC adverse extreme with the last realized equity peak after estimated round-turn costs.',
    trades: closedTrades,
    simulationCompleted: true,
    eligibleForBacktest: false,
    backtestingEnabled: false,
    executionEnabled: false,
    note: 'Deterministic offline Forex OHLC simulation only. Fixed costs and broker metadata were supplied explicitly. This is not tick replay, excludes overnight financing, and blocks when adverse intrabar OHLC excursions breach configured risk limits rather than assuming a liquidation sequence. It does not place orders.'
  };
}
