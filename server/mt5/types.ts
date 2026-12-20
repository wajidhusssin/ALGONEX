export const PROTOCOL_VERSION = '1.0.0' as const;
export const MAX_COMBINED_RISK_PCT = 2.0 as const; // Immutable server-side safety ceiling
export const PAIRING_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const ACCESS_TOKEN_TTL_SEC = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours (in-memory rotated sessions only)
export const HEARTBEAT_STALE_MS = 35 * 1000; // 35s without heartbeat -> DEGRADED / STALE
export const COMMAND_TIMEOUT_MS = 30 * 1000; // 30s unacked -> UNKNOWN (never blind retry)
export const REPLAY_WINDOW_MS = 5 * 60 * 1000; // ±5 min UTC clock skew tolerance

export type AccountMode = 'DEMO' | 'CONTEST' | 'REAL';
export type UserRole = 'TRADER' | 'OWNER';

export type TerminalStatus =
  | 'AWAITING_PAIRING'
  | 'CONNECTED'
  | 'DEGRADED'
  | 'DISCONNECTED'
  | 'REVOKED';

export type CommandState =
  | 'CREATED'
  | 'AUTHORIZED'
  | 'DISPATCHED'
  | 'RECEIVED'
  | 'VALIDATION_FAILED'
  | 'SUBMITTED'
  | 'ACCEPTED'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'UNKNOWN';

export type CommandAction =
  | 'PLACE_MARKET_ORDER'
  | 'PLACE_PENDING_ORDER'
  | 'MODIFY_POSITION'
  | 'CLOSE_POSITION'
  | 'CANCEL_ORDER';

export type OrderSide =
  | 'BUY'
  | 'SELL'
  | 'BUY_LIMIT'
  | 'SELL_LIMIT'
  | 'BUY_STOP'
  | 'SELL_STOP';

export interface ProtocolEnvelope<T = Record<string, unknown>> {
  protocolVersion: typeof PROTOCOL_VERSION;
  messageId: string;
  type: string;
  sessionId: string;
  terminalId: string;
  accountId: string;
  timestampUtc: string;
  correlationId?: string | null;
  payload: T;
}

export interface PairingCodeRecord {
  id: string;
  userId: string;
  label: string;
  codeHash: string;
  createdAtUtc: string;
  expiresAtUtc: string;
  usedAtUtc: string | null;
  terminalId: string | null;
}

export interface TerminalRecord {
  terminalId: string;
  userId: string;
  accountId: string | null;
  label: string;
  broker: string;
  server: string;
  maskedLogin: string;
  accountMode: AccountMode;
  terminalCompany: string;
  terminalBuild: number;
  connectorVersion: string;
  protocolVersion: string;
  status: TerminalStatus;
  transport: 'HTTPS_WEBREQUEST' | 'WEBSOCKET' | 'NONE';
  terminalConnected: boolean;
  tradeAllowed: boolean;
  pingMs: number;
  brokerOffsetSec: number;
  lastHeartbeatUtc: string | null;
  lastSyncUtc: string | null;
  registeredAtUtc: string;
  disconnectedAtUtc: string | null;
}

export interface TerminalSessionRecord {
  sessionId: string;
  terminalId: string;
  accountId: string;
  userId: string;
  accessTokenHash: string;
  refreshTokenHash: string;
  accessExpiresAtUtc: string;
  refreshExpiresAtUtc: string;
  revokedAtUtc: string | null;
  createdAtUtc: string;
  lastSeenUtc: string;
}

export interface AccountSnapshotRecord {
  accountId: string;
  terminalId: string;
  userId: string;
  maskedLogin: string;
  broker: string;
  server: string;
  accountMode: AccountMode;
  currency: string;
  leverage: number;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevel: number;
  profit: number;
  tradeAllowed: boolean;
  brokerOffsetSec: number;
  source: 'MT5_AUTHENTICATED';
  updatedAtUtc: string;
}

export interface SymbolSpecRecord {
  accountId: string;
  terminalId: string;
  userId: string;
  symbol: string;
  digits: number;
  point: number;
  tickSize: number;
  tickValue: number;
  contractSize: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  stopsLevel: number;
  spread: number;
  bid: number;
  ask: number;
  last: number;
  tickTimeUtc: string;
  source: 'MT5_AUTHENTICATED';
  updatedAtUtc: string;
}

export interface CandleBar {
  timeUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandleSeriesRecord {
  key: string; // `${accountId}:${symbol}:${timeframe}`
  accountId: string;
  terminalId: string;
  userId: string;
  symbol: string;
  timeframe: string;
  brokerOffsetSec: number;
  candles: CandleBar[];
  source: 'MT5_AUTHENTICATED';
  updatedAtUtc: string;
}

export interface PositionRecord {
  accountId: string;
  terminalId: string;
  userId: string;
  ticket: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  profit: number;
  swap: number;
  commission: number;
  magic: number;
  comment: string;
  openTimeUtc: string;
  updatedAtUtc: string;
}

export interface OrderRecord {
  accountId: string;
  terminalId: string;
  userId: string;
  ticket: string;
  symbol: string;
  orderType: string;
  volume: number;
  openPrice: number;
  stopLoss: number;
  takeProfit: number;
  state: string;
  magic: number;
  comment: string;
  setupTimeUtc: string;
  updatedAtUtc: string;
}

export interface DealRecord {
  accountId: string;
  terminalId: string;
  userId: string;
  ticket: string;
  orderTicket: string;
  symbol: string;
  dealType: string;
  entry: string;
  volume: number;
  price: number;
  profit: number;
  commission: number;
  swap: number;
  magic: number;
  comment: string;
  timeUtc: string;
}

export interface RiskEvaluationResult {
  allowed: boolean;
  reason: string;
  maxCombinedRiskPct: number;
  existingPositionsRiskPct: number;
  existingPendingRiskPct: number;
  proposedOrderRiskPct: number;
  projectedCombinedRiskPct: number;
  equityUsed: number;
  details: string[];
}

export interface CommandRecord {
  commandId: string;
  idempotencyKey: string;
  userId: string;
  terminalId: string;
  accountId: string;
  expectedAccountMode: AccountMode;
  action: CommandAction;
  symbol: string;
  side?: OrderSide;
  volume?: number;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  ticket?: string;
  comment?: string;
  state: CommandState;
  riskEvaluation: RiskEvaluationResult | null;
  brokerRetcode: number | null;
  brokerMessage: string | null;
  orderTicket: string | null;
  dealTicket: string | null;
  fillPrice: number | null;
  fillVolume: number | null;
  createdAtUtc: string;
  dispatchedAtUtc: string | null;
  updatedAtUtc: string;
  expiresAtUtc: string;
  history: Array<{
    state: CommandState;
    atUtc: string;
    note: string;
  }>;
}

export interface ReconciliationReport {
  id: string;
  userId: string;
  terminalId: string;
  accountId: string;
  triggeredBy: 'MANUAL' | 'RECONNECT' | 'TIMEOUT';
  timestampUtc: string;
  resolvedUnknownCommands: string[];
  unresolvedCommands: string[];
  positionCount: number;
  orderCount: number;
  dealCount: number;
  summary: string;
}

export interface GatewayGlobalState {
  emergencyStop: boolean;
  emergencyStopReason: string | null;
  emergencyStopUpdatedAtUtc: string | null;
  emergencyStopUpdatedBy: string | null;
  realAuthorized: boolean;
  realAuthorizedAtUtc: string | null;
  realAuthorizedBy: string | null;
}

export interface AuditLogEntry {
  id: string;
  timestampUtc: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  event: string;
  userId: string | null;
  terminalId: string | null;
  accountId: string | null;
  message: string;
  meta?: Record<string, unknown>;
}
