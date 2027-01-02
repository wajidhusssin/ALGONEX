import test from 'node:test';
import assert from 'node:assert/strict';
import { SymbolSnapshotSchema, SyncPayloadSchema } from '../schemas.ts';

const validSymbol = {
  symbol: 'EURUSD', digits: 5, point: 0.00001, tickSize: 0.00001,
  tickValue: 1, contractSize: 100000, volumeMin: 0.01, volumeMax: 100,
  volumeStep: 0.01, stopsLevel: 0, spread: 2, bid: 1.1, ask: 1.1002,
  last: 1.1001, tickTimeUtc: '2027-01-02T00:00:00.000Z'
};

test('accepts a valid MT5 symbol specification and broker volume grid', () => {
  assert.equal(SymbolSnapshotSchema.safeParse(validSymbol).success, true);
});

test('rejects non-finite symbol price, tick and volume metadata', () => {
  for (const [field, value] of [
    ['point', Infinity], ['tickSize', NaN], ['tickValue', Infinity],
    ['contractSize', Infinity], ['volumeMin', NaN], ['volumeMax', Infinity],
    ['volumeStep', NaN], ['bid', Infinity], ['ask', NaN], ['last', Infinity]
  ] as const) {
    assert.equal(SymbolSnapshotSchema.safeParse({ ...validSymbol, [field]: value }).success, false, field);
  }
});

test('rejects inconsistent minimum, maximum and step volume constraints', () => {
  assert.equal(SymbolSnapshotSchema.safeParse({ ...validSymbol, volumeMin: 101 }).success, false);
  assert.equal(SymbolSnapshotSchema.safeParse({ ...validSymbol, volumeMax: 0.005 }).success, false);
  assert.equal(SymbolSnapshotSchema.safeParse({ ...validSymbol, volumeStep: 101 }).success, false);
});

test('requires broker minimum volume to align to the zero-anchored step grid', () => {
  assert.equal(SymbolSnapshotSchema.safeParse({ ...validSymbol, volumeMin: 0.015, volumeStep: 0.01 }).success, false);
  assert.equal(SymbolSnapshotSchema.safeParse({ ...validSymbol, volumeMin: 0.03, volumeStep: 0.01 }).success, true);
});

test('rejects whitespace and unsafe characters in broker symbol identifiers', () => {
  for (const symbol of [' EURUSD', 'EURUSD ', 'EUR/USD', 'EUR USD', 'EURUSD\\n', '']) {
    assert.equal(SymbolSnapshotSchema.safeParse({ ...validSymbol, symbol }).success, false, symbol);
  }
});

test('rejects duplicate symbols in a single account snapshot regardless of case', () => {
  const result = SyncPayloadSchema.safeParse({
    account: {
      login: '12345678', broker: 'Broker', server: 'Demo', accountMode: 'DEMO',
      currency: 'USD', leverage: 100, balance: 10000, equity: 10000,
      margin: 0, freeMargin: 10000, marginLevel: 0, profit: 0,
      tradeAllowed: false, brokerOffsetSec: 0
    },
    symbols: [validSymbol, { ...validSymbol, symbol: 'eurusd' }]
  });
  assert.equal(result.success, false);
});
