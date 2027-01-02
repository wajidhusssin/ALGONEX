import assert from 'node:assert/strict';
import test from 'node:test';
import { assessCTraderCurrencyRiskConcentration, calculateCTraderForexPositionSize, calculateCTraderSizingCapital } from './ctraderAccountRisk.ts';

test('aggregates gross stop-risk concentration across shared Forex currency legs without netting', () => {
  const result = assessCTraderCurrencyRiskConcentration({ exposures: [
    { id: '1', symbol: 'EURUSD', tradeSide: 'BUY', riskAtStop: 100 },
    { id: '2', symbol: 'GBPUSD', tradeSide: 'BUY', riskAtStop: 75 },
    { id: '3', symbol: 'USDJPY', tradeSide: 'SELL', riskAtStop: 50 }
  ] });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.exposureCount, 3);
    assert.equal(result.currencyCount, 4);
    const usd = result.currencies.find((row) => row.currency === 'USD');
    assert.deepEqual(usd, { currency: 'USD', grossStopRisk: 225, exposureCount: 3, buyRisk: 50, sellRisk: 175 });
    assert.equal(result.nettingApplied, false);
  }
});

test('keeps position and pending-order ID namespaces separate and accepts broker symbol suffixes', () => {
  const result = assessCTraderCurrencyRiskConcentration({ exposures: [
    { kind: 'POSITION', id: '9', symbol: 'EURUSD.raw', tradeSide: 1, riskAtStop: 20 },
    { kind: 'ORDER', id: '9', symbol: 'GBPUSD.pro', tradeSide: 2, riskAtStop: 30 }
  ] });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.exposureCount, 2);
});

test('blocks malformed and duplicate currency-risk exposure evidence', () => {
  assert.equal(assessCTraderCurrencyRiskConcentration({ exposures: [{ id: '1', symbol: 'EURUSD', tradeSide: 'BUY', riskAtStop: 10 }, { id: '1', symbol: 'GBPUSD', tradeSide: 'SELL', riskAtStop: 10 }] }).ready, false);
  assert.equal(assessCTraderCurrencyRiskConcentration({ exposures: [{ id: '2', symbol: 'EUR/USD', tradeSide: 'BUY', riskAtStop: 10 }] }).ready, false);
  assert.equal(assessCTraderCurrencyRiskConcentration({ exposures: [{ id: '3', symbol: 'EURUSD', tradeSide: 'BUY', riskAtStop: 0 }] }).ready, false);
  assert.equal(assessCTraderCurrencyRiskConcentration({ exposures: 'not-an-array' }).ready, false);
});

test('derives conservative sizing capital from broker balance and net unrealized PnL', () => {
  const result = calculateCTraderSizingCapital({
    balance: '1000000', balanceMoneyDigits: 2,
    positionUnrealizedPnL: [{ positionId: '1', netUnrealizedPnL: '-25000' }],
    pnlMoneyDigits: 2, accountCurrency: 'USD', capturedAt: 1_800_000_000_000
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.balance, 10_000);
    assert.equal(result.netUnrealizedPnL, -250);
    assert.equal(result.derivedEquity, 9_750);
    assert.equal(result.sizingCapital, 9_750);
    assert.equal(result.openPositionCount, 1);
    assert.deepEqual(result.openPositionIds, ['1']);
  }
});

test('does not increase sizing capital from floating profit and supports no open positions', () => {
  const profit = calculateCTraderSizingCapital({
    balance: '1000000', balanceMoneyDigits: 2,
    positionUnrealizedPnL: [{ positionId: '2', netUnrealizedPnL: '50000' }],
    pnlMoneyDigits: 2, accountCurrency: 'USD', capturedAt: 1_800_000_000_000
  });
  assert.equal(profit.ready, true);
  if (profit.ready) {
    assert.equal(profit.derivedEquity, 10_500);
    assert.equal(profit.sizingCapital, 10_000);
  }
  const flat = calculateCTraderSizingCapital({
    balance: 1000000, balanceMoneyDigits: 2, positionUnrealizedPnL: [],
    pnlMoneyDigits: 2, accountCurrency: 'USD', capturedAt: 1_800_000_000_000
  });
  assert.equal(flat.ready, true);
  if (flat.ready) {
    assert.equal(flat.sizingCapital, 10_000);
    assert.equal(flat.openPositionCount, 0);
    assert.deepEqual(flat.openPositionIds, []);
  }
});

test('blocks malformed money precision, PnL rows, duplicate positions and unsafe values', () => {
  const base = {
    balance: '1000000', balanceMoneyDigits: 2, positionUnrealizedPnL: [],
    pnlMoneyDigits: 2, accountCurrency: 'USD', capturedAt: 1_800_000_000_000
  };
  assert.equal(calculateCTraderSizingCapital({ ...base, balanceMoneyDigits: undefined }).ready, false);
  assert.equal(calculateCTraderSizingCapital({ ...base, pnlMoneyDigits: 99 }).ready, false);
  assert.equal(calculateCTraderSizingCapital({ ...base, positionUnrealizedPnL: null }).ready, false);
  assert.equal(calculateCTraderSizingCapital({ ...base, positionUnrealizedPnL: [{ positionId: '1', netUnrealizedPnL: 1 }, { positionId: '1', netUnrealizedPnL: 2 }] }).ready, false);
  assert.equal(calculateCTraderSizingCapital({ ...base, balance: '9007199254740993' }).ready, false);
});

test('calculates lot size within two-percent risk cap and broker volume steps', () => {
  const result = calculateCTraderForexPositionSize({
    sizingCapital: 10_000, accountCurrency: 'USD', riskPercent: 1,
    stopLossPips: 20, pipValuePerLot: 10, minLots: 0.01, maxLots: 100, stepLots: 0.01
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.volumeLots, 0.5);
    assert.equal(result.riskBudget, 100);
    assert.equal(result.estimatedRisk, 100);
  }
});

test('blocks sizes below broker minimum, above risk cap or with invalid inputs', () => {
  const base = {
    sizingCapital: 10_000, accountCurrency: 'USD', riskPercent: 1,
    stopLossPips: 20, pipValuePerLot: 10, minLots: 0.01, maxLots: 100, stepLots: 0.01
  };
  assert.equal(calculateCTraderForexPositionSize({ ...base, riskPercent: 2.01 }).ready, false);
  assert.equal(calculateCTraderForexPositionSize({ ...base, sizingCapital: 1 }).ready, false);
  assert.equal(calculateCTraderForexPositionSize({ ...base, minLots: 2 }).ready, false);
});


test('blocks non-positive derived equity and unsafe numeric position IDs', () => {
  const base = {
    balance: '10000', balanceMoneyDigits: 2,
    positionUnrealizedPnL: [{ positionId: '1', netUnrealizedPnL: '-20000' }],
    pnlMoneyDigits: 2, accountCurrency: 'USD', capturedAt: 1_800_000_000_000
  };
  assert.equal(calculateCTraderSizingCapital(base).ready, false);
  assert.equal(calculateCTraderSizingCapital({
    ...base, balance: '1000000',
    positionUnrealizedPnL: [{ positionId: Number.MAX_SAFE_INTEGER + 1, netUnrealizedPnL: 0 }]
  }).ready, false);
  assert.equal(calculateCTraderSizingCapital({
    ...base, balance: '1000000',
    positionUnrealizedPnL: [{ positionId: '01', netUnrealizedPnL: 0 }, { positionId: '1', netUnrealizedPnL: 0 }]
  }).ready, false);
});


import { assessCTraderOpenSlotCapacity } from './ctraderAccountRisk.ts';

test('reserves broker position slots for both open positions and pending entries', () => {
  const available = assessCTraderOpenSlotCapacity({ openPositionCount: 2, pendingOrderCount: 1, maxOpenPositions: 5 });
  assert.equal(available.ready, true);
  assert.equal(available.exposureCount, 3);
  assert.equal(available.remainingSlots, 2);
  const full = assessCTraderOpenSlotCapacity({ openPositionCount: 2, pendingOrderCount: 3, maxOpenPositions: 5 });
  assert.equal(full.ready, false);
  assert.equal(full.exposureCount, 5);
  assert.equal(full.remainingSlots, 0);
});

test('blocks invalid or unsafe broker position slot counts', () => {
  assert.equal(assessCTraderOpenSlotCapacity({ openPositionCount: -1, pendingOrderCount: 0, maxOpenPositions: 5 }).ready, false);
  assert.equal(assessCTraderOpenSlotCapacity({ openPositionCount: 1, pendingOrderCount: null, maxOpenPositions: 5 }).ready, false);
  assert.equal(assessCTraderOpenSlotCapacity({ openPositionCount: 1.5, pendingOrderCount: 0, maxOpenPositions: 5 }).ready, false);
  assert.equal(assessCTraderOpenSlotCapacity({ openPositionCount: 1, pendingOrderCount: 0, maxOpenPositions: 101 }).ready, false);
});

import { assessCTraderPortfolioRiskCapacity } from './ctraderAccountRisk.ts';

test('reserves existing verified stop risk before approving proposed portfolio risk', () => {
  const result = assessCTraderPortfolioRiskCapacity({
    sizingCapital: 10000, accountCurrency: 'USD', maxPortfolioRiskPercent: 3,
    proposedPositionRisk: 100,
    existingPositions: [
      { positionId: '1', riskAtStop: 100, accountCurrency: 'USD', stopLossVerified: true, metadataVerified: true },
      { positionId: '2', riskAtStop: 50, accountCurrency: 'USD', stopLossVerified: true, metadataVerified: true }
    ]
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.totalExistingRisk, 150);
    assert.equal(result.totalAfterProposal, 250);
    assert.equal(result.portfolioRiskBudget, 300);
    assert.equal(result.remainingRiskCapacity, 150);
  }
});

test('includes independently verified pending-order risk in portfolio capacity', () => {
  const result = assessCTraderPortfolioRiskCapacity({
    sizingCapital: 10000, accountCurrency: 'USD', maxPortfolioRiskPercent: 3,
    proposedPositionRisk: 100,
    existingPositions: [{ positionId: '1', riskAtStop: 100, accountCurrency: 'USD', stopLossVerified: true, metadataVerified: true }],
    pendingOrders: [{ orderId: '90', riskAtStop: 50, accountCurrency: 'USD', stopLossVerified: true, metadataVerified: true }]
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.totalExistingRisk, 150);
    assert.equal(result.totalPendingOrderRisk, 50);
    assert.equal(result.pendingOrderCount, 1);
    assert.equal(result.totalAfterProposal, 250);
  }
});

test('blocks portfolio capacity for unknown, duplicate or wrong-currency pending-order risk', () => {
  const base = {
    sizingCapital: 10000, accountCurrency: 'USD', maxPortfolioRiskPercent: 3,
    proposedPositionRisk: 100, existingPositions: [],
    pendingOrders: [{ orderId: '90', riskAtStop: 50, accountCurrency: 'USD', stopLossVerified: true, metadataVerified: true }]
  };
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, pendingOrders: null }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, pendingOrders: [base.pendingOrders[0], base.pendingOrders[0]] }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, pendingOrders: [{ ...base.pendingOrders[0], accountCurrency: 'EUR' }] }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, pendingOrders: [{ ...base.pendingOrders[0], stopLossVerified: false }] }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, pendingOrders: [{ ...base.pendingOrders[0], riskAtStop: 0 }] }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, pendingOrders: [{ ...base.pendingOrders[0], orderId: '01' }, { ...base.pendingOrders[0], orderId: '1' }] }).ready, false);
});

test('blocks new risk when an open position has no verified stop or valuation', () => {
  const base = {
    sizingCapital: 10000, accountCurrency: 'USD', maxPortfolioRiskPercent: 3,
    proposedPositionRisk: 100,
    existingPositions: [{ positionId: '1', riskAtStop: 50, accountCurrency: 'USD', stopLossVerified: false, metadataVerified: true }]
  };
  assert.equal(assessCTraderPortfolioRiskCapacity(base).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, existingPositions: [{ ...base.existingPositions[0], stopLossVerified: true, metadataVerified: false }] }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, existingPositions: [{ ...base.existingPositions[0], stopLossVerified: true, accountCurrency: 'EUR' }] }).ready, false);
});

test('blocks portfolio risk over budget, duplicate IDs and invalid risk values', () => {
  const base = {
    sizingCapital: 10000, accountCurrency: 'USD', maxPortfolioRiskPercent: 2,
    proposedPositionRisk: 150,
    existingPositions: [{ positionId: '1', riskAtStop: 100, accountCurrency: 'USD', stopLossVerified: true, metadataVerified: true }]
  };
  assert.equal(assessCTraderPortfolioRiskCapacity(base).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, existingPositions: [base.existingPositions[0], base.existingPositions[0]] }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, existingPositions: [
    { ...base.existingPositions[0], positionId: '01' },
    { ...base.existingPositions[0], positionId: '1' }
  ] }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, proposedPositionRisk: -1 }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, existingPositions: [{ ...base.existingPositions[0], riskAtStop: 0 }] }).ready, false);
  assert.equal(assessCTraderPortfolioRiskCapacity({ ...base, existingPositions: [{ ...base.existingPositions[0], riskAtStop: -0.01 }] }).ready, false);
});


import { verifyCTraderOpenPositionInventory } from './ctraderAccountRisk.ts';

test('verifies broker reconcile positions match unrealized PnL inventory exactly', () => {
  const result = verifyCTraderOpenPositionInventory({
    reconcilePositions: [{ positionId: '1' }, { positionId: '2' }],
    pnlPositions: [{ positionId: '2' }, { positionId: '1' }],
    pendingOrders: []
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.deepEqual(result.positionIds.sort(), ['1', '2']);
});

test('blocks mismatched or malformed position inventory and malformed pending-order IDs', () => {
  assert.equal(verifyCTraderOpenPositionInventory({
    reconcilePositions: [{ positionId: '1' }],
    pnlPositions: [],
    pendingOrders: []
  }).ready, false);
  const pending = verifyCTraderOpenPositionInventory({
    reconcilePositions: [{ positionId: '1' }],
    pnlPositions: [{ positionId: '1' }],
    pendingOrders: [{ orderId: '8' }]
  });
  assert.equal(pending.ready, true);
  if (pending.ready) {
    assert.equal(pending.pendingOrderCount, 1);
    assert.deepEqual(pending.pendingOrderIds, ['8']);
  }
  assert.equal(verifyCTraderOpenPositionInventory({
    reconcilePositions: [], pnlPositions: [], pendingOrders: [{ orderId: '01' }, { orderId: '1' }]
  }).ready, false);
  assert.equal(verifyCTraderOpenPositionInventory({
    reconcilePositions: [], pnlPositions: [], pendingOrders: [{ orderId: null }]
  }).ready, false);
  assert.equal(verifyCTraderOpenPositionInventory({
    reconcilePositions: [{ positionId: Number.MAX_SAFE_INTEGER + 1 }],
    pnlPositions: [{ positionId: '9007199254740992' }],
    pendingOrders: []
  }).ready, false);
  assert.equal(verifyCTraderOpenPositionInventory({
    reconcilePositions: [{ positionId: '01' }, { positionId: '1' }],
    pnlPositions: [{ positionId: '01' }, { positionId: '1' }],
    pendingOrders: []
  }).ready, false);
});


test('accepts an explicitly empty reconcile and PnL inventory with no pending orders', () => {
  const result = verifyCTraderOpenPositionInventory({
    reconcilePositions: [], pnlPositions: [], pendingOrders: []
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.deepEqual(result.positionIds, []);
    assert.equal(result.pendingOrderCount, 0);
  }
});


import { indexCTraderSymbolsById } from './ctraderAccountRisk.ts';
test('requires unique broker symbol IDs and names before position valuation', () => {
  const valid = indexCTraderSymbolsById([{ symbolId: '1', name: 'EURUSD' }, { symbolId: '2', name: 'GBPUSD' }]);
  assert.equal(valid.ready, true);
  if (valid.ready) assert.equal(valid.symbolsById.size, 2);
  assert.equal(indexCTraderSymbolsById([{ symbolId: '1', name: 'EURUSD' }, { symbolId: '1', name: 'GBPUSD' }]).ready, false);
  assert.equal(indexCTraderSymbolsById([{ symbolId: '1', name: 'EURUSD' }, { symbolId: '2', name: 'EURUSD' }]).ready, false);
  assert.equal(indexCTraderSymbolsById([{ symbolId: '1', name: 'EURUSD' }, { symbolId: '2', name: 'eurusd' }]).ready, false);
  assert.equal(indexCTraderSymbolsById([{ symbolId: '01', name: 'EURUSD' }, { symbolId: '1', name: 'GBPUSD' }]).ready, false);
  assert.equal(indexCTraderSymbolsById([{ symbolId: '', name: 'EURUSD' }]).ready, false);
  assert.equal(indexCTraderSymbolsById([{ symbolId: '1', name: ' ' }]).ready, false);
});

import { normalizeCTraderOpenPositions } from './ctraderAccountRisk.ts';

test('normalizes broker positions without inventing monetary risk', () => {
  const result = normalizeCTraderOpenPositions([{ positionId: '123', price: 1.0845, stopLoss: 1.08, takeProfit: 1.09, tradeData: { symbolId: 44, tradeSide: 'BUY', volume: 100000 } }]);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.positions[0].symbolId, '44');
    assert.equal(result.positions[0].stopLossPresent, true);
    assert.equal(result.positions[0].riskAtStop, null);
    assert.equal(result.positions[0].riskAssessmentReady, false);
  }
});
test('blocks malformed, duplicate and unsupported broker position metadata', () => {
  assert.equal(normalizeCTraderOpenPositions(null).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{}]).ready, false);
  const row = { positionId: '1', price: 1, stopLoss: null, tradeData: { symbolId: 2, tradeSide: 'BUY', volume: 100 } };
  assert.equal(normalizeCTraderOpenPositions([row, row]).ready, false);
  const stringVolume = normalizeCTraderOpenPositions([{ ...row, tradeData: { ...row.tradeData, volume: '100' } }]);
  assert.equal(stringVolume.ready, true);
  if (stringVolume.ready) assert.equal(stringVolume.positions[0].brokerVolumeRaw, 100);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, tradeData: { ...row.tradeData, volume: '9007199254740992' } }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, tradeData: { ...row.tradeData, volume: 0 } }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, stopLoss: -1 }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, positionId: Number.MAX_SAFE_INTEGER + 1 }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, tradeData: { ...row.tradeData, symbolId: Number.MAX_SAFE_INTEGER + 1 } }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, tradeData: { ...row.tradeData, symbolId: 1234567890123 } }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, tradeData: { ...row.tradeData, symbolId: '1234567890123' } }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, positionId: -1 }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, tradeData: { ...row.tradeData, symbolId: -1 } }]).ready, false);
});


test('accepts an explicitly empty reconciliation position inventory', () => {
  const result = normalizeCTraderOpenPositions([]);
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.positions.length, 0);
});


import { calculateCTraderPendingForexOrderRisk } from './ctraderAccountRisk.ts';

const pendingForexOrderInput = {
  orderId: '900', orderType: 'LIMIT', tradeSide: 'BUY', instrumentType: 'FOREX',
  orderPrice: 1.099, stopLoss: 1.098, stopLossTriggerMethod: 1,
  bid: 1.1, ask: 1.1002, quoteCapturedAt: 1_800_000_000_000,
  now: 1_800_000_000_005, volumeCents: 10_000_000, lotSizeCents: 10_000_000,
  pipSize: 0.0001, pipValuePerLot: 10, accountCurrency: 'USD', valuationCurrency: 'USD'
};

test('calculates contingent risk for a verified pending Forex limit order', () => {
  const result = calculateCTraderPendingForexOrderRisk(pendingForexOrderInput);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.orderId, '900');
    assert.equal(result.volumeLots, 1);
    assert.ok(Math.abs(result.stopDistancePips - 10) < 1e-9);
    assert.ok(Math.abs(result.riskAtStop - 100) < 1e-8);
    assert.equal(result.accountCurrency, 'USD');
  }
});

test('supports pending stop orders and both trade directions', () => {
  const buyStop = calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, orderType: 'STOP', tradeSide: 'BUY', orderPrice: 1.101, stopLoss: 1.1
  });
  const sellLimit = calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, tradeSide: 'SELL', orderPrice: 1.102, stopLoss: 1.103
  });
  const sellStop = calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, orderType: 'STOP', tradeSide: 'SELL', orderPrice: 1.099, stopLoss: 1.1
  });
  assert.equal(buyStop.ready, true);
  assert.equal(sellLimit.ready, true);
  assert.equal(sellStop.ready, true);
  const brokerEnumLimit = calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, orderType: 2, tradeSide: 1
  });
  const brokerEnumStop = calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, orderType: 3, tradeSide: 2, orderPrice: 1.099, stopLoss: 1.1
  });
  assert.equal(brokerEnumLimit.ready, true);
  assert.equal(brokerEnumStop.ready, true);
});

test('blocks stale, future, invalid, marketable or unprotected pending orders', () => {
  assert.equal(calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, quoteCapturedAt: pendingForexOrderInput.now - 15_001
  }).ready, false);
  assert.equal(calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, quoteCapturedAt: pendingForexOrderInput.now + 1
  }).ready, false);
  assert.equal(calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, orderPrice: 1.101
  }).ready, false);
  assert.equal(calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, stopLoss: 1.1
  }).ready, false);
  assert.equal(calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, stopLoss: null
  }).ready, false);
  assert.equal(calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, valuationCurrency: 'EUR'
  }).ready, false);
  assert.equal(calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, maxQuoteAgeMs: 15_001
  }).ready, false);
  assert.equal(calculateCTraderPendingForexOrderRisk({
    ...pendingForexOrderInput, orderType: 'STOP_LIMIT'
  }).ready, false);
});

import { calculateCTraderOpenForexPositionRisk } from './ctraderAccountRisk.ts';
const openPositionRiskInput = {
  positionId: '77', instrumentType: 'FOREX', tradeSide: 1, stopLoss: 1.099,
  stopLossTriggerMethod: 1, bid: 1.1, ask: 1.1002, volumeCents: 10_000_000,
  lotSizeCents: 10_000_000, pipSize: 0.0001, pipValuePerLot: 10,
  accountCurrency: 'USD', valuationCurrency: 'USD'
};
test('accepts broker reconciliation BUY and SELL enum strings', () => {
  const buy = calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, tradeSide: 'BUY' });
  const sell = calculateCTraderOpenForexPositionRisk({
    ...openPositionRiskInput, tradeSide: 'SELL', stopLoss: 1.101
  });
  assert.equal(buy.ready, true);
  assert.equal(sell.ready, true);
  if (buy.ready) assert.ok(Math.abs(buy.riskAtStop - 100) < 1e-8);
  if (sell.ready) assert.ok(Math.abs(sell.riskAtStop - 80) < 1e-8);
});

test('calculates existing long Forex stop risk using broker bid trigger', () => {
  const result = calculateCTraderOpenForexPositionRisk(openPositionRiskInput);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.volumeLots, 1);
    assert.ok(Math.abs(result.stopDistancePips - 10) < 1e-9);
    assert.ok(Math.abs(result.riskAtStop - 100) < 1e-8);
  }
});
test('respects broker opposite stop trigger and short-side ask/bid semantics', () => {
  const longOpposite = calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, stopLossTriggerMethod: 2 });
  assert.equal(longOpposite.ready, true);
  if (longOpposite.ready) assert.ok(Math.abs(longOpposite.riskAtStop - 120) < 1e-8);
  const short = calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, tradeSide: 2, stopLoss: 1.1012 });
  assert.equal(short.ready, true);
  if (short.ready) assert.ok(Math.abs(short.riskAtStop - 100) < 1e-8);
});
test('blocks missing or invalid cTrader stop trigger metadata instead of assuming TRADE', () => {
  for (const stopLossTriggerMethod of [undefined, null, 0, '1']) {
    const result = calculateCTraderOpenForexPositionRisk({
      ...openPositionRiskInput, stopLossTriggerMethod
    });
    assert.equal(result.ready, false);
  }
});

test('blocks double-tick stop triggers because a single quote cannot verify two-tick confirmation', () => {
  for (const stopLossTriggerMethod of [3, 4]) {
    const result = calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, stopLossTriggerMethod });
    assert.equal(result.ready, false);
    assert.match(result.reason, /double-tick stop trigger/);
  }
});

test('blocks unprotected, crossed-stop, unsupported or mismatched-currency positions', () => {
  assert.equal(calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, stopLoss: null }).ready, false);
  assert.equal(calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, stopLoss: 1.101 }).ready, false);
  assert.equal(calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, instrumentType: 'CFD' }).ready, false);
  assert.equal(calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, valuationCurrency: 'EUR' }).ready, false);
  assert.equal(calculateCTraderOpenForexPositionRisk({ ...openPositionRiskInput, volumeCents: Number.MAX_SAFE_INTEGER + 1 }).ready, false);
});


test('blocks portfolio risk caps above the five-percent conservative ceiling', () => {
  const result = assessCTraderPortfolioRiskCapacity({
    sizingCapital: 10000, accountCurrency: 'USD', maxPortfolioRiskPercent: 5.01,
    proposedPositionRisk: 100, existingPositions: []
  });
  assert.equal(result.ready, false);
});


test('blocks missing broker inventory fields instead of treating them as empty', () => {
  const valid = {
    reconcilePositions: [{ positionId: '1' }],
    pnlPositions: [{ positionId: '1' }],
    pendingOrders: []
  };
  assert.equal(verifyCTraderOpenPositionInventory(valid).ready, true);
  assert.equal(verifyCTraderOpenPositionInventory({ ...valid, reconcilePositions: undefined }).ready, false);
  assert.equal(verifyCTraderOpenPositionInventory({ ...valid, pnlPositions: undefined }).ready, false);
  assert.equal(verifyCTraderOpenPositionInventory({ ...valid, pendingOrders: undefined }).ready, false);
  assert.equal(verifyCTraderOpenPositionInventory({ reconcilePositions: undefined, pnlPositions: undefined, pendingOrders: undefined }).ready, false);
});


import { assessCTraderAccountSnapshotFreshness } from './ctraderAccountRisk.ts';

test('requires account capital snapshot to remain fresh while market valuations are gathered', () => {
  const now = 1_800_000_000_000;
  assert.equal(assessCTraderAccountSnapshotFreshness({ capturedAt: now - 60_000, now }).ready, true);
  const stale = assessCTraderAccountSnapshotFreshness({ capturedAt: now - 60_001, now });
  assert.equal(stale.ready, false);
  if (!stale.ready) assert.equal(stale.ageMs, 60_001);
  assert.equal(assessCTraderAccountSnapshotFreshness({ capturedAt: now + 1, now }).ready, false);
  assert.equal(assessCTraderAccountSnapshotFreshness({ capturedAt: '1800000000000', now }).ready, false);
});


test('does not let an absolute floating-point tolerance exceed a tiny portfolio risk budget', () => {
  const result = assessCTraderPortfolioRiskCapacity({
    sizingCapital: 1e-12,
    accountCurrency: 'USD',
    maxPortfolioRiskPercent: 1,
    proposedPositionRisk: 1e-9,
    existingPositions: []
  });
  assert.equal(result.ready, false);
  if (!result.ready) assert.ok(result.totalAfterProposal > result.portfolioRiskBudget);
});
