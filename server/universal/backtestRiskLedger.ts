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
  const rawVolume = riskBudget / (input.stopDistancePrice * input.priceValuePerLot);
  const capped = Math.min(rawVolume, input.maxVolume);
  const steps = Math.floor((capped - input.minVolume) / input.volumeStep + 1e-10);
  const volume = input.minVolume + steps * input.volumeStep;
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
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let totalNet = 0;
  const equityCurve: Array<{ time: number; equity: number; drawdownPercent: number }> = [];
  for (const trade of trades) {
    const net = trade.grossPnl - trade.spreadCost - trade.commissionCost - trade.slippageCost;
    equity += net;
    totalNet += net;
    if (net > 0) { wins++; grossProfit += net; }
    if (net < 0) grossLoss += Math.abs(net);
    peak = Math.max(peak, equity);
    const drawdown = peak > 0 ? (peak - equity) / peak * 100 : 100;
    maxDrawdown = Math.max(maxDrawdown, drawdown);
    equityCurve.push({ time: trade.exitTime, equity, drawdownPercent: drawdown });
  }
  const count = trades.length;
  return {
    ready: true as const,
    tradeCount: count,
    netProfit: totalNet,
    endingEquity: equity,
    returnPercent: totalNet / initialCapital * 100,
    winRatePercent: wins / count * 100,
    expectancyPerTrade: totalNet / count,
    profitFactor: grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss,
    maxDrawdownPercent: maxDrawdown,
    costs: trades.reduce((sum, trade) => sum + trade.spreadCost + trade.commissionCost + trade.slippageCost, 0),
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
  const accountCurrency = input.accountCurrency.trim().toUpperCase();
  const pipValueCurrency = input.pipValueCurrency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(accountCurrency) || accountCurrency !== pipValueCurrency) {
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
  return {
    ...sized,
    unit: 'STANDARD_LOTS' as const,
    stopDistancePips: input.stopDistancePips,
    pipValuePerLot: input.pipValuePerLot,
    accountCurrency,
    modeledStopRisk: sized.volume * input.stopDistancePips * input.pipValuePerLot,
    riskPercent: input.riskPercent,
    reason: sized.reason,
    executionEnabled: false,
    backtestingEnabled: false
  };
}
