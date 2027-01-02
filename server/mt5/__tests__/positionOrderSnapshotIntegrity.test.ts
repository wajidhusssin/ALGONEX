import test from 'node:test';
import assert from 'node:assert/strict';
import { OrderSnapshotSchema, PositionSnapshotSchema, SyncPayloadSchema } from '../schemas.ts';

const validPosition = {
  ticket: '10001', symbol: 'EURUSD', side: 'BUY', volume: 0.1,
  openPrice: 1.1, currentPrice: 1.101, stopLoss: 1.09, takeProfit: 1.12,
  profit: 10, swap: 0, commission: -0.5, magic: 7, comment: 'test',
  openTimeUtc: '2027-01-02T00:00:00.000Z'
};
const validOrder = {
  ticket: '20001', symbol: 'EURUSD', orderType: 'BUY_LIMIT', volume: 0.1,
  openPrice: 1.09, stopLoss: 1.08, takeProfit: 1.11,
  state: 'ORDER_STATE_PLACED', magic: 7, comment: 'test',
  setupTimeUtc: '2027-01-02T00:00:00.000Z'
};

test('accepts valid MT5 position and pending-order snapshots', () => {
  assert.equal(PositionSnapshotSchema.safeParse(validPosition).success, true);
  assert.equal(OrderSnapshotSchema.safeParse(validOrder).success, true);
});

test('rejects non-finite position volume, prices, P/L and identifiers', () => {
  for (const [field, value] of [
    ['volume', Infinity], ['openPrice', NaN], ['currentPrice', Infinity],
    ['stopLoss', NaN], ['takeProfit', Infinity], ['profit', NaN],
    ['swap', Infinity], ['commission', NaN], ['magic', Infinity]
  ] as const) {
    assert.equal(PositionSnapshotSchema.safeParse({ ...validPosition, [field]: value }).success, false, field);
  }
});

test('rejects non-finite order volume, prices and magic values', () => {
  for (const [field, value] of [
    ['volume', Infinity], ['openPrice', NaN], ['stopLoss', Infinity],
    ['takeProfit', NaN], ['magic', Infinity]
  ] as const) {
    assert.equal(OrderSnapshotSchema.safeParse({ ...validOrder, [field]: value }).success, false, field);
  }
});

test('rejects malformed broker position and order identifiers', () => {
  assert.equal(PositionSnapshotSchema.safeParse({ ...validPosition, ticket: '100/01' }).success, false);
  assert.equal(PositionSnapshotSchema.safeParse({ ...validPosition, symbol: 'EUR USD' }).success, false);
  assert.equal(OrderSnapshotSchema.safeParse({ ...validOrder, orderType: 'BUY LIMIT' }).success, false);
  assert.equal(OrderSnapshotSchema.safeParse({ ...validOrder, symbol: 'EUR/USD' }).success, false);
});

test('rejects duplicate position tickets and duplicate order tickets in one sync snapshot', () => {
  const account = {
    login: '12345678', broker: 'Broker', server: 'Demo', accountMode: 'DEMO',
    currency: 'USD', leverage: 100, balance: 10000, equity: 10000,
    margin: 0, freeMargin: 10000, marginLevel: 0, profit: 0,
    tradeAllowed: false, brokerOffsetSec: 0
  };
  const duplicatePositions = SyncPayloadSchema.safeParse({
    account, positions: [validPosition, { ...validPosition, symbol: 'GBPUSD' }]
  });
  assert.equal(duplicatePositions.success, false);

  const duplicateOrders = SyncPayloadSchema.safeParse({
    account, orders: [validOrder, { ...validOrder, symbol: 'GBPUSD' }]
  });
  assert.equal(duplicateOrders.success, false);
});
