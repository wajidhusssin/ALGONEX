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

test('does not invent profit factor when no losses exist', () => {
  const result = calculateBacktestPerformance({
    initialCapital: 1000,
    trades: [{ exitTime: 1, grossPnl: 10, spreadCost: 0, commissionCost: 0, slippageCost: 0 }]
  });
  assert.equal(result.ready && result.profitFactor, null);
});
