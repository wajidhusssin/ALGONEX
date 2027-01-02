export type CTraderDealSide = 'BUY' | 'SELL' | 'UNKNOWN';
export type CTraderDealStatus = 'FILLED' | 'PARTIALLY_FILLED' | 'REJECTED' | 'INTERNALLY_REJECTED' | 'ERROR' | 'MISSED' | 'UNKNOWN';

export interface CTraderDealHistoryRecord {
  dealId: string;
  positionId: string;
  symbolId: string;
  symbol: string | null;
  tradeSide: CTraderDealSide;
  status: CTraderDealStatus;
  executionTimestampMs: number;
  executionPrice: number | null;
  volumeProtocolCents: string;
  filledVolumeProtocolCents: string;
  dealCommissionRaw: string | null;
  dealCommission: number | null;
  dealMoneyDigits: number | null;
  label: string | null;
  comment: string | null;
  close: null | {
    entryPrice: number;
    grossProfitRaw: string;
    grossProfit: number | null;
    swapRaw: string;
    swap: number | null;
    commissionRaw: string;
    commission: number | null;
    pnlConversionFeeRaw: string | null;
    pnlConversionFee: number | null;
    balanceRaw: string;
    balance: number | null;
    closedVolumeProtocolCents: string | null;
    moneyDigits: number | null;
  };
}

export interface CTraderDealHistoryResult {
  ready: boolean;
  accountId: string;
  records: CTraderDealHistoryRecord[];
  hasMore: boolean;
  source: 'cTrader Open API ProtoOADealListRes';
  analyticsReady: false;
  note: string;
  error?: string;
}

function int64String(value: unknown): string | null {
  if (typeof value === 'string' && value.length <= 20 && /^-?\d+$/.test(value)) {
    try {
      const parsed = BigInt(value);
      const maximum = 9_223_372_036_854_775_807n;
      const minimum = -9_223_372_036_854_775_808n;
      if (parsed >= minimum && parsed <= maximum) return value;
    } catch { return null; }
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  return null;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function moneyDigits(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 12) return null;
  return value;
}

function moneyAmount(raw: string | null, digits: number | null): number | null {
  if (raw === null || digits === null) return null;
  const integer = Number(raw);
  if (!Number.isSafeInteger(integer)) return null;
  const amount = integer / (10 ** digits);
  return Number.isFinite(amount) ? amount : null;
}

const sideFor = (value: unknown): CTraderDealSide => Number(value) === 1 ? 'BUY' : Number(value) === 2 ? 'SELL' : 'UNKNOWN';
const statusFor = (value: unknown): CTraderDealStatus => ({
  2: 'FILLED',
  3: 'PARTIALLY_FILLED',
  4: 'REJECTED',
  5: 'INTERNALLY_REJECTED',
  6: 'ERROR',
  7: 'MISSED'
} as Record<number, CTraderDealStatus>)[Number(value)] || 'UNKNOWN';

/**
 * Normalize broker deal history without guessing net P/L or aggregating partial
 * closes. cTrader exposes deal commissions and realized close-position amounts
 * as distinct fields; consumers must not add both blindly.
 */
export function normalizeCTraderDealHistory(input: {
  accountId: string;
  response: unknown;
  symbols?: Array<{ symbolId: string; name: string }>;
  maxRows?: number;
}): CTraderDealHistoryResult {
  const blocked = (error: string): CTraderDealHistoryResult => ({
    ready: false, accountId: input.accountId, records: [], hasMore: false,
    source: 'cTrader Open API ProtoOADealListRes', analyticsReady: false,
    note: 'Read-only broker history; analytics are not derived from ungrouped deal records.', error
  });
  if (!/^\d{1,24}$/.test(input.accountId)) return blocked('A valid cTrader account ID is required.');
  if (!input.response || typeof input.response !== 'object' || Array.isArray(input.response)) {
    return blocked('The cTrader deal-history response is malformed.');
  }
  const response = input.response as Record<string, unknown>;
  if (response.ctidTraderAccountId == null || String(response.ctidTraderAccountId) !== input.accountId) {
    return blocked('cTrader returned deal history for a different account.');
  }
  if (typeof response.hasMore !== 'boolean') return blocked('The broker did not provide a valid deal-history completeness flag.');
  if (!Array.isArray(response.deal)) return blocked('The broker deal-history list is missing.');
  const maxRows = input.maxRows ?? 500;
  if (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 500) return blocked('Deal-history row limit must be between 1 and 500.');
  if (response.deal.length > maxRows) return blocked('The broker returned more deals than the requested row limit.');
  if (input.symbols !== undefined && !Array.isArray(input.symbols)) {
    return blocked('The supplied cTrader symbol metadata is malformed.');
  }
  const symbolNames = new Map<string, string>();
  for (const item of input.symbols || []) {
    if (!item || typeof item !== 'object' || typeof item.symbolId !== 'string' ||
        !/^\d{1,20}$/.test(item.symbolId) || BigInt(item.symbolId) <= 0n ||
        BigInt(item.symbolId) > 9_223_372_036_854_775_807n ||
        typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > 100) {
      return blocked('The supplied cTrader symbol metadata contains an invalid symbol identity.');
    }
    const canonicalSymbolId = BigInt(item.symbolId).toString();
    if (symbolNames.has(canonicalSymbolId)) {
      return blocked('The supplied cTrader symbol metadata contains a duplicate symbol identity.');
    }
    symbolNames.set(canonicalSymbolId, item.name.trim());
  }
  const records: CTraderDealHistoryRecord[] = [];
  const seenDealIds = new Set<string>();
  for (const raw of response.deal) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return blocked('The broker returned a malformed deal record.');
    const deal = raw as Record<string, unknown>;
    const dealId = int64String(deal.dealId);
    const positionId = int64String(deal.positionId);
    const symbolId = int64String(deal.symbolId);
    const executionTimestampMs = finiteNumber(deal.executionTimestamp);
    const volumeProtocolCents = int64String(deal.volume);
    const filledVolumeProtocolCents = int64String(deal.filledVolume);
    if (!dealId || !positionId || !symbolId || BigInt(dealId) <= 0n || BigInt(positionId) <= 0n ||
        BigInt(symbolId) <= 0n || !Number.isSafeInteger(executionTimestampMs) ||
        executionTimestampMs! <= 0 || !volumeProtocolCents || !filledVolumeProtocolCents ||
        BigInt(volumeProtocolCents) < 0n || BigInt(filledVolumeProtocolCents) < 0n) {
      return blocked('A broker deal is missing a valid identity, timestamp or protocol volume.');
    }
    if (seenDealIds.has(dealId)) return blocked('The broker returned duplicate deal IDs.');
    seenDealIds.add(dealId);
    const side = sideFor(deal.tradeSide);
    const status = statusFor(deal.dealStatus);
    if (side === 'UNKNOWN' || status === 'UNKNOWN') return blocked('A broker deal contains an unsupported side or status value.');
    const dealDigits = deal.moneyDigits == null ? null : moneyDigits(deal.moneyDigits);
    if (deal.moneyDigits != null && dealDigits === null) return blocked('A broker deal contains invalid monetary precision metadata.');
    const dealCommissionRaw = deal.commission === undefined ? null : int64String(deal.commission);
    if (deal.commission !== undefined && dealCommissionRaw === null) return blocked('A broker deal contains an invalid commission amount.');
    const closeRaw = deal.closePositionDetail;
    let close: CTraderDealHistoryRecord['close'] = null;
    if (closeRaw !== undefined && closeRaw !== null) {
      if (!closeRaw || typeof closeRaw !== 'object' || Array.isArray(closeRaw)) return blocked('A closing deal contains malformed close-position details.');
      const detail = closeRaw as Record<string, unknown>;
      const entryPrice = finiteNumber(detail.entryPrice);
      const grossProfitRaw = int64String(detail.grossProfit);
      const swapRaw = int64String(detail.swap);
      const commissionRaw = int64String(detail.commission);
      const balanceRaw = int64String(detail.balance);
      const detailDigits = detail.moneyDigits == null ? null : moneyDigits(detail.moneyDigits);
      const pnlConversionFeeRaw = detail.pnlConversionFee === undefined ? null : int64String(detail.pnlConversionFee);
      const closedVolumeProtocolCents = detail.closedVolume === undefined ? null : int64String(detail.closedVolume);
      if (entryPrice === null || entryPrice <= 0 || !grossProfitRaw || !swapRaw || !commissionRaw || !balanceRaw ||
          (detail.moneyDigits != null && detailDigits === null) ||
          (detail.pnlConversionFee !== undefined && pnlConversionFeeRaw === null) ||
          (detail.closedVolume !== undefined && closedVolumeProtocolCents === null)) {
        return blocked('A closing deal contains incomplete or invalid realized-close details.');
      }
      close = {
        entryPrice, grossProfitRaw, grossProfit: moneyAmount(grossProfitRaw, detailDigits),
        swapRaw, swap: moneyAmount(swapRaw, detailDigits),
        commissionRaw, commission: moneyAmount(commissionRaw, detailDigits),
        pnlConversionFeeRaw, pnlConversionFee: moneyAmount(pnlConversionFeeRaw, detailDigits),
        balanceRaw, balance: moneyAmount(balanceRaw, detailDigits),
        closedVolumeProtocolCents, moneyDigits: detailDigits
      };
    }
    records.push({
      dealId, positionId, symbolId, symbol: symbolNames.get(BigInt(symbolId).toString()) || null,
      tradeSide: side, status, executionTimestampMs,
      executionPrice: finiteNumber(deal.executionPrice),
      volumeProtocolCents, filledVolumeProtocolCents,
      dealCommissionRaw, dealCommission: moneyAmount(dealCommissionRaw, dealDigits),
      dealMoneyDigits: dealDigits,
      label: typeof deal.label === 'string' && deal.label.trim() ? deal.label.trim().slice(0, 100) : null,
      comment: typeof deal.comment === 'string' && deal.comment.trim() ? deal.comment.trim().slice(0, 500) : null,
      close
    });
  }
  records.sort((a, b) => a.executionTimestampMs - b.executionTimestampMs || a.dealId.localeCompare(b.dealId));
  return {
    ready: true, accountId: input.accountId, records, hasMore: response.hasMore,
    source: 'cTrader Open API ProtoOADealListRes', analyticsReady: false,
    note: response.hasMore
      ? 'The broker reports additional matching history; completeness is not established. Complete trade analytics are withheld and partial closes are not aggregated.'
      : 'Broker deal records normalized. Close-position amounts and deal commissions remain separate; no net P/L is inferred and partial closes are not aggregated.'
  };
}
