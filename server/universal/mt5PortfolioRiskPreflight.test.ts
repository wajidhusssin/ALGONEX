import test from 'node:test';
import assert from 'node:assert/strict';
import { assessMt5CurrencyRiskConcentration, assessMt5PortfolioRiskPreflight } from './mt5PortfolioRiskPreflight.ts';
const now = Date.parse('2027-01-02T12:00:00.000Z');
const recent = '2027-01-02T11:59:30.000Z';
const recentTick = '2027-01-02T11:59:55.000Z';
const account = { userId: 'owner-1', accountId: 'acct-1', terminalId: 'term-1', source: 'MT5_AUTHENTICATED', currency: 'USD', equity: 10000, updatedAtUtc: recent };
const settings = { riskMode: 'MANUAL', manualRiskPerTradePercent: 0.5, maxRiskPerTradePercent: 1, dailyLossLimitPercent: 2, maxDrawdownPercent: 5, maxOpenPositions: 3, executionTimeframe: 'M15', takeProfitMode: 'AUTO', autoRiskRewardRatio: 2, manualStopLossPips: 20, manualTakeProfitPips: null };
const symbol = { userId: 'owner-1', accountId: 'acct-1', terminalId: 'term-1', source: 'MT5_AUTHENTICATED', symbol: 'EURUSD', updatedAtUtc: recent, tickTimeUtc: recentTick, bid: 1.0999, ask: 1.1001, tickSize: 0.0001, tickValue: 10 };
const capitalCoherence = { ready: true, reason: 'Live and durable capital agree.', balanceDriftPercent: 0, equityDriftPercent: 0 };
const base = { ownerUserId: 'owner-1', account, strategyRiskSettings: settings, positions: [], orders: [], symbols: [symbol], capitalCoherence, nowMs: now };
const position = { userId: 'owner-1', accountId: 'acct-1', terminalId: 'term-1', ticket: '1', symbol: 'EURUSD', side: 'BUY', volume: 0.1, openPrice: 1.1, stopLoss: 1.09, currentPrice: 1.1, updatedAtUtc: recent };
const order = { userId: 'owner-1', accountId: 'acct-1', terminalId: 'term-1', ticket: '2', symbol: 'EURUSD', orderType: 'SELL_LIMIT', volume: 0.1, openPrice: 1.11, stopLoss: 1.12, state: 'PENDING', updatedAtUtc: recent };
test('aggregates MT5 stop risk across shared Forex currency legs without netting', () => {
  const result = assessMt5CurrencyRiskConcentration({ exposures: [
    { kind: 'POSITION', id: '1', symbol: 'EURUSD', side: 'BUY', riskAtStop: 100 },
    { kind: 'ORDER', id: '2', symbol: 'GBPUSD', side: 'BUY', riskAtStop: 75 },
    { kind: 'POSITION', id: '3', symbol: 'USDJPY', side: 'SELL', riskAtStop: 50 }
  ] });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.exposureCount, 3);
    assert.equal(result.currencyCount, 4);
    assert.deepEqual(result.currencies.find((row) => row.currency === 'USD'),
      { currency: 'USD', grossStopRisk: 225, exposureCount: 3, buyRisk: 50, sellRisk: 175 });
    assert.equal(result.nettingApplied, false);
  }
});

test('blocks invalid and duplicate MT5 currency-risk evidence', () => {
  assert.equal(assessMt5CurrencyRiskConcentration({ exposures: [
    { kind: 'POSITION', id: '1', symbol: 'EURUSD', side: 'BUY', riskAtStop: 10 },
    { kind: 'POSITION', id: '1', symbol: 'GBPUSD', side: 'SELL', riskAtStop: 10 }
  ] }).ready, false);
  assert.equal(assessMt5CurrencyRiskConcentration({ exposures: [
    { kind: 'ORDER', id: '2', symbol: 'EUR/USD', side: 'BUY', riskAtStop: 10 }
  ] }).ready, false);
  assert.equal(assessMt5CurrencyRiskConcentration({ exposures: [
    { kind: 'ORDER', id: '3', symbol: 'EURUSD', side: 'BUY', riskAtStop: 0 }
  ] }).ready, false);
});

test('includes open positions and pending orders in MT5 currency concentration output', () => {
  const result = assessMt5PortfolioRiskPreflight({ ...base, positions: [position], orders: [order] });
  assert.equal(result.currencyRiskConcentration.ready, true);
  assert.equal(result.currencyRiskExposures.length, 2);
  assert.deepEqual(result.currencyRiskExposures.map((item) => item.kind), ['POSITION', 'ORDER']);
  if (result.currencyRiskConcentration.ready) {
    const eur = result.currencyRiskConcentration.currencies.find((row) => row.currency === 'EUR');
    const usd = result.currencyRiskConcentration.currencies.find((row) => row.currency === 'USD');
    assert.equal(eur?.grossStopRisk, 200);
    assert.equal(usd?.grossStopRisk, 200);
    assert.equal(usd?.buyRisk, 100);
    assert.equal(usd?.sellRisk, 100);
  }
});

test('calculates existing and proposed risk under the immutable combined ceiling', () => {
  const result = assessMt5PortfolioRiskPreflight({ ...base, positions: [position] });
  assert.equal(result.exposureKnown, true);
  assert.equal(result.existingRiskPercent, 1);
  assert.equal(result.proposedRiskPercent, 0.5);
  assert.equal(result.projectedCombinedRiskPercent, 1.5);
  assert.equal(result.checks.withinCombinedRiskCeiling, true);
  assert.equal(result.portfolioRiskReady, false);
  assert.equal(result.executionEnabled, false);
});
test('blocks a combined risk budget above the immutable 2 percent ceiling', () => {
  const result = assessMt5PortfolioRiskPreflight({ ...base, positions: [position, { ...position, ticket: '3' }] });
  assert.equal(result.checks.withinCombinedRiskCeiling, false);
  assert.ok(result.blockers.some(x => x.includes('immutable 2%')));
});
test('blocks missing stop loss or missing authenticated valuation metadata', () => {
  assert.equal(assessMt5PortfolioRiskPreflight({ ...base, positions: [{ ...position, stopLoss: 0 }] }).checks.existingPositionsRiskKnown, false);
  assert.equal(assessMt5PortfolioRiskPreflight({ ...base, positions: [position], symbols: [] }).checks.existingPositionsRiskKnown, false);
});

test('blocks an open position whose current market price has crossed its stop', () => {
  const breachedBuy = assessMt5PortfolioRiskPreflight({
    ...base, positions: [{ ...position, currentPrice: 1.085 }]
  });
  assert.equal(breachedBuy.checks.existingPositionsRiskKnown, false);
  assert.equal(breachedBuy.exposureKnown, false);
  assert.equal(breachedBuy.portfolioRiskReady, false);
  assert.ok(breachedBuy.blockers.some(message => message.includes('Existing position stop risk is unknown')));

  const breachedSell = assessMt5PortfolioRiskPreflight({
    ...base, positions: [{ ...position, side: 'SELL', openPrice: 1.1, stopLoss: 1.11, currentPrice: 1.12 }]
  });
  assert.equal(breachedSell.checks.existingPositionsRiskKnown, false);
  assert.equal(breachedSell.portfolioRiskReady, false);
});

test('blocks an open position when its current market price is missing or invalid', () => {
  assert.equal(assessMt5PortfolioRiskPreflight({
    ...base, positions: [{ ...position, currentPrice: 0 }]
  }).checks.existingPositionsRiskKnown, false);
  const { currentPrice: _ignored, ...withoutPrice } = position;
  assert.equal(assessMt5PortfolioRiskPreflight({
    ...base, positions: [withoutPrice]
  }).checks.existingPositionsRiskKnown, false);
});
test('requires a fresh broker market tick even when symbol metadata was recently synchronized', () => {
  const staleTick = assessMt5PortfolioRiskPreflight({
    ...base, positions: [position], symbols: [{ ...symbol, tickTimeUtc: '2027-01-02T11:59:44.999Z' }]
  });
  assert.equal(staleTick.checks.existingPositionsRiskKnown, false);
  assert.equal(staleTick.checks.portfolioValuationTicksFresh, false);
  assert.equal(staleTick.portfolioRiskReady, false);

  const freshTick = assessMt5PortfolioRiskPreflight({ ...base, positions: [position] });
  assert.equal(freshTick.checks.existingPositionsRiskKnown, true);
  assert.equal(freshTick.checks.portfolioValuationTicksFresh, true);
});

test('rejects missing, future-dated or invalid bid/ask valuation ticks', () => {
  const missing = assessMt5PortfolioRiskPreflight({
    ...base, positions: [position], symbols: [{ ...symbol, tickTimeUtc: undefined }]
  });
  assert.equal(missing.checks.existingPositionsRiskKnown, false);

  const future = assessMt5PortfolioRiskPreflight({
    ...base, orders: [order], symbols: [{ ...symbol, tickTimeUtc: '2027-01-02T12:00:01.000Z' }]
  });
  assert.equal(future.checks.pendingOrdersRiskKnown, false);

  const invalidMarket = assessMt5PortfolioRiskPreflight({
    ...base, positions: [position], symbols: [{ ...symbol, ask: 0 }]
  });
  assert.equal(invalidMarket.checks.existingPositionsRiskKnown, false);
});

test('validates pending-order risk and stop direction', () => {
  assert.equal(assessMt5PortfolioRiskPreflight({ ...base, orders: [order] }).checks.pendingOrdersRiskKnown, true);
  assert.equal(assessMt5PortfolioRiskPreflight({ ...base, orders: [{ ...order, stopLoss: 1.1 }] }).checks.pendingOrdersRiskKnown, false);
});
test('fails closed for cross-owner, stale or invalid account capital', () => {
  assert.equal(assessMt5PortfolioRiskPreflight({ ...base, account: { ...account, userId: 'other' } }).checks.accountCapitalFresh, false);
  assert.equal(assessMt5PortfolioRiskPreflight({ ...base, account: { ...account, updatedAtUtc: '2027-01-02T11:00:00.000Z' } }).checks.accountCapitalFresh, false);
});
test('rejects future-dated account, position, pending-order and symbol evidence', () => {
  const future = '2027-01-02T12:00:01.000Z';
  assert.equal(assessMt5PortfolioRiskPreflight({
    ...base, account: { ...account, updatedAtUtc: future }
  }).checks.accountCapitalFresh, false);

  assert.equal(assessMt5PortfolioRiskPreflight({
    ...base, positions: [{ ...position, updatedAtUtc: future }]
  }).checks.existingPositionsRiskKnown, false);

  assert.equal(assessMt5PortfolioRiskPreflight({
    ...base, orders: [{ ...order, updatedAtUtc: future }]
  }).checks.pendingOrdersRiskKnown, false);

  assert.equal(assessMt5PortfolioRiskPreflight({
    ...base, positions: [position], symbols: [{ ...symbol, updatedAtUtc: future }]
  }).checks.existingPositionsRiskKnown, false);
});

test('enforces strategy open-position cap and blocks unknown risk settings', () => {
  assert.equal(assessMt5PortfolioRiskPreflight({ ...base, positions: [position, { ...position, ticket: '3' }, { ...position, ticket: '4' }] }).checks.positionCountWithinLimit, false);
  assert.equal(assessMt5PortfolioRiskPreflight({ ...base, strategyRiskSettings: null }).checks.strategyRiskSettingsValid, false);
});
test('daily loss and drawdown remain blocked without complete ledgers', () => {
  const result = assessMt5PortfolioRiskPreflight(base);
  assert.equal(result.checks.dailyLossLimitVerified, false);
  assert.equal(result.checks.maxDrawdownVerified, false);
  assert.equal(result.portfolioRiskReady, false);
  assert.equal(result.tradingReady, false);
});

test('daily loss and drawdown gates pass only with verified continuous equity history', () => {
 const equityHistory = {
  dailyLossVerified: true, maxDrawdownVerified: true, dailyLossPercent: 1.25,
  observedMaxDrawdownPercent: 3, snapshotCount: 100, maxObservedGapMs: 60000, blockers: []
 };
 const result = assessMt5PortfolioRiskPreflight({ ...base, equityHistory });
 assert.equal(result.checks.dailyLossLimitVerified, true);
 assert.equal(result.checks.maxDrawdownVerified, true);
 assert.equal(result.dailyLossPercent, 1.25);
 assert.equal(result.observedMaxDrawdownPercent, 3);
 assert.equal(result.portfolioRiskReady, true);
});
test('blocks daily loss and drawdown when configured limits are exceeded', () => {
 const equityHistory = {
  dailyLossVerified: true, maxDrawdownVerified: true, dailyLossPercent: 2.5,
  observedMaxDrawdownPercent: 6, snapshotCount: 100, maxObservedGapMs: 60000, blockers: []
 };
 const result = assessMt5PortfolioRiskPreflight({ ...base, equityHistory });
 assert.equal(result.checks.dailyLossLimitVerified, false);
 assert.equal(result.checks.maxDrawdownVerified, false);
 assert.equal(result.portfolioRiskReady, false);
});

test('blocks readiness when live and durable MT5 capital is missing or divergent', () => {
 const missing = assessMt5PortfolioRiskPreflight({ ...base, capitalCoherence: null });
 assert.equal(missing.checks.accountCapitalCoherent, false);
 assert.equal(missing.portfolioRiskReady, false);
 assert.ok(missing.blockers.some((reason) => reason.includes('prior durable sample')));
 const divergent = assessMt5PortfolioRiskPreflight({ ...base, capitalCoherence: { ...capitalCoherence, ready: false, reason: 'MT5 equity drift exceeds tolerance.' } });
 assert.equal(divergent.checks.accountCapitalCoherent, false);
 assert.equal(divergent.portfolioRiskReady, false);
 assert.ok(divergent.blockers.includes('MT5 equity drift exceeds tolerance.'));
});
