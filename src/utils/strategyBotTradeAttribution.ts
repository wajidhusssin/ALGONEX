import type { TradeRecord } from '../types/trading.ts';

/**
 * Attribute broker-confirmed trades only by exact persisted strategy identity.
 * Strategy names are editable and non-unique, so they are never a safe key.
 */
export function getTradesForStrategyBot(trades: TradeRecord[], strategyId: string): TradeRecord[] {
  if (typeof strategyId !== 'string' || !strategyId.trim()) return [];
  return trades.filter((trade) => trade.strategyId === strategyId);
}
