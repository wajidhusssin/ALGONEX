export interface PortfolioRiskPosition {
  symbol: string;
  riskAmount: number;
}

export interface PortfolioRiskGuardInput {
  equity: number;
  openPositions: PortfolioRiskPosition[];
  proposedPosition: PortfolioRiskPosition;
  maxPortfolioRiskPercent: number;
  maxSymbolRiskPercent: number;
  dailyLossPercent: number;
  dailyLossLimitPercent: number;
  drawdownPercent: number;
  maxDrawdownPercent: number;
  maxOpenPositions: number;
  marketDataAgeMs: number;
  maxMarketDataAgeMs: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const normalizeSymbol = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const symbol = value.trim().toUpperCase();
  return /^[A-Z0-9._-]{1,32}$/.test(symbol) ? symbol : null;
};

/**
 * Pure, fail-closed portfolio preflight. Risk amounts must already be expressed
 * in the account's equity currency by the caller. This function never places,
 * modifies, or closes orders.
 */
export function assessPortfolioRiskGuard(input: unknown) {
  if (!isRecord(input)) {
    return { ready: false as const, allowed: false as const, reasons: ['INVALID_INPUT'], metrics: null, executionEnabled: false as const };
  }

  const openPositions = input.openPositions;
  const proposedPosition = input.proposedPosition;
  const numericFields = [
    'equity', 'maxPortfolioRiskPercent', 'maxSymbolRiskPercent',
    'dailyLossPercent', 'dailyLossLimitPercent', 'drawdownPercent',
    'maxDrawdownPercent', 'maxOpenPositions', 'marketDataAgeMs',
    'maxMarketDataAgeMs'
  ] as const;
  if (!numericFields.every(key => isFiniteNumber(input[key])) ||
      !Array.isArray(openPositions) || openPositions.length > 1000 ||
      !isRecord(proposedPosition)) {
    return { ready: false as const, allowed: false as const, reasons: ['INVALID_INPUT'], metrics: null, executionEnabled: false as const };
  }

  const equity = input.equity as number;
  const maxPortfolioRiskPercent = input.maxPortfolioRiskPercent as number;
  const maxSymbolRiskPercent = input.maxSymbolRiskPercent as number;
  const dailyLossPercent = input.dailyLossPercent as number;
  const dailyLossLimitPercent = input.dailyLossLimitPercent as number;
  const drawdownPercent = input.drawdownPercent as number;
  const maxDrawdownPercent = input.maxDrawdownPercent as number;
  const maxOpenPositions = input.maxOpenPositions as number;
  const marketDataAgeMs = input.marketDataAgeMs as number;
  const maxMarketDataAgeMs = input.maxMarketDataAgeMs as number;

  if (equity <= 0 || maxPortfolioRiskPercent <= 0 || maxPortfolioRiskPercent > 100 ||
      maxSymbolRiskPercent <= 0 || maxSymbolRiskPercent > maxPortfolioRiskPercent ||
      dailyLossPercent < 0 || dailyLossLimitPercent <= 0 || dailyLossLimitPercent > 100 ||
      drawdownPercent < 0 || maxDrawdownPercent <= 0 || maxDrawdownPercent > 100 ||
      !Number.isSafeInteger(maxOpenPositions) || maxOpenPositions < 1 || maxOpenPositions > 100 ||
      !Number.isSafeInteger(marketDataAgeMs) || marketDataAgeMs < 0 ||
      !Number.isSafeInteger(maxMarketDataAgeMs) || maxMarketDataAgeMs < 1) {
    return { ready: false as const, allowed: false as const, reasons: ['INVALID_LIMITS_OR_METRICS'], metrics: null, executionEnabled: false as const };
  }

  const readPosition = (value: unknown): { symbol: string; riskAmount: number } | null => {
    if (!isRecord(value)) return null;
    const symbol = normalizeSymbol(value.symbol);
    if (!symbol || !isFiniteNumber(value.riskAmount) || value.riskAmount <= 0) return null;
    return { symbol, riskAmount: value.riskAmount };
  };

  const existing = openPositions.map(readPosition);
  const proposed = readPosition(proposedPosition);
  if (existing.some(position => position === null) || !proposed) {
    return { ready: false as const, allowed: false as const, reasons: ['INVALID_POSITION_RISK'], metrics: null, executionEnabled: false as const };
  }

  const positions = existing as Array<{ symbol: string; riskAmount: number }>;
  const totalRiskAmount = positions.reduce((sum, position) => sum + position.riskAmount, proposed.riskAmount);
  const symbolRiskAmount = positions
    .filter(position => position.symbol === proposed.symbol)
    .reduce((sum, position) => sum + position.riskAmount, proposed.riskAmount);

  if (!Number.isFinite(totalRiskAmount) || !Number.isFinite(symbolRiskAmount)) {
    return { ready: false as const, allowed: false as const, reasons: ['RISK_TOTAL_OVERFLOW'], metrics: null, executionEnabled: false as const };
  }

  const totalRiskPercent = totalRiskAmount / equity * 100;
  const symbolRiskPercent = symbolRiskAmount / equity * 100;
  if (!Number.isFinite(totalRiskPercent) || !Number.isFinite(symbolRiskPercent)) {
    return { ready: false as const, allowed: false as const, reasons: ['RISK_PERCENT_OVERFLOW'], metrics: null, executionEnabled: false as const };
  }

  const reasons: string[] = [];
  if (positions.length + 1 > maxOpenPositions) reasons.push('MAX_OPEN_POSITIONS');
  if (totalRiskPercent > maxPortfolioRiskPercent) reasons.push('MAX_PORTFOLIO_RISK');
  if (symbolRiskPercent > maxSymbolRiskPercent) reasons.push('MAX_SYMBOL_RISK');
  if (dailyLossPercent >= dailyLossLimitPercent) reasons.push('DAILY_LOSS_LIMIT_REACHED');
  if (drawdownPercent >= maxDrawdownPercent) reasons.push('MAX_DRAWDOWN_REACHED');
  if (marketDataAgeMs > maxMarketDataAgeMs) reasons.push('STALE_MARKET_DATA');

  return {
    ready: true as const,
    allowed: reasons.length === 0,
    reasons,
    metrics: {
      openPositionsAfterProposal: positions.length + 1,
      totalRiskAmount,
      totalRiskPercent,
      symbolRiskAmount,
      symbolRiskPercent,
      dailyLossPercent,
      drawdownPercent,
      marketDataAgeMs
    },
    executionEnabled: false as const
  };
}
