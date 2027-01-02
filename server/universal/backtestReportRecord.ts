import { appendPersistedBacktestReportIntegrityInTransaction } from './persistedBacktestReportIntegrity.ts';

export interface BacktestReportRecordInput {
  ownerId: unknown;
  strategyId: unknown;
  idempotencyKey: unknown;
  snapshotId: unknown;
  strategyContentHash: unknown;
  symbol: unknown;
  timeframe: unknown;
  environment: unknown;
  accountCurrency: unknown;
  initialCapital: unknown;
  result: unknown;
  nowMs: unknown;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const HASH_PATTERN = /^[a-f0-9]{64}$/;
const TIMEFRAMES = new Set(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1']);
const MAX_TRADES = 5000;
const MAX_REPORT_BYTES = 512 * 1024;
const EPSILON = 1e-8;

export const BACKTEST_REPORTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS algonex_backtest_reports (
  run_id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  snapshot_id CHAR(64) NOT NULL CHECK (snapshot_id ~ '^[a-f0-9]{64}$'),
  strategy_content_hash CHAR(64) NOT NULL CHECK (strategy_content_hash ~ '^[a-f0-9]{64}$'),
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL CHECK (timeframe IN ('M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1')),
  environment TEXT NOT NULL CHECK (environment IN ('DEMO', 'REAL')),
  account_currency CHAR(3) NOT NULL CHECK (account_currency ~ '^[A-Z]{3}$'),
  initial_capital NUMERIC NOT NULL CHECK (initial_capital > 0),
  result_payload JSONB NOT NULL CHECK (octet_length(result_payload::text) <= 524288),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, idempotency_key)
)`;

export const BACKTEST_REPORTS_OWNER_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS algonex_backtest_reports_owner_strategy_time_idx
ON algonex_backtest_reports (user_id, strategy_id, created_at DESC, run_id DESC)
`;

function closeEnough(actual: number, expected: number) {
  return Math.abs(actual - expected) <= EPSILON * Math.max(1, Math.abs(actual), Math.abs(expected));
}

function plainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validates a completed, server-produced offline report before it is persisted.
 * This contract never starts a simulation, worker, broker command or order.
 */
export function validateBacktestReportRecord(input: BacktestReportRecordInput) {
  const errors: string[] = [];
  if (!plainObject(input)) return { valid: false as const, errors: ['Backtest report record must be an object.'], record: null };
  if (typeof input.ownerId !== 'string' || !ID_PATTERN.test(input.ownerId)) errors.push('Invalid report owner identity.');
  if (typeof input.strategyId !== 'string' || !ID_PATTERN.test(input.strategyId)) errors.push('Invalid strategy identity.');
  if (typeof input.idempotencyKey !== 'string' || !ID_PATTERN.test(input.idempotencyKey)) errors.push('Invalid report idempotency key.');
  if (typeof input.snapshotId !== 'string' || !HASH_PATTERN.test(input.snapshotId)) errors.push('Approved snapshot ID must be a SHA-256 hex digest.');
  if (typeof input.strategyContentHash !== 'string' || !HASH_PATTERN.test(input.strategyContentHash)) errors.push('Strategy content hash must be a SHA-256 hex digest.');
  if (typeof input.symbol !== 'string' || !/^[A-Z0-9._/-]{2,32}$/.test(input.symbol)) errors.push('Invalid broker symbol.');
  if (typeof input.timeframe !== 'string' || !TIMEFRAMES.has(input.timeframe)) errors.push('Unsupported report timeframe.');
  if (input.environment !== 'DEMO' && input.environment !== 'REAL') errors.push('Report environment must be broker-confirmed DEMO or REAL.');
  if (typeof input.accountCurrency !== 'string' || !/^[A-Z]{3}$/.test(input.accountCurrency)) errors.push('Account currency must be an ISO-style three-letter code.');
  if (typeof input.initialCapital !== 'number' || !Number.isFinite(input.initialCapital) || input.initialCapital <= 0) errors.push('Initial capital must be finite and positive.');
  if (!Number.isSafeInteger(input.nowMs) || (input.nowMs as number) <= 0) errors.push('A valid server timestamp is required.');
  if (!plainObject(input.result)) errors.push('Completed simulation result must be an object.');
  if (errors.length) return { valid: false as const, errors, record: null };

  const result = input.result as Record<string, any>;
  if (result.ready !== true || result.simulationCompleted !== true) errors.push('Only a successfully completed offline simulation can be stored.');
  if (result.eligibleForBacktest !== false || result.backtestingEnabled !== false || result.executionEnabled !== false) {
    errors.push('Stored report must preserve disabled eligibility, backtesting and execution gates.');
  }
  if (result.strategySnapshotId !== input.snapshotId || result.strategyContentHash !== input.strategyContentHash) {
    errors.push('Report does not match the exact approved snapshot and strategy content hash.');
  }
  if (result.symbol !== input.symbol || result.timeframe !== input.timeframe || result.environment !== input.environment ||
      result.accountCurrency !== input.accountCurrency) errors.push('Report symbol, timeframe, environment or account currency does not match its storage envelope.');
  if (!plainObject(result.metrics) || result.metrics.ready !== true) errors.push('A complete validated performance metrics object is required.');
  if (!Array.isArray(result.trades) || result.trades.length < 1 || result.trades.length > MAX_TRADES) {
    errors.push(`A report must contain between 1 and ${MAX_TRADES} closed trades.`);
  }
  if (errors.length) return { valid: false as const, errors, record: null };

  const metrics = result.metrics as Record<string, any>;
  const trades = result.trades as Array<Record<string, any>>;
  const numericMetrics = ['tradeCount', 'netProfit', 'endingEquity', 'returnPercent', 'winRatePercent',
    'expectancyPerTrade', 'maxDrawdownPercent', 'costs'];
  for (const key of numericMetrics) {
    if (typeof metrics[key] !== 'number' || !Number.isFinite(metrics[key])) errors.push(`Performance metric ${key} must be finite.`);
  }
  if (metrics.profitFactor !== null && (typeof metrics.profitFactor !== 'number' || !Number.isFinite(metrics.profitFactor) || metrics.profitFactor < 0)) {
    errors.push('Profit factor must be null or a finite non-negative number.');
  }
  if (!Array.isArray(metrics.equityCurve) || metrics.equityCurve.length !== trades.length) {
    errors.push('Equity curve must contain exactly one point per closed trade.');
  }
  if (errors.length) return { valid: false as const, errors, record: null };

  let previousExit = 0;
  let equity = input.initialCapital as number;
  let totalNet = 0;
  let totalCosts = 0;
  let wins = 0;
  let netWinningTrades = 0;
  let netLosingTrades = 0;
  let maxDrawdown = 0;
  const expectedCurve: Array<{ time: number; equity: number; drawdownPercent: number }> = [];
  let peak = equity;
  for (let index = 0; index < trades.length; index++) {
    const trade = trades[index];
    if (!plainObject(trade) || !Number.isSafeInteger(trade.exitTime) || trade.exitTime <= previousExit ||
        !Number.isSafeInteger(trade.entryTime) || trade.entryTime >= trade.exitTime ||
        !['LONG', 'SHORT'].includes(trade.direction) ||
        !['entryPrice', 'exitPrice', 'stopPrice', 'targetPrice', 'volumeLots', 'grossPnl', 'spreadCost', 'commissionCost', 'slippageCost'].every(key => typeof trade[key] === 'number' && Number.isFinite(trade[key])) ||
        trade.entryPrice <= 0 || trade.exitPrice <= 0 || trade.stopPrice <= 0 || trade.targetPrice <= 0 || trade.volumeLots <= 0 ||
        trade.spreadCost < 0 || trade.commissionCost < 0 || trade.slippageCost < 0) {
      errors.push(`Closed trade ${index + 1} has invalid identity, chronology, price, volume or ledger values.`);
      break;
    }
    previousExit = trade.exitTime;
    const net = trade.grossPnl - trade.spreadCost - trade.commissionCost - trade.slippageCost;
    equity += net;
    totalNet += net;
    totalCosts += trade.spreadCost + trade.commissionCost + trade.slippageCost;
    if (net > 0) { wins++; netWinningTrades += net; }
    else if (net < 0) netLosingTrades += Math.abs(net);
    if (![net, equity, totalNet, totalCosts].every(Number.isFinite) || equity <= 0) {
      errors.push(`Closed trade ${index + 1} causes invalid or exhausted equity.`);
      break;
    }
    peak = Math.max(peak, equity);
    const drawdownPercent = peak > 0 ? (peak - equity) / peak * 100 : 100;
    maxDrawdown = Math.max(maxDrawdown, drawdownPercent);
    expectedCurve.push({ time: trade.exitTime, equity, drawdownPercent });
  }
  if (errors.length) return { valid: false as const, errors, record: null };

  const initialCapital = input.initialCapital as number;
  const expectedMetrics = {
    tradeCount: trades.length,
    netProfit: totalNet,
    endingEquity: equity,
    returnPercent: totalNet / initialCapital * 100,
    winRatePercent: wins / trades.length * 100,
    expectancyPerTrade: totalNet / trades.length,
    costs: totalCosts,
    maxDrawdownPercent: maxDrawdown
  };
  for (const [key, expected] of Object.entries(expectedMetrics)) {
    if (key === 'tradeCount' ? metrics[key] !== expected : !closeEnough(metrics[key], expected)) {
      errors.push(`Performance metric ${key} does not reconcile with the closed-trade ledger.`);
    }
  }
  const expectedProfitFactor = netLosingTrades === 0 ? null : netWinningTrades / netLosingTrades;
  if (expectedProfitFactor === null ? metrics.profitFactor !== null :
      typeof metrics.profitFactor !== 'number' || !closeEnough(metrics.profitFactor, expectedProfitFactor)) {
    errors.push('Profit factor does not reconcile with the closed-trade ledger.');
  }
  for (let index = 0; index < expectedCurve.length; index++) {
    const actual = metrics.equityCurve[index];
    const expected = expectedCurve[index];
    if (!plainObject(actual) || actual.time !== expected.time ||
        !closeEnough(actual.equity, expected.equity) || !closeEnough(actual.drawdownPercent, expected.drawdownPercent)) {
      errors.push(`Equity curve point ${index + 1} does not reconcile with the closed-trade ledger.`);
      break;
    }
  }
  if (metrics.winRatePercent < 0 || metrics.winRatePercent > 100 ||
      metrics.maxDrawdownPercent < 0 || metrics.maxDrawdownPercent > 100) errors.push('Win rate or drawdown is outside its valid percentage range.');
  if (errors.length) return { valid: false as const, errors, record: null };

  let serialized: string;
  try { serialized = JSON.stringify(result); }
  catch { return { valid: false as const, errors: ['Simulation result is not JSON serializable.'], record: null }; }
  if (new TextEncoder().encode(serialized).byteLength > MAX_REPORT_BYTES) {
    return { valid: false as const, errors: ['Simulation report exceeds the 512 KB storage limit.'], record: null };
  }

  return {
    valid: true as const,
    errors: [],
    record: {
      ownerId: input.ownerId as string,
      strategyId: input.strategyId as string,
      idempotencyKey: input.idempotencyKey as string,
      snapshotId: input.snapshotId as string,
      strategyContentHash: input.strategyContentHash as string,
      symbol: input.symbol as string,
      timeframe: input.timeframe as string,
      environment: input.environment as 'DEMO' | 'REAL',
      accountCurrency: input.accountCurrency as string,
      initialCapital,
      result,
      createdAtUtc: new Date(input.nowMs as number).toISOString()
    }
  };
}


/** Server-only atomic persistence helper. Never expose this as a client report-upload endpoint. */
export async function persistValidatedBacktestReport(
  db: {
    begin<T>(callback: (transaction: { unsafe: (query: string, parameters?: unknown[]) => Promise<any[]> }) => Promise<T>): Promise<T>
  },
  input: BacktestReportRecordInput
) {
  const checked = validateBacktestReportRecord(input);
  if (!checked.valid) return { stored: false as const, reused: false as const, errors: checked.errors, runId: null };
  const record = checked.record;
  try {
    return await db.begin(async transaction => {
      const inserted = await transaction.unsafe(
        'INSERT INTO algonex_backtest_reports (user_id, strategy_id, idempotency_key, snapshot_id, strategy_content_hash, symbol, timeframe, environment, account_currency, initial_capital, result_payload, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::timestamptz) ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING run_id',
        [record.ownerId, record.strategyId, record.idempotencyKey, record.snapshotId, record.strategyContentHash, record.symbol, record.timeframe, record.environment, record.accountCurrency, record.initialCapital, JSON.stringify(record.result), record.createdAtUtc]
      );
      const rows = await transaction.unsafe(
        'SELECT run_id, strategy_id, snapshot_id, strategy_content_hash, result_payload = $3::jsonb AS same_payload FROM algonex_backtest_reports WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1',
        [record.ownerId, record.idempotencyKey, JSON.stringify(record.result)]
      );
      if (!rows.length) throw new Error('Backtest report was not confirmed in persistent storage.');
      const row = rows[0];
      if (row.strategy_id !== record.strategyId || row.snapshot_id !== record.snapshotId ||
          row.strategy_content_hash !== record.strategyContentHash || row.same_payload !== true) {
        throw new Error('Idempotency key is already bound to a different report.');
      }
      const integrity = await appendPersistedBacktestReportIntegrityInTransaction(transaction, {
        ownerId: record.ownerId,
        runId: String(row.run_id)
      });
      if (!integrity.saved) {
        throw new Error(integrity.reason || 'Backtest report integrity could not be confirmed.');
      }
      return {
        stored: true as const,
        reused: inserted.length === 0,
        errors: [],
        runId: String(row.run_id),
        integrityHash: integrity.reportHash,
        integrityReused: integrity.reused
      };
    });
  } catch (error) {
    return {
      stored: false as const,
      reused: false as const,
      errors: [error instanceof Error ? error.message : 'Backtest report transaction failed.'],
      runId: null
    };
  }
}
