import test from 'node:test';
import assert from 'node:assert/strict';
import type { CTraderDealHistoryRecord } from './ctraderDealHistory.ts';
import { aggregateCTraderPositionDeals, aggregateCTraderBotPositionPerformance } from './ctraderPositionHistory.ts';
import { buildCTraderBotOrderLabel } from './ctraderPositionAttribution.ts';

const makeDeal = (overrides: Partial<CTraderDealHistoryRecord> = {}): CTraderDealHistoryRecord => ({
  dealId: '1',
  positionId: '7001',
  symbolId: '10',
  symbol: 'EURUSD',
  tradeSide: 'BUY',
  status: 'FILLED',
  executionTimestampMs: 1000,
  executionPrice: 1.1,
  volumeProtocolCents: '100000',
  filledVolumeProtocolCents: '100000',
  dealCommissionRaw: '-200',
  dealCommission: -2,
  dealMoneyDigits: 2,
  label: 'ALG-BOT-strategy-1',
  comment: 'strategy-1',
  close: null,
  ...overrides
});
const makeClose = (overrides: Partial<CTraderDealHistoryRecord> = {}): CTraderDealHistoryRecord => makeDeal({
  dealId: '2',
  tradeSide: 'SELL',
  executionTimestampMs: 2000,
  executionPrice: 1.105,
  volumeProtocolCents: '100000',
  filledVolumeProtocolCents: '100000',
  close: {
    entryPrice: 1.1,
    grossProfitRaw: '12345',
    grossProfit: 123.45,
    swapRaw: '-100',
    swap: -1,
    commissionRaw: '-300',
    commission: -3,
    pnlConversionFeeRaw: '25',
    pnlConversionFee: 0.25,
    balanceRaw: '1000000',
    balance: 10000,
    closedVolumeProtocolCents: '100000',
    moneyDigits: 2
  },
  ...overrides
});

test('reconciles a fully closed position and keeps broker fee fields separate', () => {
  const result = aggregateCTraderPositionDeals([makeDeal(), makeClose()], false);
  assert.equal(result.positionCount, 1);
  assert.equal(result.closedPositionCount, 1);
  const position = result.positions[0];
  assert.equal(position.status, 'CLOSED');
  assert.equal(position.side, 'BUY');
  assert.equal(position.openedVolumeProtocolCents, '100000');
  assert.equal(position.closedVolumeProtocolCents, '100000');
  assert.equal(position.remainingVolumeProtocolCents, '0');
  assert.equal(position.averageEntryPrice, 1.1);
  assert.equal(position.averageExitPrice, 1.105);
  assert.equal(position.realizedGrossProfit, 123.45);
  assert.equal(position.realizedNetProfitBeforeConversionFee, 119.45);
  assert.equal(position.realizedSwap, -1);
  assert.equal(position.closeCommission, -3);
  assert.equal(position.pnlConversionFee, 0.25);
  assert.equal(position.dealCommission, -4);
  assert.equal(result.analyticsReady, false);
});

test('reconciles partial closes and reports the remaining protocol volume', () => {
  const firstClose = makeClose({ dealId: '2', filledVolumeProtocolCents: '40000', volumeProtocolCents: '40000', close: {
    entryPrice: 1.1, grossProfitRaw: '4000', grossProfit: 40, swapRaw: '0', swap: 0,
    commissionRaw: '-100', commission: -1, pnlConversionFeeRaw: '0', pnlConversionFee: 0,
    balanceRaw: '100000', balance: 1000, closedVolumeProtocolCents: '40000', moneyDigits: 2
  } });
  const secondClose = makeClose({ dealId: '3', executionTimestampMs: 3000, executionPrice: 1.11, filledVolumeProtocolCents: '30000', volumeProtocolCents: '30000', close: {
    entryPrice: 1.1, grossProfitRaw: '5000', grossProfit: 50, swapRaw: '0', swap: 0,
    commissionRaw: '-100', commission: -1, pnlConversionFeeRaw: '0', pnlConversionFee: 0,
    balanceRaw: '100000', balance: 1000, closedVolumeProtocolCents: '30000', moneyDigits: 2
  } });
  const result = aggregateCTraderPositionDeals([makeDeal(), firstClose, secondClose], false);
  const position = result.positions[0];
  assert.equal(position.status, 'OPEN');
  assert.equal(position.openedVolumeProtocolCents, '100000');
  assert.equal(position.closedVolumeProtocolCents, '70000');
  assert.equal(position.remainingVolumeProtocolCents, '30000');
  assert.equal(position.realizedGrossProfit, 90);
  assert.equal(position.realizedNetProfitBeforeConversionFee, 88);
  assert.equal(position.closeCommission, -2);
  assert.equal(position.averageExitPrice, (1.105 * 40000 + 1.11 * 30000) / 70000);
});

test('does not claim a complete close when broker history has more rows', () => {
  const result = aggregateCTraderPositionDeals([makeDeal(), makeClose()], true);
  assert.equal(result.positions[0].status, 'INCOMPLETE');
  assert.equal(result.positions[0].historyComplete, false);
  assert.equal(result.incompletePositionCount, 1);
});

test('blocks inconsistent direction, symbol and over-closed volume', () => {
  assert.equal(aggregateCTraderPositionDeals([makeDeal(), makeClose({ tradeSide: 'BUY' })], false).positions[0].status, 'INVALID');
  assert.equal(aggregateCTraderPositionDeals([makeDeal(), makeClose({ symbolId: '11' })], false).positions[0].status, 'INVALID');
  assert.equal(aggregateCTraderPositionDeals([makeDeal(), makeClose({ filledVolumeProtocolCents: '120000', volumeProtocolCents: '120000', close: {
    entryPrice: 1.1, grossProfitRaw: '1', grossProfit: 0.01, swapRaw: '0', swap: 0,
    commissionRaw: '0', commission: 0, pnlConversionFeeRaw: '0', pnlConversionFee: 0,
    balanceRaw: '1', balance: 0.01, closedVolumeProtocolCents: '120000', moneyDigits: 2
  } })], false).positions[0].status, 'INVALID');
});

test('keeps unknown monetary precision unavailable without blocking volume reconciliation', () => {
  const close = makeClose({ close: {
    entryPrice: 1.1, grossProfitRaw: '12345', grossProfit: null, swapRaw: '-100', swap: null,
    commissionRaw: '-300', commission: null, pnlConversionFeeRaw: null, pnlConversionFee: null,
    balanceRaw: '1000000', balance: null, closedVolumeProtocolCents: '100000', moneyDigits: null
  } });
  const result = aggregateCTraderPositionDeals([makeDeal(), close], false);
  assert.equal(result.positions[0].status, 'CLOSED');
  assert.equal(result.positions[0].realizedGrossProfit, null);
  assert.equal(result.positions[0].closeCommission, null);
});


test('classifies a position with missing entry deals as incomplete when the broker reports more history', () => {
  const result = aggregateCTraderPositionDeals([makeClose()], true);
  assert.equal(result.positions[0].status, 'INCOMPLETE');
  assert.ok(result.positions[0].issues.some(issue => issue.includes('entry deals')));
});


test('attributes a position only when its opening deal label exactly matches a registered strategy', () => {
  const label = buildCTraderBotOrderLabel('strategy-1')!;
  const result = aggregateCTraderPositionDeals([
    makeDeal({ label }),
    makeClose({ label })
  ], false, ['strategy-1', 'strategy-2']);
  assert.equal(result.positions[0].botStrategyId, 'strategy-1');
  assert.equal(result.positions[0].botAttributionStatus, 'MATCHED');
});


test('aggregates only exact-label broker positions into separate per-bot money components', () => {
  const label = buildCTraderBotOrderLabel('strategy-1')!;
  const positions = aggregateCTraderPositionDeals([makeDeal({ label }), makeClose({ label })], false, ['strategy-1']).positions;
  const summary = aggregateCTraderBotPositionPerformance(positions, ['strategy-1', 'strategy-2'])[0];
  assert.equal(summary.positionCount, 1);
  assert.equal(summary.closedPositionCount, 1);
  assert.equal(summary.realizedGrossProfit, 123.45);
  assert.equal(summary.netProfitBeforeConversionFee, 119.45);
  assert.equal(summary.realizedSwap, -1);
  assert.equal(summary.closeCommission, -3);
  assert.equal(summary.pnlConversionFee, 0.25);
  assert.equal(summary.dealCommission, -4);
  assert.equal(summary.netPnl, null);
  assert.equal(summary.winRate, null);
  assert.equal(summary.profitFactor, null);
  assert.equal(summary.analyticsReady, false);
});

test('withholds per-bot totals when position history is incomplete or invalid', () => {
  const label = buildCTraderBotOrderLabel('strategy-1')!;
  const incomplete = aggregateCTraderPositionDeals([makeDeal({ label }), makeClose({ label })], true, ['strategy-1']).positions;
  const summary = aggregateCTraderBotPositionPerformance(incomplete, ['strategy-1'])[0];
  assert.equal(summary.incompletePositionCount, 1);
  assert.equal(summary.realizedGrossProfit, null);
  assert.equal(summary.dealCommission, null);
});

test('does not create performance totals from unmatched strategy labels', () => {
  const positions = aggregateCTraderPositionDeals([makeDeal(), makeClose()], false, ['strategy-2']).positions;
  const summary = aggregateCTraderBotPositionPerformance(positions, ['strategy-2'])[0];
  assert.equal(summary.positionCount, 0);
  assert.equal(summary.realizedGrossProfit, null);
  assert.equal(summary.dealCommission, null);
});


test('reports zero realized net on an open position with no closing deals', () => {
  const result = aggregateCTraderPositionDeals([makeDeal()], false);
  assert.equal(result.positions[0].status, 'OPEN');
  assert.equal(result.positions[0].realizedNetProfitBeforeConversionFee, 0);
  const summary = aggregateCTraderBotPositionPerformance(result.positions, ['strategy-1'])[0];
  assert.equal(summary.netProfitBeforeConversionFee, null);
});

test('requires an explicit broker history completeness flag before position reconciliation', () => {
  assert.throws(() => aggregateCTraderPositionDeals([makeDeal()], undefined as never), /completeness flag/);
  assert.throws(() => aggregateCTraderPositionDeals([makeDeal()], 'false' as never), /completeness flag/);
});

test('rejects malformed and duplicate normalized deal records before aggregation', () => {
  assert.throws(() => aggregateCTraderPositionDeals(null as never, false), /records are required/);
  assert.throws(() => aggregateCTraderPositionDeals([null as never], false), /record is malformed/);
  assert.throws(() => aggregateCTraderPositionDeals([makeDeal(), makeDeal()], false), /Duplicate cTrader deal IDs/);
  assert.throws(() => aggregateCTraderPositionDeals([makeDeal({ executionTimestampMs: 1.5 })], false), /record is malformed/);
});

test('rejects out-of-range protocol integers and malformed close details', () => {
  assert.throws(() => aggregateCTraderPositionDeals([
    makeDeal({ filledVolumeProtocolCents: '9223372036854775808' })
  ], false), /record is malformed/);
  assert.throws(() => aggregateCTraderPositionDeals([
    makeDeal({ close: { ...makeClose().close!, grossProfit: Number.NaN } })
  ], false), /record is malformed/);
  const sparseStrategyIds = new Array(1);
  assert.throws(() => aggregateCTraderPositionDeals([makeDeal()], false, sparseStrategyIds), /dense string array/);
});
