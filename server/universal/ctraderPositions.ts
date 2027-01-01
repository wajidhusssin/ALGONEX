export type CTraderOpenPosition = {
  positionId: string;
  symbolId: string;
  tradeSide: 'BUY' | 'SELL';
  brokerVolumeRaw: number;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  stopLossPresent: boolean;
  riskAtStop: null;
  riskAssessmentReady: false;
};

/**
 * Strictly extracts reconciliation position metadata without assuming cTrader
 * volume units or calculating monetary risk from incomplete specifications.
 */
export function normalizeCTraderOpenPositions(value: unknown) {
  const blocked = (reason: string) => ({ ready: false as const, positions: [] as CTraderOpenPosition[], reason });
  if (!Array.isArray(value)) return blocked('Broker reconciliation position list is missing or malformed.');
  const positions: CTraderOpenPosition[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== 'object') return blocked('Broker position ' + (index + 1) + ' is malformed.');
    const item = raw as Record<string, unknown>;
    const positionId = item.positionId == null ? '' : String(item.positionId);
    const tradeData = item.tradeData && typeof item.tradeData === 'object'
      ? item.tradeData as Record<string, unknown> : {};
    const symbolId = tradeData.symbolId == null ? '' : String(tradeData.symbolId);
    const side = tradeData.tradeSide;
    const volume = tradeData.volume;
    if (!/^\d{1,24}$/.test(positionId) || seen.has(positionId) ||
        !/^\d{1,12}$/.test(symbolId) ||
        (side !== 'BUY' && side !== 'SELL') ||
        typeof volume !== 'number' || !Number.isSafeInteger(volume) || volume <= 0) {
      return blocked('Broker position ' + (index + 1) + ' has invalid ID, symbol, side or raw volume metadata.');
    }
    seen.add(positionId);
    const optionalPrice = (candidate: unknown) =>
      candidate == null ? null : (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0 ? candidate : NaN);
    const entryPrice = optionalPrice(item.price);
    const stopLoss = optionalPrice(item.stopLoss);
    const takeProfit = optionalPrice(item.takeProfit);
    if ([entryPrice, stopLoss, takeProfit].some((price) => typeof price === 'number' && !Number.isFinite(price))) {
      return blocked('Broker position ' + positionId + ' contains an invalid price or protective level.');
    }
    positions.push({
      positionId, symbolId, tradeSide: side, brokerVolumeRaw: volume,
      entryPrice, stopLoss, takeProfit, stopLossPresent: stopLoss !== null,
      riskAtStop: null, riskAssessmentReady: false
    });
  }
  return { ready: true as const, positions, reason: 'Broker positions extracted; monetary stop risk remains unassessed until instrument metadata and volume units are verified.' };
}
