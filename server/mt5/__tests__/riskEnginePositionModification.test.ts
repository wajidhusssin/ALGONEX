import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCommandRisk } from './riskEngine.ts';
import type { AccountSnapshotRecord, GatewayGlobalState, PositionRecord, SymbolSpecRecord } from './types.ts';

const account: AccountSnapshotRecord = {
  accountId: 'account-1', terminalId: 'terminal-1', userId: 'user-1',
  maskedLogin: '****1234', broker: 'Broker', server: 'Demo', accountMode: 'DEMO',
  currency: 'USD', leverage: 100, balance: 10_000, equity: 10_000,
  margin: 0, freeMargin: 10_000, marginLevel: 0, profit: 0,
  tradeAllowed: false, brokerOffsetSec: 0, source: 'MT5_AUTHENTICATED',
  updatedAtUtc: '2027-01-02T00:00:00.000Z'
};
const globalState: GatewayGlobalState = {
  emergencyStop: false, emergencyStopReason: null, emergencyStopUpdatedAtUtc: null,
  emergencyStopUpdatedBy: null, realAuthorized: false, realAuthorizedAtUtc: null, realAuthorizedBy: null
};
const symbol: SymbolSpecRecord = {
  accountId: 'account-1', terminalId: 'terminal-1', userId: 'user-1', symbol: 'EURUSD',
  digits: 5, point: 0.00001, tickSize: 0.00001, tickValue: 1, contractSize: 100_000,
  volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, stopsLevel: 0, spread: 1,
  bid: 1.1, ask: 1.1001, last: 1.1, tickTimeUtc: '2027-01-02T00:00:00.000Z',
  source: 'MT5_AUTHENTICATED', updatedAtUtc: '2027-01-02T00:00:00.000Z'
};
function position(overrides: Partial<PositionRecord> = {}): PositionRecord {
  return {
    accountId: 'account-1', terminalId: 'terminal-1', userId: 'user-1',
    ticket: 'position-1', symbol: 'EURUSD', side: 'BUY', volume: 1,
    openPrice: 1.1, currentPrice: 1.101, stopLoss: 1.099, takeProfit: 1.105,
    profit: 0, swap: 0, commission: 0, magic: 0, comment: '',
    openTimeUtc: '2027-01-02T00:00:00.000Z', updatedAtUtc: '2027-01-02T00:00:00.000Z',
    ...overrides
  };
}
function evaluate(target: PositionRecord, stopLoss: number, ticket = target.ticket, extra: PositionRecord[] = []) {
  return evaluateCommandRisk({
    account, requestedEnvironment: 'DEMO', action: 'MODIFY_POSITION',
    symbol: target.symbol, stopLoss, ticket,
    positions: [target, ...extra], orders: [], symbols: [symbol], globalState
  });
}

test('rejects a position modification without an exact matching ticket and symbol', () => {
  const target = position();
  assert.equal(evaluate(target, 1.0995, 'wrong-ticket').allowed, false);
  assert.equal(evaluate(target, 1.0995, '').allowed, false);
  assert.equal(evaluate(target, 1.0995, target.ticket, [position({ ticket: 'position-2', stopLoss: 1.099 })]).allowed, true);
  assert.equal(evaluate(target, 1.0995, target.ticket, [position({ symbol: 'GBPUSD' })]).allowed, false);
});

test('rejects Stop Loss changes that loosen an existing BUY or SELL position', () => {
  assert.equal(evaluate(position(), 1.0989).allowed, false);
  const sell = position({ side: 'SELL', stopLoss: 1.101, openPrice: 1.1 });
  assert.equal(evaluate(sell, 1.1011).allowed, false);
});

test('accepts tighter Stop Loss changes and recalculates the combined risk budget', () => {
  const result = evaluate(position(), 1.0995);
  assert.equal(result.allowed, true);
  assert.ok(result.proposedOrderRiskPct > 0);
  assert.ok(result.projectedCombinedRiskPct <= 2);
});

test('rejects a tightened Stop Loss when other open positions plus the target exceed the 2% cap', () => {
  const target = position({ volume: 10, stopLoss: 1.099 });
  const other = position({ ticket: 'position-2', volume: 10, stopLoss: 1.099 });
  const result = evaluate(target, 1.0995, target.ticket, [other]);
  assert.equal(result.allowed, false);
  assert.match(result.reason, /2.0%/);
});

test('allows setting the first protective Stop Loss but still applies the account risk ceiling', () => {
  const unprotected = position({ stopLoss: 0 });
  assert.equal(evaluate(unprotected, 1.0995).allowed, true);
  assert.equal(evaluate(position({ stopLoss: 0, volume: 30 }), 1.099).allowed, false);
});

test('allows a Stop Loss at or beyond breakeven with zero remaining price-distance risk', () => {
  assert.equal(evaluate(position(), 1.1).allowed, true);
  assert.equal(evaluate(position(), 1.1002).allowed, true);
  const sell = position({ side: 'SELL', stopLoss: 1.101 });
  assert.equal(evaluate(sell, 1.1).allowed, true);
  assert.equal(evaluate(sell, 1.0998).allowed, true);
});
