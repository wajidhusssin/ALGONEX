import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCTraderDealHistory } from './ctraderDealHistory.ts';

const closeDeal = {
  dealId: '9001',
  positionId: '7001',
  symbolId: '1',
  volume: '100000',
  filledVolume: '100000',
  executionTimestamp: 1798804800000,
  executionPrice: 1.105,
  tradeSide: 1,
  dealStatus: 2,
  commission: '2000',
  moneyDigits: 2,
  label: 'ALG-BOT-strategy-1',
  comment: 'Strategy execution',
  closePositionDetail: {
    entryPrice: 1.1,
    grossProfit: '123456',
    swap: '-100',
    commission: '-300',
    balance: '1010056',
    closedVolume: '100000',
    pnlConversionFee: '25',
    moneyDigits: 2
  }
};
const response = (deal = closeDeal, overrides: Record<string, unknown> = {}) => ({
  ctidTraderAccountId: '123456',
  deal: [deal],
  hasMore: false,
  ...overrides
});

test('normalizes broker close details with explicit money precision and symbol mapping', () => {
  const result = normalizeCTraderDealHistory({
    accountId: '123456',
    response: response(),
    symbols: [{ symbolId: '1', name: 'EURUSD' }]
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    const record = result.records[0];
    assert.equal(record.symbol, 'EURUSD');
    assert.equal(record.tradeSide, 'BUY');
    assert.equal(record.status, 'FILLED');
    assert.equal(record.executionTimestampMs, 1798804800000);
    assert.equal(record.close?.grossProfit, 1234.56);
    assert.equal(record.close?.swap, -1);
    assert.equal(record.close?.commission, -3);
    assert.equal(record.close?.pnlConversionFee, 0.25);
    assert.equal(record.dealCommission, 20);
    assert.equal(record.label, 'ALG-BOT-strategy-1');
    assert.equal(result.analyticsReady, false);
  }
});

test('preserves records but marks history incomplete when broker has more rows', () => {
  const result = normalizeCTraderDealHistory({
    accountId: '123456',
    response: response(closeDeal, { hasMore: true })
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.hasMore, true);
    assert.match(result.note, /additional matching history/);
  }
});

test('rejects account mismatch, missing completeness flag and oversized result', () => {
  assert.equal(normalizeCTraderDealHistory({ accountId: '123456', response: response(closeDeal, { ctidTraderAccountId: '999' }) }).ready, false);
  assert.equal(normalizeCTraderDealHistory({ accountId: '123456', response: { ctidTraderAccountId: '123456', deal: [] } }).ready, false);
  assert.equal(normalizeCTraderDealHistory({ accountId: '123456', response: response(), maxRows: 501 }).ready, false);
});

test('rejects duplicate IDs, malformed identities and unsupported side or status', () => {
  assert.equal(normalizeCTraderDealHistory({ accountId: '123456', response: response(closeDeal, { deal: [closeDeal, closeDeal] }) }).ready, false);
  assert.equal(normalizeCTraderDealHistory({ accountId: '123456', response: response({ ...closeDeal, positionId: 'unsafe-id' }) }).ready, false);
  assert.equal(normalizeCTraderDealHistory({ accountId: '123456', response: response({ ...closeDeal, tradeSide: 9 }) }).ready, false);
  assert.equal(normalizeCTraderDealHistory({ accountId: '123456', response: response({ ...closeDeal, dealStatus: 99 }) }).ready, false);
});

test('does not invent money amounts when broker precision is absent', () => {
  const { moneyDigits: _digits, ...dealWithoutDigits } = closeDeal;
  const detail = { ...(closeDeal.closePositionDetail as Record<string, unknown>) };
  delete detail.moneyDigits;
  const result = normalizeCTraderDealHistory({
    accountId: '123456',
    response: response({ ...dealWithoutDigits, closePositionDetail: detail })
  });
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.records[0].dealCommission, null);
    assert.equal(result.records[0].close?.grossProfit, null);
    assert.equal(result.records[0].close?.grossProfitRaw, '123456');
  }
});

test('rejects invalid close precision and preserves unavailable optional execution prices', () => {
  assert.equal(normalizeCTraderDealHistory({
    accountId: '123456',
    response: response({ ...closeDeal, closePositionDetail: { ...closeDeal.closePositionDetail, moneyDigits: 99 } })
  }).ready, false);
  assert.equal(normalizeCTraderDealHistory({
    accountId: '123456',
    response: response({ ...closeDeal, executionPrice: 'not-a-price' })
  }).ready, true); // Optional execution price remains unavailable rather than fabricated.
});


test('accepts numeric-string enum values but rejects identities outside signed int64 bounds', () => {
  const valid = normalizeCTraderDealHistory({
    accountId: '123456',
    response: response({ ...closeDeal, tradeSide: '1', dealStatus: '2' })
  });
  assert.equal(valid.ready, true);
  if (valid.ready) assert.equal(valid.records[0].tradeSide, 'BUY');
  const oversized = normalizeCTraderDealHistory({
    accountId: '123456',
    response: response({ ...closeDeal, dealId: '9223372036854775808' })
  });
  assert.equal(oversized.ready, false);
});


test('rejects malformed, invalid and duplicate supplied symbol metadata without throwing', () => {
  const valid = { symbolId: '1', name: 'EURUSD' };
  for (const symbols of [
    {} as unknown as Array<{symbolId:string;name:string}>,
    [null] as unknown as Array<{symbolId:string;name:string}>,
    [{ symbolId: '0', name: 'EURUSD' }],
    [{ symbolId: '1', name: '   ' }],
    [valid, valid]
  ]) {
    const result = normalizeCTraderDealHistory({ accountId: '123456', response: response(), symbols });
    assert.equal(result.ready, false);
  }
});

test('trims valid symbol names before attaching broker metadata', () => {
  const result = normalizeCTraderDealHistory({
    accountId: '123456',
    response: response(),
    symbols: [{ symbolId: '1', name: ' EURUSD ' }]
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.records[0].symbol, 'EURUSD');
});


test('enforces signed int64 symbol IDs and detects duplicates with leading zeros', () => {
  const oversized = normalizeCTraderDealHistory({
    accountId: '123456',
    response: response(),
    symbols: [{ symbolId: '9223372036854775808', name: 'EURUSD' }]
  });
  assert.equal(oversized.ready, false);
  const duplicate = normalizeCTraderDealHistory({
    accountId: '123456',
    response: response(),
    symbols: [{ symbolId: '1', name: 'EURUSD' }, { symbolId: '01', name: 'EURUSD' }]
  });
  assert.equal(duplicate.ready, false);
});
