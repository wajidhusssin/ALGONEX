import type { CTraderDealHistoryRecord } from './ctraderDealHistory.ts';
import { resolveCTraderBotAttribution } from './ctraderPositionAttribution.ts';

export interface CTraderPositionHistorySummary {
  positionId: string;
  symbolId: string;
  symbol: string | null;
  side: 'BUY' | 'SELL' | 'UNKNOWN';
  status: 'OPEN' | 'CLOSED' | 'INCOMPLETE' | 'INVALID';
  openedAtMs: number | null;
  closedAtMs: number | null;
  openedVolumeProtocolCents: string;
  closedVolumeProtocolCents: string;
  remainingVolumeProtocolCents: string | null;
  averageEntryPrice: number | null;
  averageExitPrice: number | null;
  realizedGrossProfit: number | null;
  realizedNetProfitBeforeConversionFee: number | null;
  realizedSwap: number | null;
  closeCommission: number | null;
  pnlConversionFee: number | null;
  dealCommission: number | null;
  label: string | null;
  comment: string | null;
  botStrategyId: string | null;
  botAttributionStatus: 'MATCHED' | 'UNATTRIBUTED' | 'AMBIGUOUS';
  historyComplete: boolean;
  issues: string[];
}

export interface CTraderBotPositionPerformance {
  strategyId: string;
  positionCount: number;
  closedPositionCount: number;
  openPositionCount: number;
  incompletePositionCount: number;
  invalidPositionCount: number;
  realizedGrossProfit: number | null;
  netProfitBeforeConversionFee: number | null;
  realizedSwap: number | null;
  closeCommission: number | null;
  pnlConversionFee: number | null;
  dealCommission: number | null;
  netPnl: null;
  winRate: null;
  profitFactor: null;
  preConversionFeeWinRatePercent: number | null;
  preConversionFeeProfitFactor: number | null;
  preConversionFeeAnalyticsReady: boolean;
  analyticsBasis: 'CLOSED_POSITION_NET_BEFORE_CONVERSION_FEE_EXCLUDING_SEPARATE_DEAL_COMMISSION' | null;
  monthlyPreConversionPerformance: Array<{
    monthUtc: string;
    closedPositionCount: number;
    netProfitBeforeConversionFee: number | null;
    winRatePercent: number | null;
    profitFactor: number | null;
    ready: boolean;
  }>;
  analyticsReady: false;
}

export interface CTraderPositionHistoryAggregation {
  positions: CTraderPositionHistorySummary[];
  botPerformance: CTraderBotPositionPerformance[];
  positionCount: number;
  closedPositionCount: number;
  openPositionCount: number;
  incompletePositionCount: number;
  invalidPositionCount: number;
  analyticsReady: false;
  note: string;
}

function sumProtocolVolumes(values: string[]): bigint {
  return values.reduce((sum, value) => sum + BigInt(value), 0n);
}

function weightedExecutionPrice(records: CTraderDealHistoryRecord[], volumeFor: (record: CTraderDealHistoryRecord) => string | null): number | null {
  let totalVolume = 0n;
  let weightedPrice = 0;
  for (const record of records) {
    const rawVolume = volumeFor(record);
    if (rawVolume === null || record.executionPrice === null) return null;
    const volume = BigInt(rawVolume);
    const numericVolume = Number(volume);
    if (!Number.isSafeInteger(numericVolume)) return null;
    totalVolume += volume;
    weightedPrice += record.executionPrice * numericVolume;
  }
  const denominator = Number(totalVolume);
  if (denominator <= 0 || !Number.isSafeInteger(denominator) || !Number.isFinite(weightedPrice)) return null;
  const average = weightedPrice / denominator;
  return Number.isFinite(average) && average > 0 ? average : null;
}

function sumKnownMoney(values: Array<number | null>): number | null {
  if (values.length === 0 || values.some(value => value === null)) return null;
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return Number.isFinite(total) ? total : null;
}

function uniqueMetadata(values: Array<string | null>, field: string, issues: string[]): string | null {
  const unique = [...new Set(values.filter((value): value is string => Boolean(value)))];
  if (unique.length > 1) {
    issues.push(`Conflicting ${field} values exist across entry deals.`);
    return null;
  }
  return unique[0] || null;
}


function sumPositionMoney(
  positions: CTraderPositionHistorySummary[],
  field: 'realizedGrossProfit' | 'realizedSwap' | 'closeCommission' | 'pnlConversionFee'
): number | null {
  if (positions.length === 0 || positions.some(position => !position.historyComplete || position.status === 'INVALID' || position.status === 'INCOMPLETE')) return null;
  const closed = positions.filter(position => BigInt(position.closedVolumeProtocolCents) > 0n);
  if (closed.length === 0) return 0;
  if (closed.some(position => position[field] === null)) return null;
  const total = closed.reduce((sum, position) => sum + (position[field] ?? 0), 0);
  return Number.isFinite(total) ? total : null;
}

export function aggregateCTraderBotPositionPerformance(
  positions: CTraderPositionHistorySummary[],
  strategyIds: string[]
): CTraderBotPositionPerformance[] {
  return [...new Set(strategyIds)].filter(id => /^[A-Za-z0-9_-]{1,100}$/.test(id)).map(strategyId => {
    const attributed = positions.filter(position => position.botStrategyId === strategyId);
    const count = (status: CTraderPositionHistorySummary['status']) => attributed.filter(position => position.status === status).length;
    const complete = attributed.length > 0 && attributed.every(position =>
      position.historyComplete && position.status !== 'INVALID' && position.status !== 'INCOMPLETE'
    );
    const dealCommission = !complete || attributed.some(position => position.dealCommission === null)
      ? null
      : attributed.reduce((sum, position) => sum + (position.dealCommission ?? 0), 0);
    const closedPositions = attributed.filter(position => position.status === 'CLOSED');
    const closedResultsReady = complete && closedPositions.length > 0 &&
      closedPositions.every(position => typeof position.realizedNetProfitBeforeConversionFee === 'number' &&
        Number.isFinite(position.realizedNetProfitBeforeConversionFee));
    const closedResults = closedResultsReady
      ? closedPositions.map(position => position.realizedNetProfitBeforeConversionFee as number)
      : [];
    const preConversionWinners = closedResults.filter(value => value > 0);
    const preConversionLosers = closedResults.filter(value => value < 0);
    const preConversionWinningTotal = preConversionWinners.reduce((sum, value) => sum + value, 0);
    const preConversionLosingTotal = preConversionLosers.reduce((sum, value) => sum + Math.abs(value), 0);
    const preConversionMetricsReady = closedResultsReady &&
      Number.isFinite(preConversionWinningTotal) && Number.isFinite(preConversionLosingTotal);
    const monthlyGroups = new Map<string, number[]>();
    const monthlyHistoryReady = complete && closedPositions.length > 0 && closedPositions.every(position => {
      if (!Number.isSafeInteger(position.closedAtMs) ||
          typeof position.realizedNetProfitBeforeConversionFee !== 'number' ||
          !Number.isFinite(position.realizedNetProfitBeforeConversionFee)) return false;
      const timestamp = new Date(position.closedAtMs as number).getTime();
      return Number.isFinite(timestamp);
    });
    if (monthlyHistoryReady) {
      for (const position of closedPositions) {
        const monthUtc = new Date(position.closedAtMs as number).toISOString().slice(0, 7);
        const values = monthlyGroups.get(monthUtc) || [];
        values.push(position.realizedNetProfitBeforeConversionFee as number);
        monthlyGroups.set(monthUtc, values);
      }
    }
    const monthlyPreConversionPerformance = [...monthlyGroups.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .slice(-12)
      .map(([monthUtc, values]) => {
        const wins = values.filter(value => value > 0);
        const losses = values.filter(value => value < 0);
        const netProfit = values.reduce((sum, value) => sum + value, 0);
        const grossWins = wins.reduce((sum, value) => sum + value, 0);
        const grossLosses = losses.reduce((sum, value) => sum + Math.abs(value), 0);
        const factor = grossLosses > 0 ? grossWins / grossLosses : null;
        const ready = values.length > 0 && [netProfit, grossWins, grossLosses].every(Number.isFinite) &&
          (factor === null || Number.isFinite(factor));
        return {
          monthUtc,
          closedPositionCount: values.length,
          netProfitBeforeConversionFee: ready ? netProfit : null,
          winRatePercent: ready ? wins.length / values.length * 100 : null,
          profitFactor: ready && factor !== null && Number.isFinite(factor) ? factor : null,
          ready
        };
      });
    return {
      strategyId,
      positionCount: attributed.length,
      closedPositionCount: count('CLOSED'),
      openPositionCount: count('OPEN'),
      incompletePositionCount: count('INCOMPLETE'),
      invalidPositionCount: count('INVALID'),
      realizedGrossProfit: sumPositionMoney(attributed, 'realizedGrossProfit'),
      netProfitBeforeConversionFee: !complete || attributed.filter(position => position.status === 'CLOSED').length === 0 ||
        attributed.some(position => position.status === 'CLOSED' && position.realizedNetProfitBeforeConversionFee === null)
        ? null
        : attributed.filter(position => position.status === 'CLOSED').reduce((sum, position) => sum + (position.realizedNetProfitBeforeConversionFee ?? 0), 0),
      realizedSwap: sumPositionMoney(attributed, 'realizedSwap'),
      closeCommission: sumPositionMoney(attributed, 'closeCommission'),
      pnlConversionFee: sumPositionMoney(attributed, 'pnlConversionFee'),
      dealCommission: Number.isFinite(dealCommission as number) ? dealCommission : null,
      netPnl: null,
      winRate: null,
      profitFactor: null,
      preConversionFeeWinRatePercent: preConversionMetricsReady ? preConversionWinners.length / closedResults.length * 100 : null,
      preConversionFeeProfitFactor: !preConversionMetricsReady || preConversionLosingTotal === 0 ||
        !Number.isFinite(preConversionWinningTotal / preConversionLosingTotal)
        ? null : preConversionWinningTotal / preConversionLosingTotal,
      preConversionFeeAnalyticsReady: preConversionMetricsReady,
      analyticsBasis: preConversionMetricsReady
        ? 'CLOSED_POSITION_NET_BEFORE_CONVERSION_FEE_EXCLUDING_SEPARATE_DEAL_COMMISSION' as const : null,
      monthlyPreConversionPerformance,
      analyticsReady: false
    };
  });
}

/**
 * Reconciles deal volume by cTrader position ID, including partial closes.
 * It computes cTrader net profit before conversion fee from close-detail gross
 * profit + swap + close commission. Deal-level commission and conversion fee
 * remain separate; after-conversion net P/L and win-rate are not inferred.
 */
export function aggregateCTraderPositionDeals(
  records: CTraderDealHistoryRecord[],
  hasMore: boolean,
  strategyIds: string[] = []
): CTraderPositionHistoryAggregation {
  const groups = new Map<string, CTraderDealHistoryRecord[]>();
  for (const record of records) {
    const group = groups.get(record.positionId) || [];
    group.push(record);
    groups.set(record.positionId, group);
  }
  const positions: CTraderPositionHistorySummary[] = [];
  for (const [positionId, group] of groups) {
    const ordered = [...group].sort((a, b) => a.executionTimestampMs - b.executionTimestampMs || a.dealId.localeCompare(b.dealId));
    const executed = ordered.filter(record =>
      (record.status === 'FILLED' || record.status === 'PARTIALLY_FILLED') &&
      BigInt(record.filledVolumeProtocolCents) > 0n
    );
    const entryDeals = executed.filter(record => record.close === null);
    const closeDeals = executed.filter(record => record.close !== null);
    const issues: string[] = [];
    if (executed.length === 0) issues.push('No filled execution volume is available for this position.');
    if (entryDeals.length === 0) issues.push('The entry deals for this position are missing from the returned history.');
    const symbols = [...new Set(ordered.map(record => record.symbolId))];
    if (symbols.length !== 1) issues.push('The position contains inconsistent broker symbol IDs.');
    const entrySides = [...new Set(entryDeals.map(record => record.tradeSide))];
    if (entrySides.length !== 1) issues.push('The position contains inconsistent entry directions.');
    const side = entrySides.length === 1 ? entrySides[0] : 'UNKNOWN';
    if (side !== 'UNKNOWN' && closeDeals.some(record => record.tradeSide === side)) {
      issues.push('A closing deal does not have the opposite side to its entry position.');
    }
    const openedVolume = sumProtocolVolumes(entryDeals.map(record => record.filledVolumeProtocolCents));
    const closeVolumeValues = closeDeals.map(record => record.close?.closedVolumeProtocolCents || record.filledVolumeProtocolCents);
    const closedVolume = sumProtocolVolumes(closeVolumeValues);
    if (closeDeals.some(record => record.close?.closedVolumeProtocolCents &&
        record.close.closedVolumeProtocolCents !== record.filledVolumeProtocolCents)) {
      issues.push('Broker close-volume detail does not match the filled deal volume.');
    }
    if (closedVolume > openedVolume) issues.push('Reconciled closing volume exceeds the recorded entry volume.');
    const remainingVolume = closedVolume <= openedVolume ? openedVolume - closedVolume : null;
    const labels = uniqueMetadata(entryDeals.map(record => record.label), 'label', issues);
    const comments = uniqueMetadata(entryDeals.map(record => record.comment), 'comment', issues);
    const botAttribution = resolveCTraderBotAttribution(labels, strategyIds);
    const historyComplete = !hasMore;
    let status: CTraderPositionHistorySummary['status'];
    if (!historyComplete) status = 'INCOMPLETE';
    else if (issues.length > 0) status = 'INVALID';
    else if (remainingVolume === 0n) status = 'CLOSED';
    else status = 'OPEN';
    const closeDetails = closeDeals.map(record => record.close!);
    positions.push({
      positionId,
      symbolId: symbols.length === 1 ? symbols[0] : '',
      symbol: ordered.every(record => record.symbol === ordered[0]?.symbol) ? ordered[0]?.symbol ?? null : null,
      side,
      status,
      openedAtMs: entryDeals.length ? Math.min(...entryDeals.map(record => record.executionTimestampMs)) : null,
      closedAtMs: closeDeals.length ? Math.max(...closeDeals.map(record => record.executionTimestampMs)) : null,
      openedVolumeProtocolCents: openedVolume.toString(),
      closedVolumeProtocolCents: closedVolume.toString(),
      remainingVolumeProtocolCents: remainingVolume?.toString() ?? null,
      averageEntryPrice: weightedExecutionPrice(entryDeals, record => record.filledVolumeProtocolCents),
      averageExitPrice: weightedExecutionPrice(closeDeals, record => record.close?.closedVolumeProtocolCents || record.filledVolumeProtocolCents),
      realizedGrossProfit: sumKnownMoney(closeDetails.map(detail => detail.grossProfit)),
      realizedNetProfitBeforeConversionFee: closeDetails.length === 0 ? 0 : sumKnownMoney(closeDetails.map(detail =>
        detail.grossProfit === null || detail.swap === null || detail.commission === null
          ? null : detail.grossProfit + detail.swap + detail.commission
      )),
      realizedSwap: sumKnownMoney(closeDetails.map(detail => detail.swap)),
      closeCommission: sumKnownMoney(closeDetails.map(detail => detail.commission)),
      pnlConversionFee: sumKnownMoney(closeDetails.map(detail => detail.pnlConversionFee)),
      dealCommission: sumKnownMoney(executed.map(record => record.dealCommission)),
      label: labels,
      comment: comments,
      botStrategyId: botAttribution.strategyId,
      botAttributionStatus: botAttribution.status,
      historyComplete,
      issues
    });
  }
  positions.sort((a, b) => (b.closedAtMs ?? b.openedAtMs ?? 0) - (a.closedAtMs ?? a.openedAtMs ?? 0));
  const count = (status: CTraderPositionHistorySummary['status']) => positions.filter(position => position.status === status).length;
  return {
    positions,
    botPerformance: aggregateCTraderBotPositionPerformance(positions, strategyIds),
    positionCount: positions.length,
    closedPositionCount: count('CLOSED'),
    openPositionCount: count('OPEN'),
    incompletePositionCount: count('INCOMPLETE'),
    invalidPositionCount: count('INVALID'),
    analyticsReady: false,
    note: 'Position volume is reconciled by broker position ID, including partial closes. cTrader net profit before conversion fee is gross profit plus swap plus close commission; conversion fee and deal-level commission remain separately reported. Pre-conversion win rate and profit factor are calculated only from complete closed positions; they exclude conversion fees and separately reported deal-level commissions. Fully netted after-fee analytics remain withheld.'
  };
}
