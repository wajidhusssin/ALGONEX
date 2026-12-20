import type { AccountMode, CommandAction, OrderSide, RiskEvaluationResult, UserRole } from '../mt5/types.ts';

export type PlatformId = 'mt5' | 'mt4' | 'ctrader' | 'fix' | 'official_api';

export type IntegrationStatus =
  | 'AVAILABLE_VERIFIED'
  | 'AVAILABLE_UNVERIFIED'
  | 'IN_DEVELOPMENT'
  | 'REQUIRES_CREDENTIALS'
  | 'UNSUPPORTED';

export type InstrumentCategory = 'FOREX' | 'METALS' | 'INDICES' | 'CRYPTO' | 'COMMODITIES' | 'EQUITIES' | 'OTHER';

export interface AdapterCapabilities {
  marketOrders: boolean;
  limitOrders: boolean;
  stopOrders: boolean;
  stopLimitOrders: boolean;
  modifyPendingOrder: boolean;
  modifySLTP: boolean;
  partialClose: boolean;
  fullClose: boolean;
  cancelOrder: boolean;
  historicalCandles: boolean;
  supportedTimeframes: string[];
  liveTicks: boolean;
  streamingWebSocket: boolean;
  accountSync: boolean;
  reconciliation: boolean;
  passwordlessPairing: boolean;
  oauthRequired: boolean;
  requiresBrokerApproval: boolean;
}

export interface AdapterDescriptor {
  adapterId: string;
  platformId: PlatformId;
  displayName: string;
  version: string;
  priority: number;
  integrationStatus: IntegrationStatus;
  transportSummary: string;
  description: string;
  setupRequirements: string[];
  limitations: string[];
  capabilities: AdapterCapabilities;
  connectorDownloadUrl?: string;
}

export interface NormalizedAccount {
  userId: string;
  brokerId: string;
  adapterId: string;
  platformId: PlatformId;
  accountId: string;
  deviceId: string | null;
  brokerName: string;
  serverName: string;
  maskedLogin: string;
  environment: AccountMode;
  currency: string;
  leverage: number;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevel: number;
  floatingPnl: number;
  tradeAllowed: boolean;
  connectionStatus: 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED' | 'REVOKED';
  lastSyncUtc: string | null;
  source: string;
  rawBrokerMetadata?: Record<string, unknown>;
}

export interface NormalizedSymbolSpec {
  userId: string;
  adapterId: string;
  accountId: string;
  brokerId: string;
  nativeSymbol: string;
  canonicalSymbol: string;
  category: InstrumentCategory;
  digits: number;
  point: number;
  tickSize: number;
  tickValue: number;
  contractSize: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  stopsLevel: number;
  spreadPoints: number;
  bid: number;
  ask: number;
  last: number;
  tickTimeUtc: string;
  source: string;
  updatedAtUtc: string;
}

export interface NormalizedCandle {
  timeUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface NormalizedPosition {
  userId: string;
  adapterId: string;
  brokerId: string;
  accountId: string;
  positionId: string;
  nativeSymbol: string;
  canonicalSymbol: string;
  side: 'BUY' | 'SELL';
  volume: number;
  entryPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  floatingPnl: number;
  commission: number;
  swap: number;
  openTimeUtc: string;
  rawComment?: string;
}

export interface NormalizedOrder {
  userId: string;
  adapterId: string;
  brokerId: string;
  accountId: string;
  orderId: string;
  nativeSymbol: string;
  canonicalSymbol: string;
  orderType: string;
  volume: number;
  requestedPrice: number;
  stopLoss: number;
  takeProfit: number;
  status: string;
  setupTimeUtc: string;
  rawComment?: string;
}

export interface NormalizedTradeRecord {
  userId: string;
  adapterId: string;
  brokerId: string;
  accountId: string;
  executionId: string;
  orderId: string;
  nativeSymbol: string;
  canonicalSymbol: string;
  side: string;
  entry: string;
  volume: number;
  price: number;
  profit: number;
  commission: number;
  swap: number;
  timeUtc: string;
}

export interface UniversalCommandRequest {
  adapterId: string;
  accountId: string;
  idempotencyKey: string;
  requestedEnvironment: AccountMode;
  action: CommandAction;
  nativeSymbol: string;
  side?: OrderSide;
  volume?: number;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  ticket?: string;
  comment?: string;
  isStopLimit?: boolean;
}

export interface UniversalCommandResult {
  commandId: string;
  adapterId: string;
  accountId: string;
  state: string;
  brokerRetcode: number | null;
  brokerMessage: string | null;
  riskEvaluation: RiskEvaluationResult | null;
  orderTicket: string | null;
  dealTicket: string | null;
  updatedAtUtc: string;
}

export interface UserContext {
  userId: string;
  role: UserRole;
  displayName?: string;
}

export interface AdapterConnectionStatus {
  adapterId: string;
  platformId: PlatformId;
  integrationStatus: IntegrationStatus;
  connectedTerminals: number;
  totalTerminals: number;
  feedHealthy: boolean;
  lastHeartbeatUtc: string | null;
  message: string;
}

/**
 * Standard internal Broker Adapter interface implemented by every platform integration.
 */
export interface BrokerAdapter {
  readonly descriptor: AdapterDescriptor;

  connect(user: UserContext, options?: Record<string, unknown>): Promise<Record<string, unknown>>;
  authenticate(payload: Record<string, unknown>): Promise<Record<string, unknown>>;
  disconnect(user: UserContext, deviceOrAccountId: string): Promise<Record<string, unknown>>;
  getConnectionStatus(user: UserContext): Promise<AdapterConnectionStatus>;
  getAccounts(user: UserContext): Promise<NormalizedAccount[]>;
  getAccountInfo(user: UserContext, accountId: string): Promise<NormalizedAccount>;
  getSymbols(user: UserContext, accountId: string): Promise<NormalizedSymbolSpec[]>;
  getSymbolSpecifications(user: UserContext, accountId: string, nativeSymbol: string): Promise<NormalizedSymbolSpec | null>;
  subscribeMarketData(user: UserContext, accountId: string, symbols: string[]): Promise<{ subscribed: string[]; note: string }>;
  unsubscribeMarketData(user: UserContext, accountId: string, symbols: string[]): Promise<{ unsubscribed: string[] }>;
  getHistoricalCandles(user: UserContext, accountId: string, nativeSymbol: string, timeframe: string): Promise<{ source: string; candles: NormalizedCandle[]; updatedAtUtc: string | null }>;
  getOpenPositions(user: UserContext, accountId: string): Promise<NormalizedPosition[]>;
  getPendingOrders(user: UserContext, accountId: string): Promise<NormalizedOrder[]>;
  getTradeHistory(user: UserContext, accountId: string): Promise<NormalizedTradeRecord[]>;
  placeOrder(user: UserContext, req: UniversalCommandRequest): Promise<UniversalCommandResult>;
  modifyOrder(user: UserContext, req: UniversalCommandRequest): Promise<UniversalCommandResult>;
  cancelOrder(user: UserContext, req: UniversalCommandRequest): Promise<UniversalCommandResult>;
  modifyPosition(user: UserContext, req: UniversalCommandRequest): Promise<UniversalCommandResult>;
  closePosition(user: UserContext, req: UniversalCommandRequest): Promise<UniversalCommandResult>;
  reconcileAccount(user: UserContext, deviceOrAccountId: string): Promise<{ summary: string; resolved: string[]; unresolved: string[] }>;
  getExecutionStatus(user: UserContext, commandId: string): Promise<UniversalCommandResult>;
  applyGlobalEmergencyStop(user: UserContext, enabled: boolean, reason?: string): Promise<void>;
  applyGlobalRealLock(user: UserContext, unlocked: boolean, confirmationPhrase?: string): Promise<void>;
}

export class UniversalGatewayError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
