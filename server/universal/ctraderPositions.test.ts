import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCTraderOpenPositions } from './ctraderPositions.ts';

test('normalizes read-only broker positions without inventing monetary risk', () => {
  const result = normalizeCTraderOpenPositions([{
    positionId: '123', price: 1.0845, stopLoss: 1.08, takeProfit: 1.09,
    tradeData: { symbolId: 44, tradeSide: 'BUY', volume: 100000 }
  }]);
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
  assert.equal(normalizeCTraderOpenPositions([{ ...row, tradeData: { ...row.tradeData, volume: 0 } }]).ready, false);
  assert.equal(normalizeCTraderOpenPositions([{ ...row, stopLoss: -1 }]).ready, false);
});

test('permits explicitly unprotected positions but marks stop risk unavailable', () => {
  const result = normalizeCTraderOpenPositions([{
    positionId: '2', price: 10, tradeData: { symbolId: 5, tradeSide: 'SELL', volume: 1000 }
  }]);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.positions[0].stopLossPresent, false);
    assert.equal(result.positions[0].riskAtStop, null);
  }
});
