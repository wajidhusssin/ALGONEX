export interface SizingInputs {
  equity: number;
  riskPercent: number;
  stopDistancePrice: number;
  priceValuePerLot: number;
  minVolume: number;
  maxVolume: number;
  volumeStep: number;
}

export function calculateConservativeVolume(input: SizingInputs) {
  const values = Object.values(input);
  if (!values.every(value => Number.isFinite(value)) ||
      input.equity <= 0 || input.riskPercent <= 0 || input.riskPercent > 2 ||
      input.stopDistancePrice <= 0 || input.priceValuePerLot <= 0 ||
      input.minVolume <= 0 || input.maxVolume < input.minVolume || input.volumeStep <= 0) {
    return { ready: false as const, reason: 'Missing or invalid equity, risk, stop distance, broker value, or volume limits.', volume: null, riskBudget: null };
  }
  const riskBudget = input.equity * input.riskPercent / 100;
  const lossPerLotAtStop = input.stopDistancePrice * input.priceValuePerLot;
  if (!Number.isFinite(riskBudget) || riskBudget <= 0 || !Number.isFinite(lossPerLotAtStop) || lossPerLotAtStop <= 0) {
    return { ready: false as const, reason: 'Risk budget or per-lot stop loss exceeds safe numeric precision.', volume: null, riskBudget: null };
  }
  const rawVolume = riskBudget / lossPerLotAtStop;
  if (!Number.isFinite(rawVolume) || rawVolume <= 0) {
    return { ready: false as const, reason: 'Calculated raw volume exceeds safe numeric precision.', volume: null, riskBudget };
  }
  const capped = Math.min(rawVolume, input.maxVolume);
  const rawSteps = (capped - input.minVolume) / input.volumeStep;
  if (!Number.isFinite(rawSteps) || rawSteps < 0) {
    return { ready: false as const, reason: 'Broker volume-step calculation exceeds safe numeric precision.', volume: null, riskBudget };
  }
  const steps = Math.floor(rawSteps);
  const volume = input.minVolume + steps * input.volumeStep;
  if (!Number.isFinite(volume) || volume <= 0 || volume > input.maxVolume) {
    return { ready: false as const, reason: 'Rounded broker volume exceeds safe numeric precision or broker limits.', volume: null, riskBudget };
  }
  if (rawVolume < input.minVolume || volume < input.minVolume) {
    return { ready: false as const, reason: 'Calculated size is below the broker minimum; no trade size is proposed.', volume: null, riskBudget };
  }
  return {
    ready: true as const,
    reason: rawVolume > input.maxVolume ? 'Size capped at the broker maximum; actual modeled risk is below the requested risk budget. Review the reduced exposure.' : 'Volume rounded down to the broker step.',
    volume: Number(volume.toFixed(10)),
    rawVolume,
    riskBudget,
    cappedByBrokerMaximum: rawVolume > input.maxVolume
  };
}

export interface ClosedBacktestTrade {
  exitTime: number;
  grossPnl: number;
  spreadCost: number;
  commissionCost: number;
  slippageCost: number;
}

export function calculateBacktestPerformance(input: { initialCapital: number; trades: ClosedBacktestTrade[] }) {
  const { initialCapital, trades } = input;
  if (!Number.isFinite(initialCapital) || initialCapital <= 0 || !Array.isArray(trades) || trades.length === 0) {
    return { ready: false as const, reason: 'Positive initial capital and at least one closed trade are required.' };
  }
  let previousTime = 0;
  for (const [index, trade] of trades.entries()) {
    if (!trade || ![trade.exitTime, trade.grossPnl, trade.spreadCost, trade.commissionCost, trade.slippageCost].every(Number.isFinite) ||
        !Number.isInteger(trade.exitTime) || trade.exitTime <= previousTime ||
        trade.spreadCost < 0 || trade.commissionCost < 0 || trade.slippageCost < 0) {
      return { ready: false as const, reason: `Trade ${index + 1} has invalid, unordered, or incomplete ledger values.` };
    }
    previousTime = trade.exitTime;
  }
  let equity = initialCapital;
  let peak = initialCapital;
  let maxDrawdown = 0;
  let netWinningTrades = 0;
  let netLosingTrades = 0;
  let wins = 0;
  let losses = 0;
  let largestWin = 0;
  let largestLoss = 0;
  let currentWinStreak = 0;
  let currentLossStreak = 0;
  let maxConsecutiveWins = 0;
  let maxConsecutiveLosses = 0;
  let totalNet = 0;
  const equityCurve: Array<{ time: number; equity: number; drawdownPercent: number }> = [];
  for (const trade of trades) {
    const net = trade.grossPnl - trade.spreadCost - trade.commissionCost - trade.slippageCost;
    equity += net;
    totalNet += net;
    if (net > 0) {
      wins++;
      netWinningTrades += net;
      largestWin = Math.max(largestWin, net);
      currentWinStreak++;
      currentLossStreak = 0;
      maxConsecutiveWins = Math.max(maxConsecutiveWins, currentWinStreak);
    } else if (net < 0) {
      losses++;
      netLosingTrades += Math.abs(net);
      largestLoss = Math.max(largestLoss, Math.abs(net));
      currentLossStreak++;
      currentWinStreak = 0;
      maxConsecutiveLosses = Math.max(maxConsecutiveLosses, currentLossStreak);
    } else {
      currentWinStreak = 0;
      currentLossStreak = 0;
    }
    peak = Math.max(peak, equity);
    const drawdown = peak > 0 ? (peak - equity) / peak * 100 : 100;
    if (![net, equity, totalNet, netWinningTrades, netLosingTrades, largestWin, largestLoss, peak, drawdown].every(Number.isFinite)) {
      return { ready: false as const, reason: 'Trade ledger arithmetic exceeded safe numeric precision.' };
    }
    if (equity <= 0) {
      return { ready: false as const, reason: `Trade ${equityCurve.length + 1} exhausts or makes account equity negative; broker stop-out and liquidation behavior are not modeled.` };
    }
    maxDrawdown = Math.max(maxDrawdown, drawdown);
    equityCurve.push({ time: trade.exitTime, equity, drawdownPercent: drawdown });
  }
  const count = trades.length;
  const returnPercent = totalNet / initialCapital * 100;
  const profitFactor = netLosingTrades === 0 ? null : netWinningTrades / netLosingTrades;
  const costs = trades.reduce((sum, trade) => sum + trade.spreadCost + trade.commissionCost + trade.slippageCost, 0);
  const expectancyPerTrade = totalNet / count;
  if (![returnPercent, expectancyPerTrade, costs].every(Number.isFinite) || (profitFactor !== null && !Number.isFinite(profitFactor))) {
    return { ready: false as const, reason: 'Performance metrics exceeded safe numeric precision.' };
  }
  return {
    ready: true as const,
    tradeCount: count,
    netProfit: totalNet,
    endingEquity: equity,
    returnPercent,
    winRatePercent: wins / count * 100,
    averageWin: wins > 0 ? netWinningTrades / wins : null,
    averageLoss: losses > 0 ? netLosingTrades / losses : null,
    largestWin: wins > 0 ? largestWin : null,
    largestLoss: losses > 0 ? largestLoss : null,
    maxConsecutiveWins,
    maxConsecutiveLosses,
    expectancyPerTrade,
    profitFactor,
    profitFactorBasis: 'NET_OF_SPREAD_COMMISSION_SLIPPAGE' as const,
    maxDrawdownPercent: maxDrawdown,
    costs,
    equityCurve,
    note: 'Offline historical simulation metrics only. Results depend on supplied trade ledger and assumptions; they are not live performance or a forecast.'
  };
}


/**
 * Forex-specific sizing adapter. Stop distance is expressed in pips and
 * pipValuePerLot is expressed in the account currency per standard lot.
 * Broker volume limits must already be normalized into standard lots.
 */
export function calculateForexVolumeFromPipRisk(input: {
  equity: number;
  accountCurrency: string;
  pipValueCurrency: string;
  riskPercent: number;
  stopDistancePips: number;
  pipValuePerLot: number;
  minLots: number;
  maxLots: number;
  lotStep: number;
}) {
  if (typeof input.accountCurrency !== 'string' || typeof input.pipValueCurrency !== 'string') {
    return {
      ready: false as const,
      volume: null,
      unit: 'STANDARD_LOTS' as const,
      reason: 'Account and pip-value currencies must be valid three-letter currency codes.'
    };
  }
  const accountCurrency = input.accountCurrency.trim().toUpperCase();
  const pipValueCurrency = input.pipValueCurrency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(accountCurrency) || !/^[A-Z]{3}$/.test(pipValueCurrency) || accountCurrency !== pipValueCurrency) {
    return {
      ready: false as const,
      volume: null,
      unit: 'STANDARD_LOTS' as const,
      reason: 'Pip value currency must exactly match the broker account currency.'
    };
  }
  const sized = calculateConservativeVolume({
    equity: input.equity,
    riskPercent: input.riskPercent,
    stopDistancePrice: input.stopDistancePips,
    priceValuePerLot: input.pipValuePerLot,
    minVolume: input.minLots,
    maxVolume: input.maxLots,
    volumeStep: input.lotStep
  });
  if (!sized.ready) return {
    ...sized,
    unit: 'STANDARD_LOTS' as const,
    stopDistancePips: input.stopDistancePips,
    pipValuePerLot: input.pipValuePerLot,
    accountCurrency
  };
  const modeledStopRisk = sized.volume * input.stopDistancePips * input.pipValuePerLot;
  if (!Number.isFinite(modeledStopRisk) || modeledStopRisk > sized.riskBudget + Number.EPSILON * Math.max(Math.abs(modeledStopRisk), Math.abs(sized.riskBudget)) * 8) {
    return { ready: false as const, volume: null, unit: 'STANDARD_LOTS' as const, reason: 'Rounded standard-lot size exceeds the risk budget or safe numeric precision.' };
  }
  return {
    ...sized,
    unit: 'STANDARD_LOTS' as const,
    stopDistancePips: input.stopDistancePips,
    pipValuePerLot: input.pipValuePerLot,
    accountCurrency,
    modeledStopRisk,
    riskPercent: input.riskPercent,
    reason: sized.reason,
    executionEnabled: false,
    backtestingEnabled: false
  };
}
