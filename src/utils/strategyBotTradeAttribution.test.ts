import test from 'node:test';
import assert from 'node:assert/strict';
import { getTradesForStrategyBot } from './strategyBotTradeAttribution.ts';
import type { TradeRecord } from '../types/trading.ts';

const trade = (id: string, strategyName: string, strategyId?: string): TradeRecord => ({
  id, symbol: 'EURUSD', type: 'BUY', volume: 0.01, entryPrice: 1.1, exitPrice: 1.101,
  openTime: '2027-01-01T10:00:00.000Z', closeTime: '2027-01-01T10:05:00.000Z',
  pnl: 1, commission: 0, swap: 0, result: 'WIN', strategyName,
  ...(strategyId ? { strategyId } : {})
});

test('attributes trades only to the exact persisted strategy ID', () => {
  const trades = [
    trade('one', 'Breakout', 'strategy-1'),
    trade('two', 'Breakout', 'strategy-2'),
    trade('three', 'Renamed strategy', 'strategy-1'),
    trade('four', 'Breakout')
  ];
  assert.deepEqual(getTradesForStrategyBot(trades, 'strategy-1').map((item) => item.id), ['one', 'three']);
  assert.deepEqual(getTradesForStrategyBot(trades, 'strategy-2').map((item) => item.id), ['two']);
});

test('does not fall back to duplicate or matching strategy names', () => {
  const trades = [trade('one', 'Same name'), trade('two', 'Same name', 'another-id')];
  assert.deepEqual(getTradesForStrategyBot(trades, 'target-id'), []);
  assert.deepEqual(getTradesForStrategyBot(trades, ''), []);
});
