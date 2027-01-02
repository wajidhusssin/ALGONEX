import {
  MAX_COMBINED_RISK_PCT,
  type AccountMode,
  type AccountSnapshotRecord,
  type CommandAction,
  type GatewayGlobalState,
  type OrderRecord,
  type OrderSide,
  type PositionRecord,
  type RiskEvaluationResult,
  type SymbolSpecRecord
} from './types.ts';

export interface RiskCheckInput {
  account: AccountSnapshotRecord;
  requestedEnvironment: AccountMode;
  action: CommandAction;
  symbol: string;
  side?: OrderSide;
  volume?: number;
  price?: number;
  stopLoss?: number;
  ticket?: string;
  positions: PositionRecord[];
  orders: OrderRecord[];
  symbols: SymbolSpecRecord[];
  globalState: GatewayGlobalState;
}

function calcExposureCurrency(
  entryPrice: number,
  stopLoss: number,
  volume: number,
  spec: SymbolSpecRecord | undefined
): number | null {
  if (!spec || spec.tickSize <= 0 || spec.tickValue <= 0) {
    return null;
  }
  if (!stopLoss || stopLoss <= 0 || entryPrice <= 0 || volume <= 0) {
    return null;
  }
  const distance = Math.abs(entryPrice - stopLoss);
  const ticks = distance / spec.tickSize;
  const risk = ticks * spec.tickValue * volume;
  return Number.isFinite(risk) && risk >= 0 ? risk : null;
}

function roundPct(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Immutable server-side risk engine.
 * MAX_COMBINED_RISK_PCT = 2.0% cannot be overridden by any role, strategy, AI draft, or API payload.
 */
export function evaluateCommandRisk(input: RiskCheckInput): RiskEvaluationResult {
  const details: string[] = [];
  const { account, requestedEnvironment, action, symbol, side, volume, price, stopLoss, ticket, positions, orders, symbols, globalState } = input;
  const equity = account.equity > 0 ? account.equity : account.balance;
  const isSafeManagement = action === 'CLOSE_POSITION' || action === 'CANCEL_ORDER';

  const reject = (
    reason: string,
    existingPosPct = 0,
    existingPendPct = 0,
    proposedPct = 0
  ): RiskEvaluationResult => ({
    allowed: false,
    reason,
    maxCombinedRiskPct: MAX_COMBINED_RISK_PCT,
    existingPositionsRiskPct: roundPct(existingPosPct),
    existingPendingRiskPct: roundPct(existingPendPct),
    proposedOrderRiskPct: roundPct(proposedPct),
    projectedCombinedRiskPct: roundPct(existingPosPct + existingPendPct + proposedPct),
    equityUsed: equity,
    details
  });

  // 1. Environment mismatch check against connector-reported MT5 accountMode
  if (requestedEnvironment !== account.accountMode) {
    return reject(
      `Environment mismatch: command requested ${requestedEnvironment} but connector reports MT5 accountMode=${account.accountMode}.`
    );
  }

  // 3. Emergency Stop check (highest priority)
  if (globalState.emergencyStop && !isSafeManagement) {
    return reject(
      `Emergency Stop is ACTIVE server-side${globalState.emergencyStopReason ? ` (${globalState.emergencyStopReason})` : ''}. Only safe close/cancel actions are allowed.`
    );
  }

  // Safe management actions (close/cancel) bypass exposure increase check
  if (isSafeManagement) {
    details.push('Safe risk-reducing management action allowed under current safety state.');
    return {
      allowed: true,
      reason: 'Safe management action permitted.',
      maxCombinedRiskPct: MAX_COMBINED_RISK_PCT,
      existingPositionsRiskPct: 0,
      existingPendingRiskPct: 0,
      proposedOrderRiskPct: 0,
      projectedCombinedRiskPct: 0,
      equityUsed: equity,
      details
    };
  }

  if (equity <= 0) {
    return reject('Account equity must be greater than zero to evaluate risk exposure.');
  }

  const symbolMap = new Map<string, SymbolSpecRecord>();
  for (const s of symbols) {
    symbolMap.set(s.symbol.toUpperCase(), s);
  }

  // For position modifications, identify exactly one account-scoped target position.
  const ticketMatches = action === 'MODIFY_POSITION' ? positions.filter((pos) => pos.ticket === ticket) : [];
  const modifiedPosition = action === 'MODIFY_POSITION' && ticketMatches.length === 1 &&
    ticketMatches[0].symbol.toUpperCase() === symbol.toUpperCase()
    ? ticketMatches[0]
    : undefined;
  if (action === 'MODIFY_POSITION' && (!ticket || !modifiedPosition)) {
    return reject('Position modification requires an existing position ticket matching the requested symbol.');
  }

  // 4. Sum existing open positions risk, excluding the target while evaluating its replacement SL.
  let existingPosRiskCurrency = 0;
  for (const pos of positions) {
    if (action === 'MODIFY_POSITION' && pos.ticket === modifiedPosition?.ticket) continue;
    const spec = symbolMap.get(pos.symbol.toUpperCase());
    if (!pos.stopLoss || pos.stopLoss <= 0) {
      details.push(`Open position #${pos.ticket} (${pos.symbol}) has NO Stop Loss; combined risk cannot be guaranteed safe.`);
      return reject(
        `Existing open position #${pos.ticket} (${pos.symbol}) lacks a Stop Loss. Risk engine blocks new exposure until protected.`
      );
    }
    const riskCur = calcExposureCurrency(pos.openPrice, pos.stopLoss, pos.volume, spec);
    if (riskCur === null) {
      return reject(
        `Missing verified MT5 symbol specifications for open position #${pos.ticket} (${pos.symbol}).`
      );
    }
    existingPosRiskCurrency += riskCur;
    if (!Number.isFinite(existingPosRiskCurrency)) return reject('Existing position risk total exceeds safe numeric limits.');
  }

  // 5. Sum existing pending orders risk
  let existingPendRiskCurrency = 0;
  for (const ord of orders) {
    const spec = symbolMap.get(ord.symbol.toUpperCase());
    if (!ord.stopLoss || ord.stopLoss <= 0) {
      details.push(`Pending order #${ord.ticket} (${ord.symbol}) has NO Stop Loss.`);
      return reject(
        `Existing pending order #${ord.ticket} (${ord.symbol}) lacks a Stop Loss. Risk engine blocks new exposure until protected.`
      );
    }
    const riskCur = calcExposureCurrency(ord.openPrice, ord.stopLoss, ord.volume, spec);
    if (riskCur === null) {
      return reject(
        `Missing verified MT5 symbol specifications for pending order #${ord.ticket} (${ord.symbol}).`
      );
    }
    existingPendRiskCurrency += riskCur;
    if (!Number.isFinite(existingPendRiskCurrency)) return reject('Pending order risk total exceeds safe numeric limits.');
  }

  const existingPosPct = (existingPosRiskCurrency / equity) * 100;
  const existingPendPct = (existingPendRiskCurrency / equity) * 100;

  // 6. Calculate proposed order exposure
  const targetSpec = symbolMap.get(symbol.toUpperCase());
  if (!targetSpec || targetSpec.tickSize <= 0 || targetSpec.tickValue <= 0) {
    return reject(
      `Missing genuine MT5 symbol specification (tickSize/tickValue) for ${symbol}. Wait for connector sync.`,
      existingPosPct,
      existingPendPct,
      0
    );
  }

  if (action === 'MODIFY_POSITION') {
    const target = modifiedPosition!;
    if (!stopLoss || !Number.isFinite(stopLoss) || stopLoss <= 0) {
      return reject('Stop Loss cannot be removed or set to zero on position modification.', existingPosPct, existingPendPct, 0);
    }
    if (!Number.isFinite(target.openPrice) || target.openPrice <= 0 ||
        !Number.isFinite(target.volume) || target.volume <= 0 ||
        !['BUY', 'SELL'].includes(target.side)) {
      return reject('Target position data is invalid; Stop Loss modification is blocked.', existingPosPct, existingPendPct, 0);
    }
    if (target.stopLoss > 0) {
      const loosensRisk = target.side === 'BUY' ? stopLoss < target.stopLoss : stopLoss > target.stopLoss;
      if (loosensRisk) {
        return reject('Stop Loss modification may not move the existing Stop Loss farther from breakeven.', existingPosPct, existingPendPct, 0);
      }
    }
    const isBuyPosition = target.side === 'BUY';
    const adverseDistance = isBuyPosition
      ? Math.max(0, target.openPrice - stopLoss)
      : Math.max(0, stopLoss - target.openPrice);
    const proposedRiskCurrency = calcExposureCurrency(
      target.openPrice,
      isBuyPosition ? target.openPrice - adverseDistance : target.openPrice + adverseDistance,
      target.volume,
      targetSpec
    );
    if (proposedRiskCurrency === null) {
      return reject('Unable to calculate the modified position risk from verified symbol specifications.', existingPosPct, existingPendPct, 0);
    }
    const proposedPct = (proposedRiskCurrency / equity) * 100;
    const projectedCombinedPct = existingPosPct + existingPendPct + proposedPct;
    if (!Number.isFinite(projectedCombinedPct) || projectedCombinedPct > MAX_COMBINED_RISK_PCT + 1e-9) {
      return reject('Modified position would exceed the immutable 2.0% combined open-risk ceiling.', existingPosPct, existingPendPct, proposedPct);
    }
    details.push(
      `Position #${target.ticket} revised Stop Loss risk: ${roundPct(proposedPct)}%`,
      `Projected combined risk after modification: ${roundPct(projectedCombinedPct)}% (ceiling: ${MAX_COMBINED_RISK_PCT.toFixed(2)}%)`
    );
    return {
      allowed: true,
      reason: 'Position Stop Loss modification passed non-loosening and combined-risk validation.',
      maxCombinedRiskPct: MAX_COMBINED_RISK_PCT,
      existingPositionsRiskPct: roundPct(existingPosPct),
      existingPendingRiskPct: roundPct(existingPendPct),
      proposedOrderRiskPct: roundPct(proposedPct),
      projectedCombinedRiskPct: roundPct(projectedCombinedPct),
      equityUsed: equity,
      details
    };
  }

  // PLACE_MARKET_ORDER or PLACE_PENDING_ORDER
  if (!side) {
    return reject('Order side is required.', existingPosPct, existingPendPct, 0);
  }
  if (!volume || volume <= 0) {
    return reject('Order volume must be greater than zero.', existingPosPct, existingPendPct, 0);
  }
  if (!stopLoss || stopLoss <= 0) {
    return reject('Stop Loss is mandatory for all new entry orders.', existingPosPct, existingPendPct, 0);
  }

  // Volume bounds check against broker spec
  if (volume < targetSpec.volumeMin || volume > targetSpec.volumeMax) {
    return reject(
      `Volume ${volume} outside broker bounds [${targetSpec.volumeMin}, ${targetSpec.volumeMax}] for ${symbol}.`,
      existingPosPct,
      existingPendPct,
      0
    );
  }

  const isBuy = side === 'BUY' || side === 'BUY_LIMIT' || side === 'BUY_STOP';
  const entryPrice = action === 'PLACE_PENDING_ORDER'
    ? (price || 0)
    : (isBuy ? targetSpec.ask : targetSpec.bid);

  if (!entryPrice || entryPrice <= 0) {
    return reject(`No valid entry price available for ${symbol}.`, existingPosPct, existingPendPct, 0);
  }

  if (isBuy && stopLoss >= entryPrice) {
    return reject(`BUY Stop Loss (${stopLoss}) must be below entry price (${entryPrice}).`, existingPosPct, existingPendPct, 0);
  }
  if (!isBuy && stopLoss <= entryPrice) {
    return reject(`SELL Stop Loss (${stopLoss}) must be above entry price (${entryPrice}).`, existingPosPct, existingPendPct, 0);
  }

  const proposedRiskCurrency = calcExposureCurrency(entryPrice, stopLoss, volume, targetSpec);
  if (proposedRiskCurrency === null) {
    return reject(`Unable to compute proposed risk exposure for ${symbol}.`, existingPosPct, existingPendPct, 0);
  }

  const proposedPct = (proposedRiskCurrency / equity) * 100;
  const projectedCombinedPct = existingPosPct + existingPendPct + proposedPct;

  details.push(
    `Equity: ${equity.toFixed(2)} ${account.currency}`,
    `Existing open positions risk: ${roundPct(existingPosPct)}%`,
    `Existing pending orders risk: ${roundPct(existingPendPct)}%`,
    `Proposed ${symbol} ${side} ${volume} lot risk: ${roundPct(proposedPct)}%`,
    `Projected combined risk: ${roundPct(projectedCombinedPct)}% (ceiling: ${MAX_COMBINED_RISK_PCT.toFixed(2)}%)`
  );

  if (projectedCombinedPct > MAX_COMBINED_RISK_PCT + 1e-9) {
    return reject(
      `Projected combined open risk (${roundPct(projectedCombinedPct).toFixed(2)}%) exceeds immutable ${MAX_COMBINED_RISK_PCT.toFixed(2)}% server ceiling.`,
      existingPosPct,
      existingPendPct,
      proposedPct
    );
  }

  return {
    allowed: true,
    reason: `Approved within immutable ${MAX_COMBINED_RISK_PCT.toFixed(2)}% combined open-risk ceiling.`,
    maxCombinedRiskPct: MAX_COMBINED_RISK_PCT,
    existingPositionsRiskPct: roundPct(existingPosPct),
    existingPendingRiskPct: roundPct(existingPendPct),
    proposedOrderRiskPct: roundPct(proposedPct),
    projectedCombinedRiskPct: roundPct(projectedCombinedPct),
    equityUsed: equity,
    details
  };
}
