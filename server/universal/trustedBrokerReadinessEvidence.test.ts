import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTrustedMt5ReadinessEvidence } from './trustedBrokerReadinessEvidence.ts';
const now = Date.parse('2027-01-02T12:00:00.000Z');
const recent = '2027-01-02T11:59:30.000Z';
const account = { userId: 'owner-1', accountId: 'acct-1', terminalId: 'term-1', source: 'MT5_AUTHENTICATED', updatedAtUtc: recent, equity: 10000, balance: 10000, margin: 100, freeMargin: 9900 };
const terminal = { userId: 'owner-1', terminalId: 'term-1', accountId: 'acct-1', status: 'CONNECTED', terminalConnected: true, lastHeartbeatUtc: recent, lastSyncUtc: recent };
const symbol = { userId: 'owner-1', accountId: 'acct-1', terminalId: 'term-1', source: 'MT5_AUTHENTICATED', symbol: 'EURUSD', updatedAtUtc: recent, tickTimeUtc: recent, digits: 5, point: 0.00001, tickSize: 0.00001, contractSize: 100000, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, bid: 1.1, ask: 1.1001 };
const candles = { userId: 'owner-1', accountId: 'acct-1', source: 'MT5_AUTHENTICATED', symbol: 'EURUSD', timeframe: 'M15', updatedAtUtc: recent, candles: Array.from({ length: 120 }, (_, i) => ({ open: 1.1, high: 1.101, low: 1.099, close: 1.1005, volume: 10 })) };
const base = { ownerUserId: 'owner-1', strategyInstrument: 'EURUSD', strategyTimeframe: 'M15', account, terminal, symbols: [symbol], candles, positions: [], orders: [], nowMs: now };
test('accepts exact fresh owner-scoped authenticated MT5 records but keeps portfolio risk blocked', () => {
  const result = assessTrustedMt5ReadinessEvidence(base);
  assert.equal(result.status, 'AUTHENTICATED_SNAPSHOT_INSPECTED');
  assert.equal(result.checks.accountConnected, true);
  assert.equal(result.checks.accountFresh, true);
  assert.equal(result.checks.symbolMapped, true);
  assert.equal(result.checks.symbolMetadataFresh, true);
  assert.equal(result.checks.quoteFresh, true);
  assert.equal(result.checks.historyReady, true);
  assert.equal(result.checks.portfolioRiskReady, false);
  assert.equal(result.tradingReady, false);
  assert.equal(result.executionEnabled, false);
});
test('rejects another owner account and wrong provider provenance', () => {
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, account: { ...account, userId: 'other' } }).checks.accountConnected, false);
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, account: { ...account, source: 'OWNER_SUBMITTED' } }).checks.accountFresh, false);
});
test('rejects stale heartbeat, account and quotes', () => {
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, terminal: { ...terminal, lastHeartbeatUtc: '2027-01-02T11:50:00.000Z' } }).checks.accountFresh, false);
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, account: { ...account, updatedAtUtc: '2027-01-02T11:50:00.000Z' } }).checks.accountFresh, false);
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, symbols: [{ ...symbol, tickTimeUtc: '2027-01-02T11:50:00.000Z' }] }).checks.quoteFresh, false);
});
test('normalizes common separators in forex symbol names without fuzzy matching', () => {
  const result = assessTrustedMt5ReadinessEvidence({ ...base, strategyInstrument: 'EUR/USD' });
  assert.equal(result.checks.symbolMapped, true);
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, strategyInstrument: 'EURGBP' }).checks.symbolMapped, false);
});
test('requires exact symbol and valid symbol specification', () => {
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, symbols: [{ ...symbol, symbol: 'GBPUSD' }] }).checks.symbolMapped, false);
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, symbols: [{ ...symbol, volumeStep: 0 }] }).checks.symbolMetadataFresh, false);
});
test('requires 100 to 2000 valid candles for exact symbol and timeframe', () => {
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, candles: { ...candles, candles: candles.candles.slice(0, 99) } }).checks.historyReady, false);
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, candles: { ...candles, timeframe: 'H1' } }).checks.historyReady, false);
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, candles: { ...candles, candles: [{ ...candles.candles[0], high: 1.0 }] } }).checks.historyReady, false);
});
test('fails closed for cross-account or stale position/order records', () => {
  const position = { userId: 'owner-1', accountId: 'other', terminalId: 'term-1', ticket: '1', side: 'BUY', volume: 0.1, openPrice: 1.1, currentPrice: 1.1, updatedAtUtc: recent };
  const order = { userId: 'owner-1', accountId: 'acct-1', terminalId: 'term-1', ticket: '2', volume: 0.1, state: 'PENDING', updatedAtUtc: '2027-01-02T11:50:00.000Z' };
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, positions: [position] }).checks.positionRowsValid, false);
  assert.equal(assessTrustedMt5ReadinessEvidence({ ...base, orders: [order] }).checks.orderRowsValid, false);
});
