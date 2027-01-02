import test from 'node:test';
import assert from 'node:assert/strict';
import { DealSnapshotSchema, SyncPayloadSchema } from '../schemas.ts';

const validDeal = {
  ticket: '30001', orderTicket: '20001', symbol: 'EURUSD',
  dealType: 'DEAL_TYPE_BUY', entry: 'DEAL_ENTRY_IN',
  volume: 0.1, price: 1.1, profit: 0, commission: -0.5,
  swap: 0, magic: 9, comment: 'entry', timeUtc: '2027-01-02T00:00:00.000Z'
};

test('accepts a valid broker deal snapshot', () => {
  assert.equal(DealSnapshotSchema.safeParse(validDeal).success, true);
});

test('rejects non-finite deal volume, price, P/L, costs and magic', () => {
  for (const [field, value] of [
    ['volume', Infinity], ['price', NaN], ['profit', Infinity],
    ['commission', NaN], ['swap', Infinity], ['magic', NaN]
  ] as const) {
    assert.equal(DealSnapshotSchema.safeParse({ ...validDeal, [field]: value }).success, false, field);
  }
});

test('rejects negative deal volume and price', () => {
  assert.equal(DealSnapshotSchema.safeParse({ ...validDeal, volume: -0.01 }).success, false);
  assert.equal(DealSnapshotSchema.safeParse({ ...validDeal, price: -1 }).success, false);
});

test('rejects malformed deal, order, symbol and classification identifiers', () => {
  for (const [field, value] of [
    ['ticket', '30/001'], ['orderTicket', '20 001'], ['symbol', 'EUR USD'],
    ['dealType', 'DEAL TYPE BUY'], ['entry', 'DEAL ENTRY IN']
  ] as const) {
    assert.equal(DealSnapshotSchema.safeParse({ ...validDeal, [field]: value }).success, false, field);
  }
});

test('rejects duplicate deal tickets in one account sync snapshot', () => {
  const account = {
    login: '12345678', broker: 'Broker', server: 'Demo', accountMode: 'DEMO',
    currency: 'USD', leverage: 100, balance: 10000, equity: 10000,
    margin: 0, freeMargin: 10000, marginLevel: 0, profit: 0,
    tradeAllowed: false, brokerOffsetSec: 0
  };
  const result = SyncPayloadSchema.safeParse({
    account, deals: [validDeal, { ...validDeal, orderTicket: '20002' }]
  });
  assert.equal(result.success, false);
});

test('accepts distinct deals that reference the same order ticket', () => {
  const account = {
    login: '12345678', broker: 'Broker', server: 'Demo', accountMode: 'DEMO',
    currency: 'USD', leverage: 100, balance: 10000, equity: 10000,
    margin: 0, freeMargin: 10000, marginLevel: 0, profit: 0,
    tradeAllowed: false, brokerOffsetSec: 0
  };
  const result = SyncPayloadSchema.safeParse({
    account, deals: [validDeal, { ...validDeal, ticket: '30002', entry: 'DEAL_ENTRY_OUT' }]
  });
  assert.equal(result.success, true);
});
