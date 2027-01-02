type Provider = 'MT5' | 'CTRADER';
type Exposure = { kind: 'POSITION' | 'ORDER'; id: string; symbol: string; side: 'BUY' | 'SELL'; riskAtStop: number };
type Snapshot = {
  provider: Provider;
  ownerUserId: string;
  portfolioRef: string;
  accountId: string;
  accountCurrency: string;
  capturedAtUtc: string;
  exposures: unknown;
};
const timestampMs = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : null;
};

/**
 * Combine independently verified MT5 and cTrader stop-risk evidence.
 * Values are summed only when both broker accounts use the same deposit
 * currency and snapshots are temporally coherent. Each broker's live exposure
 * is counted once; identical-looking positions on separate brokers remain
 * separate liabilities and are intentionally not deduplicated across brokers.
 */
export function assessCrossBrokerCurrencyRiskConcentration(input: {
  left: Snapshot;
  right: Snapshot;
  nowMs?: number;
  maxAgeMs?: number;
  maxSnapshotSkewMs?: number;
}) {
  const invalid = (reason: string) => ({
    ready: false as const, status: 'INVALID' as const, reason,
    providerExposureCounts: { MT5: 0, CTRADER: 0 }, exposureCount: 0,
    currencyCount: 0, currencies: [], nettingApplied: false as const,
    readOnly: true as const, reconciliationApplied: false as const,
    tradingReady: false as const, executionEnabled: false as const
  });
  const { left, right } = input;
  const nowMs = input.nowMs ?? Date.now();
  const maxAgeMs = input.maxAgeMs ?? 15_000;
  const maxSnapshotSkewMs = input.maxSnapshotSkewMs ?? 5_000;
  if (!left || !right || !['MT5', 'CTRADER'].includes(left.provider) ||
      !['MT5', 'CTRADER'].includes(right.provider) || left.provider === right.provider ||
      !left.ownerUserId || left.ownerUserId !== right.ownerUserId ||
      !left.portfolioRef || left.portfolioRef !== right.portfolioRef ||
      !left.accountId || !right.accountId ||
      !/^[A-Z]{3}$/.test(left.accountCurrency) || left.accountCurrency !== right.accountCurrency ||
      !Array.isArray(left.exposures) || !Array.isArray(right.exposures) ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      !Number.isSafeInteger(maxSnapshotSkewMs) || maxSnapshotSkewMs < 0) {
    return invalid('Two owner-scoped MT5/cTrader snapshots for the same portfolio, with matching deposit currency and valid bounds, are required.');
  }
  if (left.exposures.length > 2000 || right.exposures.length > 2000) return invalid('A broker exposure inventory exceeds the 2,000-record bound.');
  const leftTime = timestampMs(left.capturedAtUtc);
  const rightTime = timestampMs(right.capturedAtUtc);
  if (leftTime === null || rightTime === null || leftTime > nowMs || rightTime > nowMs) {
    return invalid('A broker exposure snapshot timestamp is invalid or in the future.');
  }
  const snapshotSkewMs = Math.abs(leftTime - rightTime);
  const maxSnapshotAgeMs = Math.max(nowMs - leftTime, nowMs - rightTime);
  if (maxSnapshotAgeMs > maxAgeMs || snapshotSkewMs > maxSnapshotSkewMs) {
    return invalid('Broker exposure snapshots are stale or too far apart for a coherent combined assessment.');
  }
  const currencies = new Map<string, { grossStopRisk: number; exposureCount: number; buyRisk: number; sellRisk: number; mt5Risk: number; ctraderRisk: number }>();
  const seen = new Set<string>();
  const providerExposureCounts = { MT5: 0, CTRADER: 0 };
  for (const snapshot of [left, right]) {
    for (const [index, raw] of snapshot.exposures.entries()) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid(snapshot.provider + ' exposure ' + (index + 1) + ' is malformed.');
      const row = raw as Record<string, unknown>;
      const kind = row.kind;
      const id = typeof row.id === 'string' ? row.id.trim() : '';
      const symbol = typeof row.symbol === 'string' ? row.symbol.trim().toUpperCase() : '';
      const side = row.side === 'BUY' || row.side === 1 || row.side === '1' ? 'BUY'
        : row.side === 'SELL' || row.side === 2 || row.side === '2' ? 'SELL' : null;
      const risk = row.riskAtStop;
      const key = snapshot.provider + ':' + snapshot.accountId + ':' + String(kind) + ':' + id;
      if ((kind !== 'POSITION' && kind !== 'ORDER') || !id || seen.has(key) ||
          !/^[A-Z]{6}(?:[._-][A-Z0-9]+)?$/.test(symbol) || !side ||
          typeof risk !== 'number' || !Number.isFinite(risk) || risk <= 0) {
        return invalid(snapshot.provider + ' exposure ' + (index + 1) + ' has invalid or duplicate identity, pair, direction or stop-risk evidence.');
      }
      seen.add(key);
      providerExposureCounts[snapshot.provider] += 1;
      const base = symbol.slice(0, 3);
      const quote = symbol.slice(3, 6);
      for (const [currency, direction] of [[base, side === 'BUY' ? 'buyRisk' : 'sellRisk'], [quote, side === 'BUY' ? 'sellRisk' : 'buyRisk']] as const) {
        const item = currencies.get(currency) ?? { grossStopRisk: 0, exposureCount: 0, buyRisk: 0, sellRisk: 0, mt5Risk: 0, ctraderRisk: 0 };
        item.grossStopRisk += risk;
        item.exposureCount += 1;
        item[direction] += risk;
        item[snapshot.provider === 'MT5' ? 'mt5Risk' : 'ctraderRisk'] += risk;
        if (![item.grossStopRisk, item.buyRisk, item.sellRisk, item.mt5Risk, item.ctraderRisk].every(Number.isFinite)) {
          return invalid('Combined currency-leg risk aggregation exceeded safe numeric range.');
        }
        currencies.set(currency, item);
      }
    }
  }
  const rows = Array.from(currencies.entries()).map(([currency, value]) => ({
    currency, grossStopRisk: value.grossStopRisk, exposureCount: value.exposureCount,
    buyRisk: value.buyRisk, sellRisk: value.sellRisk,
    mt5Risk: value.mt5Risk, ctraderRisk: value.ctraderRisk
  })).sort((a, b) => b.grossStopRisk - a.grossStopRisk || a.currency.localeCompare(b.currency));
  return {
    ready: true as const, status: 'ASSESSED' as const,
    ownerUserId: left.ownerUserId, portfolioRef: left.portfolioRef,
    accountCurrency: left.accountCurrency, snapshotSkewMs, maxSnapshotAgeMs,
    providerExposureCounts, exposureCount: providerExposureCounts.MT5 + providerExposureCounts.CTRADER,
    currencyCount: rows.length, currencies: rows, nettingApplied: false as const,
    reason: 'Fresh, owner-scoped MT5 and cTrader stop-risk inventories were combined in the same account currency. Broker exposures are source-scoped and no opposing currency legs are netted.',
    readOnly: true as const, reconciliationApplied: false as const,
    tradingReady: false as const, executionEnabled: false as const
  };
}
