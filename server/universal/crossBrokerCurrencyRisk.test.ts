import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCrossBrokerCurrencyRiskConcentration } from './crossBrokerCurrencyRisk.ts';

const nowMs = Date.parse('2027-01-03T12:00:00.000Z');
const mt5 = {
  provider: 'MT5' as const, ownerUserId: 'owner-1', portfolioRef: 'portfolio-main',
  accountId: 'mt5-account', accountCurrency: 'USD', capturedAtUtc: '2027-01-03T11:59:58.000Z',
  exposures: [
    { kind: 'POSITION', id: '101', symbol: 'EURUSD', side: 'BUY', riskAtStop: 100 },
    { kind: 'ORDER', id: '102', symbol: 'GBPUSD', side: 'SELL', riskAtStop: 50 }
  ]
};
const ctrader = {
  provider: 'CTRADER' as const, ownerUserId: 'owner-1', portfolioRef: 'portfolio-main',
  accountId: 'ctrader-account', accountCurrency: 'USD', capturedAtUtc: '2027-01-03T11:59:59.000Z',
  exposures: [
    { kind: 'POSITION', id: '201', symbol: 'USDJPY', side: 2, riskAtStop: 75 },
    { kind: 'ORDER', id: '202', symbol: 'EURUSD', side: 1, riskAtStop: 25 }
  ]
};

test('combines fresh MT5 and cTrader currency-leg risk in one deposit currency', () => {
  const result = assessCrossBrokerCurrencyRiskConcentration({ left: mt5, right: ctrader, nowMs });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.exposureCount, 4);
    assert.deepEqual(result.providerExposureCounts, { MT5: 2, CTRADER: 2 });
    const usd = result.currencies.find((row) => row.currency === 'USD');
    assert.deepEqual(usd, {
      currency: 'USD', grossStopRisk: 250, exposureCount: 4,
      buyRisk: 150, sellRisk: 100, mt5Risk: 150, ctraderRisk: 100
    });
    assert.equal(result.nettingApplied, false);
    assert.equal(result.executionEnabled, false);
  }
});

test('counts similar positions on separate brokers as distinct broker liabilities', () => {
  const result = assessCrossBrokerCurrencyRiskConcentration({
    left: { ...mt5, exposures: [{ kind: 'POSITION', id: '101', symbol: 'EURUSD', side: 'BUY', riskAtStop: 100 }] },
    right: { ...ctrader, exposures: [{ kind: 'POSITION', id: '101', symbol: 'EURUSD', side: 'BUY', riskAtStop: 100 }] },
    nowMs
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.exposureCount, 2);
});

test('fails closed for mismatched owner, portfolio or deposit currency', () => {
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({ left: mt5, right: { ...ctrader, ownerUserId: 'other' }, nowMs }).ready, false);
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({ left: mt5, right: { ...ctrader, portfolioRef: 'other' }, nowMs }).ready, false);
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({ left: mt5, right: { ...ctrader, accountCurrency: 'EUR' }, nowMs }).ready, false);
});

test('fails closed for stale, future or skewed broker snapshots', () => {
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({ left: { ...mt5, capturedAtUtc: '2027-01-03T11:59:00.000Z' }, right: ctrader, nowMs }).ready, false);
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({ left: { ...mt5, capturedAtUtc: '2027-01-03T12:00:01.000Z' }, right: ctrader, nowMs }).ready, false);
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({ left: mt5, right: { ...ctrader, capturedAtUtc: '2027-01-03T11:59:40.000Z' }, nowMs }).ready, false);
});

test('rejects duplicate or malformed source-scoped exposure identities', () => {
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({
    left: { ...mt5, exposures: [mt5.exposures[0], mt5.exposures[0]] }, right: ctrader, nowMs
  }).ready, false);
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({
    left: { ...mt5, exposures: [{ kind: 'POSITION', id: '1', symbol: 'EUR/USD', side: 'BUY', riskAtStop: 10 }] },
    right: ctrader, nowMs
  }).ready, false);
  assert.equal(assessCrossBrokerCurrencyRiskConcentration({
    left: { ...mt5, exposures: [{ kind: 'POSITION', id: '1', symbol: 'EURUSD', side: 'BUY', riskAtStop: 0 }] },
    right: ctrader, nowMs
  }).ready, false);
});
