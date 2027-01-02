import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBacktestPerformance, calculateConservativeVolume } from './backtestRiskLedger.ts';

test('sizes volume from explicit equity, risk, stop distance and broker value', () => {
  const result = calculateConservativeVolume({
    equity: 10000, riskPercent: 1, stopDistancePrice: 2, priceValuePerLot: 100,
    minVolume: 0.01, maxVolume: 10, volumeStep: 0.01
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.riskBudget, 100);
    assert.equal(result.volume, 0.5);
  }
});

test('refuses missing metadata and below-minimum size; caps excessive size transparently', () => {
  assert.equal(calculateConservativeVolume({
    equity: 10000, riskPercent: 1, stopDistancePrice: 2, priceValuePerLot: 0,
    minVolume: 0.01, maxVolume: 10, volumeStep: 0.01
  }).ready, false);
  assert.equal(calculateConservativeVolume({
    equity: 100, riskPercent: 0.1, stopDistancePrice: 100, priceValuePerLot: 100,
    minVolume: 0.1, maxVolume: 10, volumeStep: 0.1
  }).ready, false);
  const capped = calculateConservativeVolume({
    equity: 100000, riskPercent: 2, stopDistancePrice: 0.01, priceValuePerLot: 1,
    minVolume: 0.01, maxVolume: 5, volumeStep: 0.01
  });
  assert.equal(capped.ready && capped.cappedByBrokerMaximum, true);
  assert.equal(capped.ready && capped.reason, 'Size capped at the broker maximum; actual modeled risk is below the requested risk budget. Review the reduced exposure.');
  if (capped.ready) {
    const modeledRisk = capped.volume * 0.01 * 1;
    assert.ok(modeledRisk <= 2000);
  }
});

test('computes net performance after explicit transaction costs and drawdown', () => {
  const result = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [
      { exitTime: 1, grossPnl: 120, spreadCost: 2, commissionCost: 3, slippageCost: 1 },
      { exitTime: 2, grossPnl: -50, spreadCost: 2, commissionCost: 3, slippageCost: 1 }
    ]
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.netProfit, 58);
    assert.equal(result.endingEquity, 1058);
    assert.equal(result.tradeCount, 2);
    assert.equal(result.costs, 12);
    assert.equal(result.maxDrawdownPercent, 56 / 1114 * 100);
  }
});

test('rejects unordered trades and negative cost fields', () => {
  assert.equal(calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [
      { exitTime: 2, grossPnl: 10, spreadCost: 0, commissionCost: 0, slippageCost: 0 },
      { exitTime: 1, grossPnl: 10, spreadCost: 0, commissionCost: 0, slippageCost: 0 }
    ]
  }).ready, false);
  assert.equal(calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [{ exitTime: 1, grossPnl: 10, spreadCost: -1, commissionCost: 0, slippageCost: 0 }]
  }).ready, false);
});

test('reports profit factor as undefined when there are no losing trades', () => {
  const result = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [{ exitTime: 1, grossPnl: 10, spreadCost: 0, commissionCost: 0, slippageCost: 0 }]
  });
  assert.equal(result.ready && result.profitFactor, null);
});


import { calculateForexVolumeFromPipRisk } from './backtestRiskLedger.ts';

test('sizes Forex standard lots from pip distance and account-currency pip value', () => {
  const result = calculateForexVolumeFromPipRisk({
    equity: 10000, accountCurrency: 'USD', pipValueCurrency: 'USD',
    riskPercent: 1, stopDistancePips: 20, pipValuePerLot: 10,
    minLots: 0.01, maxLots: 10, lotStep: 0.01
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.unit, 'STANDARD_LOTS');
    assert.equal(result.riskBudget, 100);
    assert.equal(result.volume, 0.5);
    assert.equal(result.modeledStopRisk, 100);
    assert.equal(result.executionEnabled, false);
  }
});

test('blocks mismatched currencies, invalid risk, missing pip values and broker minimum violations', () => {
  const base = {
    equity: 10000, accountCurrency: 'USD', pipValueCurrency: 'USD',
    riskPercent: 1, stopDistancePips: 20, pipValuePerLot: 10,
    minLots: 0.01, maxLots: 10, lotStep: 0.01
  };
  assert.equal(calculateForexVolumeFromPipRisk({ ...base, pipValueCurrency: 'EUR' }).ready, false);
  assert.equal(calculateForexVolumeFromPipRisk({ ...base, riskPercent: 2.01 }).ready, false);
  assert.equal(calculateForexVolumeFromPipRisk({ ...base, pipValuePerLot: 0 }).ready, false);
  assert.equal(calculateForexVolumeFromPipRisk({ ...base, equity: 100, riskPercent: 0.1, stopDistancePips: 100, minLots: 0.1, maxLots: 10, lotStep: 0.1 }).ready, false);
});

test('rounds Forex size down to broker lot step and caps at broker maximum', () => {
  const rounded = calculateForexVolumeFromPipRisk({
    equity: 10000, accountCurrency: 'USD', pipValueCurrency: 'USD',
    riskPercent: 1, stopDistancePips: 30, pipValuePerLot: 7,
    minLots: 0.01, maxLots: 10, lotStep: 0.01
  });
  assert.equal(rounded.ready, true);
  if (rounded.ready) {
    assert.equal(rounded.volume, 0.47);
    assert.ok(rounded.modeledStopRisk <= rounded.riskBudget);
  }
  const capped = calculateForexVolumeFromPipRisk({
    equity: 100000, accountCurrency: 'USD', pipValueCurrency: 'USD',
    riskPercent: 2, stopDistancePips: 1, pipValuePerLot: 1,
    minLots: 0.01, maxLots: 5, lotStep: 0.01
  });
  assert.equal(capped.ready && capped.volume, 5);
  assert.equal(capped.ready && capped.cappedByBrokerMaximum, true);
  if (capped.ready) assert.ok(capped.modeledStopRisk <= capped.riskBudget);
});


test('blocks non-finite intermediate sizing arithmetic instead of capping overflow', () => {
  const overflow = calculateConservativeVolume({
    equity: 1e300, riskPercent: 2, stopDistancePrice: 1e-308, priceValuePerLot: 1,
    minVolume: 0.01, maxVolume: 10, volumeStep: 0.01
  });
  assert.equal(overflow.ready, false);
});

test('blocks Forex sizing when modeled stop risk overflows after lot calculation', () => {
  const result = calculateForexVolumeFromPipRisk({
    equity: 1e300, accountCurrency: 'USD', pipValueCurrency: 'USD',
    riskPercent: 2, stopDistancePips: 1e200, pipValuePerLot: 1e-100,
    minLots: 1e198, maxLots: 1e199, lotStep: 1e198
  });
  assert.equal(result.ready, false);
});

test('rejects performance ledgers whose cumulative equity or metrics overflow', () => {
  const result = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [
      { exitTime: 1, grossPnl: Number.MAX_VALUE, spreadCost: 0, commissionCost: 0, slippageCost: 0 },
      { exitTime: 2, grossPnl: Number.MAX_VALUE, spreadCost: 0, commissionCost: 0, slippageCost: 0 }
    ]
  });
  assert.equal(result.ready, false);
});

test('blocks a trade ledger that exhausts or makes account equity negative', () => {
  const exhausted = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [{ exitTime: 1, grossPnl: -1000, spreadCost: 0, commissionCost: 0, slippageCost: 0 }]
  });
  assert.equal(exhausted.ready, false);
  assert.match(exhausted.reason, /exhausts or makes account equity negative/);

  const negative = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [{ exitTime: 1, grossPnl: -1200, spreadCost: 0, commissionCost: 0, slippageCost: 0 }]
  });
  assert.equal(negative.ready, false);
  assert.match(negative.reason, /exhausts or makes account equity negative/);
});


test('does not report zero profit factor for a flat no-loss ledger', () => {
  const result = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [{ exitTime: 1, grossPnl: 0, spreadCost: 0, commissionCost: 0, slippageCost: 0 }]
  });
  assert.equal(result.ready && result.profitFactor, null);
});


test('labels profit factor as net of modeled transaction costs', () => {
  const result = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [
      { exitTime: 1, grossPnl: 110, spreadCost: 5, commissionCost: 3, slippageCost: 2 },
      { exitTime: 2, grossPnl: -50, spreadCost: 5, commissionCost: 3, slippageCost: 2 }
    ]
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.profitFactor, 5 / 3);
    assert.equal(result.profitFactorBasis, 'NET_OF_SPREAD_COMMISSION_SLIPPAGE');
  }
});


test('never rounds a volume step upward when raw risk size is fractionally below the next step', () => {
  const result = calculateConservativeVolume({
    equity: 199.999999995,
    riskPercent: 0.1,
    stopDistancePrice: 1,
    priceValuePerLot: 1,
    minVolume: 0.1,
    maxVolume: 10,
    volumeStep: 0.1
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.ok(result.volume <= result.rawVolume);
    assert.ok(result.volume * 1 <= result.riskBudget);
  }
});


test('reports net average and largest wins/losses plus consecutive outcome streaks', () => {
  const result = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [
      { exitTime: 1, grossPnl: 10, spreadCost: 0, commissionCost: 0, slippageCost: 0 },
      { exitTime: 2, grossPnl: 20, spreadCost: 0, commissionCost: 0, slippageCost: 0 },
      { exitTime: 3, grossPnl: -5, spreadCost: 0, commissionCost: 0, slippageCost: 0 },
      { exitTime: 4, grossPnl: -6, spreadCost: 0, commissionCost: 0, slippageCost: 0 },
      { exitTime: 5, grossPnl: -2, spreadCost: 0, commissionCost: 0, slippageCost: 0 },
      { exitTime: 6, grossPnl: 7, spreadCost: 0, commissionCost: 0, slippageCost: 0 },
      { exitTime: 7, grossPnl: 0, spreadCost: 0, commissionCost: 0, slippageCost: 0 }
    ]
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.averageWin, 37 / 3);
    assert.equal(result.averageLoss, 13 / 3);
    assert.equal(result.largestWin, 20);
    assert.equal(result.largestLoss, 6);
    assert.equal(result.maxConsecutiveWins, 2);
    assert.equal(result.maxConsecutiveLosses, 3);
  }
});

test('returns null averages and largest outcomes when no winning or losing trades exist', () => {
  const result = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [{ exitTime: 1, grossPnl: 0, spreadCost: 0, commissionCost: 0, slippageCost: 0 }]
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.averageWin, null);
    assert.equal(result.averageLoss, null);
    assert.equal(result.largestWin, null);
    assert.equal(result.largestLoss, null);
    assert.equal(result.maxConsecutiveWins, 0);
    assert.equal(result.maxConsecutiveLosses, 0);
  }
});


test('anchors broker volume steps at zero when minimum volume is not a step multiple', () => {
  const result = calculateConservativeVolume({
    equity: 100, riskPercent: 1, stopDistancePrice: 1,
    priceValuePerLot: 1 / 0.035,
    minVolume: 0.015, maxVolume: 1, volumeStep: 0.01
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.volume, 0.03);
    assert.ok(Math.abs(result.volume / 0.01 - Math.round(result.volume / 0.01)) < 1e-9);
    assert.ok(result.volume >= 0.015);
    assert.ok(result.volume <= result.rawVolume);
  }
});
