import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCrossBrokerPortfolioReadiness } from './crossBrokerPortfolioReadiness.ts';

test('combined readiness requires both broker preflights and coherent cross-broker inventory', () => {
  const result = assessCrossBrokerPortfolioReadiness({
    combinedRisk: { ready: true }, mt5RiskReady: true, ctraderRiskReady: true
  });
  assert.equal(result.ready, true);
  assert.equal(result.executionEnabled, false);
  assert.equal(result.tradingEnabled, false);
});

test('missing, stale or incomplete evidence blocks readiness even when the other broker is ready', () => {
  assert.equal(assessCrossBrokerPortfolioReadiness({
    combinedRisk: { ready: true }, mt5RiskReady: false, ctraderRiskReady: true
  }).ready, false);
  assert.equal(assessCrossBrokerPortfolioReadiness({
    combinedRisk: { ready: false, reason: 'Snapshots are stale.' }, mt5RiskReady: true, ctraderRiskReady: true
  }).ready, false);
  assert.equal(assessCrossBrokerPortfolioReadiness({
    combinedRisk: null, mt5RiskReady: true, ctraderRiskReady: true
  }).ready, false);
});

test('readiness contract never authorizes trading, workers, scheduling or backtesting', () => {
  const result = assessCrossBrokerPortfolioReadiness({
    combinedRisk: { ready: true }, mt5RiskReady: true, ctraderRiskReady: true
  });
  assert.equal(result.tradingReady, false);
  assert.equal(result.brokerWritesEnabled, false);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.schedulerEnabled, false);
  assert.equal(result.backtestingEnabled, false);
});
