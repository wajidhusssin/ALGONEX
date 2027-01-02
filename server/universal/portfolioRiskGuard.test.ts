import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPortfolioRiskGuard } from './portfolioRiskGuard.ts';

const valid = {
  equity: 10000,
  openPositions: [{ symbol: 'EURUSD', riskAmount: 50 }],
  proposedPosition: { symbol: 'GBPUSD', riskAmount: 40 },
  maxPortfolioRiskPercent: 1,
  maxSymbolRiskPercent: 0.6,
  dailyLossPercent: 0.5,
  dailyLossLimitPercent: 3,
  drawdownPercent: 1,
  maxDrawdownPercent: 10,
  maxOpenPositions: 3,
  marketDataAgeMs: 1000,
  maxMarketDataAgeMs: 5000
};

test('allows a proposal inside aggregate, symbol, loss, drawdown and position limits', () => {
  const result = assessPortfolioRiskGuard(valid);
  assert.equal(result.ready, true);
  assert.equal(result.allowed, true);
  assert.equal(result.executionEnabled, false);
  if (result.ready) {
    assert.equal(result.metrics?.totalRiskPercent, 0.9);
    assert.equal(result.metrics?.symbolRiskPercent, 0.4);
  }
});

test('blocks aggregate portfolio risk even when the proposed trade is individually small', () => {
  const result = assessPortfolioRiskGuard({
    ...valid,
    openPositions: [{ symbol: 'EURUSD', riskAmount: 60 }, { symbol: 'USDJPY', riskAmount: 30 }],
    proposedPosition: { symbol: 'GBPUSD', riskAmount: 20 }
  });
  assert.equal(result.allowed, false);
  if (result.ready) assert.ok(result.reasons.includes('MAX_PORTFOLIO_RISK'));
});

test('blocks concentration in the same normalized symbol', () => {
  const result = assessPortfolioRiskGuard({
    ...valid,
    openPositions: [{ symbol: ' eurusd ', riskAmount: 40 }],
    proposedPosition: { symbol: 'EURUSD', riskAmount: 30 }
  });
  assert.equal(result.allowed, false);
  if (result.ready) assert.ok(result.reasons.includes('MAX_SYMBOL_RISK'));
});

test('blocks daily loss and maximum drawdown circuit breakers at their thresholds', () => {
  const result = assessPortfolioRiskGuard({
    ...valid, dailyLossPercent: 3, drawdownPercent: 10
  });
  assert.equal(result.allowed, false);
  if (result.ready) {
    assert.ok(result.reasons.includes('DAILY_LOSS_LIMIT_REACHED'));
    assert.ok(result.reasons.includes('MAX_DRAWDOWN_REACHED'));
  }
});

test('blocks stale market data and position-count overflow', () => {
  const stale = assessPortfolioRiskGuard({ ...valid, marketDataAgeMs: 5001 });
  assert.equal(stale.allowed, false);
  if (stale.ready) assert.ok(stale.reasons.includes('STALE_MARKET_DATA'));

  const full = assessPortfolioRiskGuard({
    ...valid,
    openPositions: [{ symbol: 'EURUSD', riskAmount: 20 }, { symbol: 'USDJPY', riskAmount: 20 }, { symbol: 'AUDUSD', riskAmount: 20 }]
  });
  assert.equal(full.allowed, false);
  if (full.ready) assert.ok(full.reasons.includes('MAX_OPEN_POSITIONS'));
});

test('fails closed on malformed objects, invalid risk values, and unsafe limits', () => {
  assert.equal(assessPortfolioRiskGuard(null).allowed, false);
  assert.equal(assessPortfolioRiskGuard({ ...valid, openPositions: [null] }).allowed, false);
  assert.equal(assessPortfolioRiskGuard({ ...valid, proposedPosition: { symbol: 'EUR/USD', riskAmount: 10 } }).allowed, false);
  assert.equal(assessPortfolioRiskGuard({ ...valid, equity: Infinity }).allowed, false);
  assert.equal(assessPortfolioRiskGuard({ ...valid, maxOpenPositions: 1.5 }).allowed, false);
  assert.equal(assessPortfolioRiskGuard({ ...valid, marketDataAgeMs: -1 }).allowed, false);
});

test('blocks numeric overflow rather than returning an unsafe approval', () => {
  const result = assessPortfolioRiskGuard({
    ...valid,
    openPositions: [{ symbol: 'EURUSD', riskAmount: Number.MAX_VALUE }],
    proposedPosition: { symbol: 'GBPUSD', riskAmount: Number.MAX_VALUE }
  });
  assert.equal(result.allowed, false);
  assert.ok(result.reasons.includes('RISK_TOTAL_OVERFLOW'));
});
