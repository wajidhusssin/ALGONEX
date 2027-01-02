/**
 * Client for CABNEXA's Proprietary MT5 Broker Gateway.
 * Session Bearer tokens are stored strictly in JS memory (never localStorage).
 */

import type { Strategy } from '../types/trading';
import { inspectBrokerConnectionIntegrity } from '../../server/universal/brokerConnectionIntegrity.ts';
import { reconcileBrokerDataSnapshots, type BrokerSyncSnapshot } from '../../server/universal/brokerDataSyncReconciliation.ts';

export type MT5AccountMode = 'DEMO' | 'CONTEST' | 'REAL';
export type MT5TerminalStatus = 'AWAITING_PAIRING' | 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED' | 'REVOKED';

export interface MT5Terminal {
  terminalId: string;
  userId: string;
  accountId: string | null;
  label: string;
  broker: string;
  server: string;
  maskedLogin: string;
  accountMode: MT5AccountMode;
  terminalCompany: string;
  terminalBuild: number;
  connectorVersion: string;
  protocolVersion: string;
  status: MT5TerminalStatus;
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

export interface MT5Account {
  accountId: string;
  terminalId: string;
  userId: string;
  maskedLogin: string;
  broker: string;
  server: string;
  accountMode: MT5AccountMode;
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

export interface MT5SymbolSpec {
  accountId: string;
  terminalId: string;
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

export interface MT5CandleBar {
  timeUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MT5Position {
  accountId: string;
  terminalId: string;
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

export interface MT5Order {
  accountId: string;
  terminalId: string;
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

export interface MT5Command {
  commandId: string;
  idempotencyKey: string;
  terminalId: string;
  accountId: string;
  action: string;
  symbol: string;
  side?: string;
  volume?: number;
  state: string;
  brokerRetcode: number | null;
  brokerMessage: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface MT5AuditEntry {
  id: string;
  timestampUtc: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  event: string;
  userId: string | null;
  terminalId: string | null;
  accountId: string | null;
  message: string;
}

export interface MT5GatewayState {
  emergencyStop: boolean;
  emergencyStopReason: string | null;
  emergencyStopUpdatedAtUtc: string | null;
  emergencyStopUpdatedBy: string | null;
  realAuthorized: boolean;
  realAuthorizedAtUtc: string | null;
  realAuthorizedBy: string | null;
}

export interface MT5UiSnapshot {
  protocolVersion: string;
  serverTimeUtc: string;
  state: MT5GatewayState;
  connections: MT5Terminal[];
  accounts: MT5Account[];
  positions: MT5Position[];
  orders: MT5Order[];
  symbols: MT5SymbolSpec[];
  commands: MT5Command[];
  audit: MT5AuditEntry[];
}

export interface AccessSession {
  sessionId: string;
  userId: string;
  displayName: string;
  role: 'OWNER' | 'TRADER';
  ipAddress: string;
  userAgent: string;
  createdAtUtc: string;
  lastSeenAtUtc: string;
  expiresAtUtc: string;
}
export interface AccessIpRule {
  ipAddress: string;
  reason: string;
  createdAtUtc: string;
  createdBy: string;
}
export interface AccessSecuritySnapshot {
  currentIp: string;
  sessions: AccessSession[];
  blockedIps: AccessIpRule[];
  trustedIps: AccessIpRule[];
  trustedIpEnforcement: boolean;
}

export interface PairingCodeResult {
  pairingId: string;
  pairingCode: string;
  label: string;
  expiresAtUtc: string;
  protocolVersion: string;
}

export interface MarketDataResponse {
  accountId: string;
  symbol: string;
  timeframe: string;
  source: 'MT5_AUTHENTICATED' | 'UNAVAILABLE';
  spec: MT5SymbolSpec | null;
  candles: MT5CandleBar[];
  updatedAtUtc: string | null;
}

export interface BotJobDiagnostics {
  total: number; pendingStaged: number; expiredStaged: number; cancelledStaged: number; invalidRecords: number;
  workerRuntimeEnabled: false; executionEnabled: false; readOnly: true; truncated: boolean;
  jobs: Array<{ jobId: string | null; strategyId: string | null; botId: string | null; kind: string | null; state: 'PENDING_STAGED' | 'EXPIRED_STAGED' | 'CANCELLED_STAGED' | 'INVALID_RECORD'; reason: string | null; cancelledAtUtc: string | null; leaseState: 'UNLEASED' | 'ACTIVE' | 'EXPIRED' | 'INVALID'; leaseRecoverable: boolean; attemptCount: number; leaseGeneration: number; workerRuntimeEnabled: false; executionEnabled: false }>;
  outcomes: { total: number; succeeded: number; failed: number; invalid: number; truncated: boolean; readOnly: true; persistenceEnabled: false; workerRuntimeEnabled: false; executionEnabled: false; records: Array<{ jobId: string | null; strategyId: string | null; botId: string | null; leaseGeneration: number | null; attemptCount: number | null; outcomeStatus: 'SUCCEEDED' | 'FAILED' | null; resultCode: string | null; completedAtUtc: string | null; state: 'VALID' | 'INVALID'; reason: string | null }> };
  reconciliation: { total: number; consistentHistorical: number; pendingReview: number; inconsistent: number; unverified: number; readOnly: true; completeLedgerVerified: false; persistenceEnabled: false; completionApplied: false; workerRuntimeEnabled: false; executionEnabled: false; records: Array<{ jobId: string | null; leaseGeneration: number | null; state: 'CONSISTENT_HISTORICAL' | 'PENDING_REVIEW' | 'INCONSISTENT' | 'UNVERIFIED_JOB_NOT_IN_PAGE'; reason: string | null }> };
}

export interface BotSchedulerReadinessResponse {
  count: number;
  eligibleCount: 0;
  schedulerEnabled: false;
  workerRuntimeEnabled: false;
  executionEnabled: false;
  readOnly: true;
  bots: Array<{
    botId: string;
    strategyId: string;
    lifecycleState: string;
    status: 'BLOCKED' | 'PAUSED' | 'DORMANT' | 'STALE';
    eligible: false;
    blockers: string[];
    workerHealth: 'DORMANT' | 'HEALTHY' | 'STALE' | 'PAUSED';
    pendingStagedJobs: number;
    expiredStagedJobs: number;
    schedulerEnabled: false;
    workerRuntimeEnabled: false;
    executionEnabled: false;
  }>;
}

export interface BacktestReportHistoryResponse {
  reports: Array<{
    runId: string;
    strategyId: string;
    snapshotId: string;
    strategyContentHash: string;
    symbol: string;
    timeframe: string;
    environment: 'DEMO' | 'REAL';
    accountCurrency: string;
    initialCapital: number;
    result: Record<string, unknown>;
    createdAtUtc: string;
  }>;
  count: number;
  truncated: boolean;
  readOnly: true;
  simulationEnabled: false;
  backtestingEnabled: false;
  executionEnabled: false;
}

class MT5Client {
  private sessionToken: string | null = null;
  private activeRole: 'TRADER' | 'OWNER' | null = null;
  private sessionId: string | null = null;

  getToken() { return this.sessionToken; }
  getSessionId() { return this.sessionId; }
  hasOwnerSession() { return this.activeRole === 'OWNER' && Boolean(this.sessionToken); }
  clearSession() { this.sessionToken = null; this.activeRole = null; this.sessionId = null; }

  async loginOwner(password: string): Promise<void> {
    const res = await fetch('/api/mt5/auth/owner-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }), cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.sessionToken) throw new Error(data.error || 'Owner login failed.');
    this.sessionToken = data.sessionToken;
    this.sessionId = data.sessionId || null;
    this.activeRole = 'OWNER';
  }

  async ensureSession(role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<string> {
    if (this.sessionToken && this.activeRole === role) return this.sessionToken;
    if (role === 'OWNER') throw new Error('Owner login required.');
    const res = await fetch('/api/mt5/auth/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    if (!res.ok) {
      throw new Error(`Failed to initialize MT5 Gateway session (HTTP ${res.status})`);
    }
    const data = await res.json();
    this.sessionToken = data.sessionToken;
    this.sessionId = data.sessionId || null;
    this.activeRole = role;
    return data.sessionToken;
  }

  private async request<T>(path: string, init: RequestInit = {}, role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<T> {
    const token = await this.ensureSession(role);
    const res = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {})
      }
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.error || `Gateway request failed (HTTP ${res.status})`);
    }
    return body as T;
  }

  async changeOwnerPassword(currentPassword: string, newPassword: string): Promise<void> {
    await this.request<{ ok: boolean }>('/api/mt5/auth/owner-change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    }, 'OWNER');
  }

  async assessStrategyBotReadiness(strategyId: string, snapshotId: string, accountId: string): Promise<any> {
    return this.request('/api/strategies/bot-readiness', {
      method: 'POST',
      body: JSON.stringify({ strategyId, snapshotId, accountId })
    }, 'OWNER');
  }

  async getBrokerTelemetryHistory(provider?: 'MT5' | 'CTRADER', accountRef?: string): Promise<any> {
    const params = new URLSearchParams({ limit: '500' });
    if (provider) params.set('provider', provider);
    if (accountRef?.trim()) params.set('accountRef', accountRef.trim());
    return this.request('/api/brokers/sync-health-history?' + params.toString(), { method: 'GET' }, 'OWNER');
  }

  async validateBrokerTelemetrySnapshot(snapshot: {
    provider: 'MT5' | 'CTRADER';
    canonicalAccountRef: string;
    capturedAtUtc: string;
    streams: Array<{ stream: 'HEARTBEAT' | 'ACCOUNT' | 'POSITIONS' | 'ORDERS' | 'SYMBOLS'; observedAtUtc: string; recordCount: number | null; latencyMs: number | null }>;
  }): Promise<any> {
    return this.request('/api/brokers/sync-health-history/validate-snapshot', {
      method: 'POST',
      body: JSON.stringify({ snapshot })
    }, 'OWNER');
  }

  async getAccessSecurity(): Promise<AccessSecuritySnapshot> {
    return this.request<AccessSecuritySnapshot>('/api/mt5/security/access', { method: 'GET' }, 'OWNER');
  }

  async blockAccessIp(ipAddress: string, reason: string) {
    return this.request<{ ipAddress: string; revokedSessions: number }>('/api/mt5/security/ip/block', { method: 'POST', body: JSON.stringify({ ipAddress, reason }) }, 'OWNER');
  }

  async unblockAccessIp(ipAddress: string) {
    return this.request('/api/mt5/security/ip/unblock', { method: 'POST', body: JSON.stringify({ ipAddress }) }, 'OWNER');
  }

  async addTrustedAccessIp(ipAddress: string, reason: string) {
    return this.request('/api/mt5/security/ip/trusted/add', { method: 'POST', body: JSON.stringify({ ipAddress, reason }) }, 'OWNER');
  }

  async removeTrustedAccessIp(ipAddress: string) {
    return this.request('/api/mt5/security/ip/trusted/remove', { method: 'POST', body: JSON.stringify({ ipAddress }) }, 'OWNER');
  }

  async setTrustedIpPolicy(enabled: boolean) {
    return this.request('/api/mt5/security/ip/trusted-policy', { method: 'POST', body: JSON.stringify({ enabled }) }, 'OWNER');
  }

  async revokeAccessSession(sessionId: string) {
    return this.request('/api/mt5/security/sessions/' + encodeURIComponent(sessionId) + '/revoke', { method: 'POST', body: '{}' }, 'OWNER');
  }

  async revokeSessionsByIp(ipAddress: string) {
    return this.request('/api/mt5/security/sessions/revoke-ip', { method: 'POST', body: JSON.stringify({ ipAddress }) }, 'OWNER');
  }

  async revokeAllAccessSessions() {
    return this.request('/api/mt5/security/sessions/revoke-all', { method: 'POST', body: '{}' }, 'OWNER');
  }

  async approveStrategySnapshot(strategyId: string) {
    return this.request<{ snapshot: any; backtestingEnabled: boolean; executionEnabled: boolean }>(
      `/api/strategies/${encodeURIComponent(strategyId)}/approve-snapshot`,
      { method: 'POST', body: JSON.stringify({ confirmApproval: true }) },
      'OWNER'
    );
  }

  async getStrategySnapshots(strategyId: string) {
    return this.request<{ snapshots: any[]; count: number; currentStrategyHash: string; latestSnapshotMatchesCurrent: boolean }>(
      `/api/strategies/${encodeURIComponent(strategyId)}/snapshots`,
      { method: 'GET' },
      'OWNER'
    );
  }

  async getStrategies(role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<Strategy[]> {
    const result = await this.request<{ strategies: Strategy[] }>('/api/strategies', { method: 'GET' }, role);
    return result.strategies;
  }

  async getBotLifecycleEvents(limit = 50): Promise<{
    events: Array<{
      eventId: number;
      strategyId: string;
      botId: string;
      eventType: 'STRATEGY_DRAFT_SAVED' | 'STRATEGY_DRAFT_UPDATED' | 'STRATEGY_SNAPSHOT_APPROVED';
      lifecycleState: 'NEEDS_CONFIGURATION' | 'CONFIGURED_DRAFT' | 'PAUSED' | 'STOPPED' | 'BLOCKED';
      occurredAt: string;
      metadata: Record<string, unknown>;
    }>;
    count: number;
    truncated: boolean;
    readOnly: true;
    executionEnabled: false;
    backtestingEnabled: false;
  }> {
    const boundedLimit = Number.isSafeInteger(limit) && limit >= 1 && limit <= 100 ? limit : 50;
    return this.request(`/api/bots/lifecycle-events?limit=${boundedLimit}`, { method: 'GET' }, 'OWNER');
  }

  async getBotFleetDiagnostics(): Promise<{
    status: 'OBSERVABLE' | 'BLOCKED';
    totalBots: number;
    healthyWorkers: number;
    dormantWorkers: number;
    pausedWorkers: number;
    staleWorkers: number;
    pendingStagedJobs: number;
    expiredStagedJobs: number;
    cancelledStagedJobs: number;
    activeLeases: number;
    expiredLeases: number;
    recoverableLeases: number;
    invalidJobs: number;
    blockers: string[];
    bots: Array<{ botId: string | null; strategyId: string | null; workerHealth: string; pendingStagedJobs: number; expiredStagedJobs: number; cancelledStagedJobs: number; activeLeases: number; expiredLeases: number; recoverableLeases: number; invalidJobs: number; blockers: string[] }>;
    truncated: boolean;
    schedulerEnabled: false;
    workerRuntimeEnabled: false;
    executionEnabled: false;
    readOnly: true;
  }> {
    return this.request('/api/bots/fleet-diagnostics', { method: 'GET' }, 'OWNER');
  }

  async getBotSchedulerReadiness(role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<BotSchedulerReadinessResponse> {
    return this.request<BotSchedulerReadinessResponse>('/api/bots/scheduler-readiness', { method: 'GET' }, role);
  }

  async cancelBotJob(strategyId: string, jobId: string): Promise<{
    success: true;
    jobId: string;
    strategyId: string;
    botId: string;
    cancelledAtUtc: string;
    unchanged: boolean;
    recordState: 'CANCELLED';
    readOnlyControlPlane: true;
    workerRuntimeEnabled: false;
    schedulerEnabled: false;
    backtestingEnabled: false;
    executionEnabled: false;
    brokerOrdersCancelled: false;
    positionsChanged: false;
  }> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(strategyId) || !/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) {
      throw new Error('Invalid strategy or job identity.');
    }
    return this.request(
      '/api/bots/' + encodeURIComponent(strategyId) + '/jobs/' + encodeURIComponent(jobId) + '/cancel',
      { method: 'POST', body: '{}' },
      'OWNER'
    );
  }

  async stageBotJob(
    strategyId: string,
    kind: 'REFRESH_MARKET_DATA' | 'RECONCILE_READ_ONLY_STATE' | 'GENERATE_RESEARCH_REPORT',
    idempotencyKey: string
  ): Promise<{
    jobId: string;
    kind: string;
    strategyId: string;
    botId: string;
    created: boolean;
    reused: boolean;
    expiresAt: string;
    state: 'STAGED';
    readOnly: true;
    workerRuntimeEnabled: false;
    schedulerEnabled: false;
    backtestingEnabled: false;
    executionEnabled: false;
    dispatchEnabled: false;
    jobsClaimed: false;
  }> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(strategyId)) throw new Error('Invalid strategy ID.');
    if (!['REFRESH_MARKET_DATA', 'RECONCILE_READ_ONLY_STATE', 'GENERATE_RESEARCH_REPORT'].includes(kind)) throw new Error('Unsupported non-trading job kind.');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(idempotencyKey)) throw new Error('Invalid job idempotency key.');
    return this.request(
      '/api/bots/' + encodeURIComponent(strategyId) + '/jobs',
      { method: 'POST', body: JSON.stringify({ kind, idempotencyKey }) },
      'OWNER'
    );
  }

  async getBotJobDiagnostics(role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<BotJobDiagnostics> {
    return this.request<BotJobDiagnostics>('/api/bots/jobs/diagnostics', { method: 'GET' }, role);
  }
  async controlBotLifecycle(
    strategyId: string,
    action: 'PAUSE' | 'STOP' | 'RETURN_TO_DRAFT'
  ): Promise<{
    success: true;
    unchanged: boolean;
    action: 'PAUSE' | 'STOP' | 'RETURN_TO_DRAFT';
    previousState: string;
    lifecycleState: 'PAUSED' | 'STOPPED' | 'CONFIGURED_DRAFT';
    workerEnabled: false;
    pauseRequested: boolean;
    workerRuntimeEnabled: false;
    schedulerEnabled: false;
    backtestingEnabled: false;
    executionEnabled: false;
    startsWorker: false;
    dispatchesJobs: false;
    sendsBrokerCommands: false;
    readOnlyControlPlane: true;
  }> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(strategyId)) throw new Error('Invalid strategy ID.');
    return this.request(
      '/api/bots/' + encodeURIComponent(strategyId) + '/control',
      { method: 'POST', body: JSON.stringify({ action }) },
      'OWNER'
    );
  }

  async getBots(role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<Array<{
    botId: string;
    strategyId: string;
    lifecycleState: 'NEEDS_CONFIGURATION' | 'CONFIGURED_DRAFT' | 'PAUSED' | 'STOPPED' | 'BLOCKED';
    intendedEnvironment: 'DEMO';
    backtestingEnabled: false;
    executionEnabled: false;
    updatedAt: string;
    workerHealth: {
      state: 'DORMANT' | 'HEALTHY' | 'STALE' | 'PAUSED';
      heartbeatAgeMs: number | null;
      workerRuntimeEnabled: false;
      canRestart: false;
      canExecuteOrders: false;
      note: string;
    };
    restartCount: 0;
    heartbeatAt: string | null;
  }>> {
    const result = await this.request<{ bots: Array<{
      botId: string;
      strategyId: string;
      lifecycleState: 'NEEDS_CONFIGURATION' | 'CONFIGURED_DRAFT' | 'PAUSED' | 'STOPPED' | 'BLOCKED';
      intendedEnvironment: 'DEMO';
      backtestingEnabled: false;
      executionEnabled: false;
      updatedAt: string;
      workerHealth: {
        state: 'DORMANT' | 'HEALTHY' | 'STALE' | 'PAUSED';
        heartbeatAgeMs: number | null;
        workerRuntimeEnabled: false;
        canRestart: false;
        canExecuteOrders: false;
        note: string;
      };
      restartCount: 0;
      heartbeatAt: string | null;
    }> }>('/api/bots', { method: 'GET' }, role);
    return result.bots;
  }

  async saveStrategy(strategy: Strategy, role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<Strategy> {
    const result = await this.request<{ strategy: Strategy }>('/api/strategies', {
      method: 'POST', body: JSON.stringify({ strategy })
    }, role);
    return result.strategy;
  }

  async updateStrategy(strategy: Strategy, role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<Strategy> {
    const result = await this.request<{ strategy: Strategy }>(`/api/strategies/${encodeURIComponent(strategy.id)}`, {
      method: 'PUT', body: JSON.stringify({ strategy })
    }, role);
    return result.strategy;
  }

  async deleteStrategy(strategyId: string, role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<void> {
    await this.request<{ ok: boolean }>(`/api/strategies/${encodeURIComponent(strategyId)}`, { method: 'DELETE' }, role);
  }

  async getBacktestReports(strategyId: string, limit = 20): Promise<BacktestReportHistoryResponse> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(strategyId)) throw new Error('Invalid strategy ID.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('Report history limit must be between 1 and 50.');
    return this.request<BacktestReportHistoryResponse>(
      '/api/strategies/' + encodeURIComponent(strategyId) + '/backtest-reports?limit=' + limit,
      { method: 'GET' },
      'OWNER'
    );
  }

  async getSnapshot(role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<MT5UiSnapshot> {
    return this.request<MT5UiSnapshot>('/api/mt5/snapshot', { method: 'GET' }, role);
  }

  async reconcileWithBrokerSnapshot(otherSnapshot: BrokerSyncSnapshot, canonicalAccountRef: string, role: 'TRADER' | 'OWNER' = 'OWNER', nowMs = Date.now()) {
    const snapshot = await this.getSnapshot(role);
    const leftRecords = [
      ...snapshot.positions.map(row => ({ kind: 'POSITION' as const, identity: row.ticket, values: {
        symbol: row.symbol, side: row.side, volume: row.volume, openPrice: row.openPrice,
        currentPrice: row.currentPrice, stopLoss: row.stopLoss, takeProfit: row.takeProfit
      }, updatedAtUtc: row.updatedAtUtc })),
      ...snapshot.orders.map(row => ({ kind: 'ORDER' as const, identity: row.ticket, values: {
        symbol: row.symbol, orderType: row.orderType, volume: row.volume, openPrice: row.openPrice,
        stopLoss: row.stopLoss, takeProfit: row.takeProfit, state: row.state
      }, updatedAtUtc: row.updatedAtUtc })),
      ...snapshot.symbols.map(row => ({ kind: 'SYMBOL' as const, identity: row.symbol, values: {
        digits: row.digits, point: row.point, tickSize: row.tickSize, tickValue: row.tickValue,
        contractSize: row.contractSize, volumeMin: row.volumeMin, volumeMax: row.volumeMax,
        volumeStep: row.volumeStep, bid: row.bid, ask: row.ask
      }, updatedAtUtc: row.updatedAtUtc }))
    ];
    const accountRefs = [...new Set(snapshot.accounts.map(account => account.accountId))];
    if (accountRefs.length !== 1 || typeof canonicalAccountRef !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(canonicalAccountRef)) {
      return { status: 'INVALID_INPUT' as const, reason: 'Reconciliation requires exactly one MT5 account and an explicit owner-authorized canonical account reference.', readOnly: true as const, reconciliationApplied: false as const, tradingReady: false as const, executionEnabled: false as const };
    }
    return reconcileBrokerDataSnapshots({
      left: { provider: 'MT5', canonicalAccountRef, capturedAtUtc: snapshot.serverTimeUtc, records: leftRecords },
      right: otherSnapshot,
      nowMs
    });
  }

  async getSnapshotIntegrity(role: 'TRADER' | 'OWNER' = 'TRADER', nowMs = Date.now()) {
    const snapshot = await this.getSnapshot(role);
    const reports = snapshot.accounts.map(account => {
      const terminal = snapshot.connections.find(item => item.terminalId === account.terminalId);
      if (!terminal) {
        return {
          accountId: account.accountId, terminalId: account.terminalId,
          status: 'INVALID' as const,
          issues: [{ code: 'TERMINAL_MISSING', severity: 'ERROR' as const, scope: 'connection', message: 'No matching terminal was returned for this account.' }],
          errorCount: 1, warningCount: 0, checkedAtUtc: new Date(nowMs).toISOString(),
          readOnly: true as const, tradingReady: false as const, executionEnabled: false as const
        };
      }
      const report = inspectBrokerConnectionIntegrity({
        terminal, account,
        symbols: snapshot.symbols.filter(row => row.accountId === account.accountId),
        positions: snapshot.positions.filter(row => row.accountId === account.accountId),
        orders: snapshot.orders.filter(row => row.accountId === account.accountId)
      }, nowMs);
      return { accountId: account.accountId, terminalId: account.terminalId, ...report };
    });
    return {
      reports, accountCount: reports.length,
      invalidAccounts: reports.filter(report => report.status === 'INVALID').length,
      degradedAccounts: reports.filter(report => report.status === 'DEGRADED').length,
      readOnly: true as const, tradingReady: false as const, executionEnabled: false as const
    };
  }

  async downloadConnector(
    downloadUrl: string,
    fallbackFilename: string,
    role: 'TRADER' | 'OWNER' = 'TRADER'
  ): Promise<{ filename: string; bytes: number }> {
    const token = await this.ensureSession(role);
    const res = await fetch(downloadUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'text/plain, application/octet-stream'
      },
      cache: 'no-store'
    });

    if (res.status === 401) {
      this.sessionToken = null;
      this.activeRole = null;
      this.sessionId = null;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      let message = `Connector download failed (HTTP ${res.status})`;
      if (contentType.includes('application/json')) {
        const body = await res.json().catch(() => null);
        if (body?.error) message = body.error;
      } else if (contentType.includes('text/html')) {
        message = 'Download was blocked by an authentication or cookie check page instead of the connector file.';
      }
      throw new Error(message);
    }

    if (contentType.includes('text/html') || contentType.includes('image/')) {
      throw new Error('Server returned unexpected HTML or image content instead of the MQL source file.');
    }

    const text = await res.text();
    const trimmedStart = text.trimStart().toLowerCase();
    if (
      trimmedStart.startsWith('<!doctype html') ||
      trimmedStart.startsWith('<html') ||
      !text.includes('#property')
    ) {
      throw new Error('Downloaded content did not pass MQL source file validation.');
    }

    const disposition = res.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="?([^";\r\n]+)"?/i);
    const rawName = match?.[1]?.trim() || fallbackFilename;
    const filename = /^[A-Za-z0-9._-]+\.(mq5|mq4)$/i.test(rawName) ? rawName : fallbackFilename;

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }

    return { filename, bytes: blob.size };
  }

  async createPairingCode(label: string, role: 'TRADER' | 'OWNER' = 'TRADER'): Promise<PairingCodeResult> {
    return this.request<PairingCodeResult>(
      '/api/mt5/connect/pairing-code',
      { method: 'POST', body: JSON.stringify({ label }) },
      role
    );
  }

  async disconnectTerminal(terminalId: string, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request('/api/mt5/connect/disconnect', {
      method: 'POST',
      body: JSON.stringify({ terminalId })
    }, role);
  }

  async reconcileTerminal(terminalId: string, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request<{ summary: string; resolvedUnknownCommands: string[]; unresolvedCommands: string[] }>(
      `/api/mt5/reconcile/${encodeURIComponent(terminalId)}`,
      { method: 'POST' },
      role
    );
  }

  async setEmergencyStop(enabled: boolean, reason?: string, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request<MT5GatewayState>('/api/mt5/emergency-stop', {
      method: 'POST',
      body: JSON.stringify({ enabled, reason })
    }, role);
  }

  async setRealLock(unlocked: boolean, confirmationPhrase?: string, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request<MT5GatewayState>('/api/mt5/real-lock', {
      method: 'POST',
      body: JSON.stringify({ unlocked, confirmationPhrase })
    }, role);
  }

  async getMarketData(accountId: string, symbol: string, timeframe: string, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request<MarketDataResponse>(
      `/api/mt5/market-data/${encodeURIComponent(accountId)}/${encodeURIComponent(symbol)}?timeframe=${encodeURIComponent(timeframe)}`,
      { method: 'GET' },
      role
    );
  }

  async createCommand(input: {
    accountId: string;
    idempotencyKey: string;
    requestedEnvironment: MT5AccountMode;
    action: 'PLACE_MARKET_ORDER' | 'PLACE_PENDING_ORDER' | 'MODIFY_POSITION' | 'CLOSE_POSITION' | 'CANCEL_ORDER';
    symbol: string;
    side?: 'BUY' | 'SELL' | 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP';
    volume?: number;
    price?: number;
    stopLoss?: number;
    takeProfit?: number;
    ticket?: string;
    comment?: string;
  }) {
    return this.request<Record<string, any>>('/api/mt5/commands', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  }

  // Universal Multi-Broker Gateway endpoints
  async getUniversalAdapters() {
    const res = await fetch('/api/universal/adapters');
    if (!res.ok) throw new Error('Unable to load universal broker adapters.');
    return res.json() as Promise<{ adapters: UniversalAdapterDescriptor[] }>;
  }

  async getUniversalOverview(role: 'TRADER' | 'OWNER' = 'TRADER') {
    const [accountsRes, symbolsRes] = await Promise.all([
      this.request<{ accounts: UniversalNormalizedAccount[]; portfolio: UniversalPortfolioSummary }>('/api/universal/accounts', { method: 'GET' }, role),
      this.request<{ specs: UniversalSymbolSpec[]; mappings: UniversalSymbolMapping[] }>('/api/universal/symbols', { method: 'GET' }, role)
    ]);
    return {
      accounts: accountsRes.accounts,
      portfolio: accountsRes.portfolio,
      specs: symbolsRes.specs,
      mappings: symbolsRes.mappings
    };
  }

  async createAdapterPairingCode(adapterId: string, label: string, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request<PairingCodeResult>(
      `/api/universal/adapters/${encodeURIComponent(adapterId)}/pairing-code`,
      { method: 'POST', body: JSON.stringify({ label }) },
      role
    );
  }

  async disconnectAdapterDevice(adapterId: string, deviceOrAccountId: string, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request(
      `/api/universal/adapters/${encodeURIComponent(adapterId)}/disconnect`,
      { method: 'POST', body: JSON.stringify({ deviceId: deviceOrAccountId }) },
      role
    );
  }

  async reconcileAdapterDevice(adapterId: string, deviceOrAccountId: string, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request<{ summary: string; resolved: string[]; unresolved: string[] }>(
      `/api/universal/adapters/${encodeURIComponent(adapterId)}/reconcile`,
      { method: 'POST', body: JSON.stringify({ deviceId: deviceOrAccountId }) },
      role
    );
  }

  async submitUniversalCommand(payload: UniversalCommandRequest, role: 'TRADER' | 'OWNER' = 'TRADER') {
    return this.request<UniversalCommandResult>(
      '/api/universal/commands',
      { method: 'POST', body: JSON.stringify(payload) },
      role
    );
  }

  connectSocket(
    token: string,
    onSnapshot: (snap: MT5UiSnapshot) => void,
    onStatus: (connected: boolean) => void
  ): () => void {
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const open = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/ui?token=${encodeURIComponent(token)}`;
      ws = new WebSocket(url);

      ws.onopen = () => onStatus(true);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg?.type === 'gateway.snapshot' && msg.data) {
            onSnapshot(msg.data as MT5UiSnapshot);
          }
        } catch {
          // Ignore malformed WS frame
        }
      };
      ws.onclose = () => {
        onStatus(false);
        if (!closed) {
          reconnectTimer = window.setTimeout(open, 3500);
        }
      };
      ws.onerror = () => {
        onStatus(false);
      };
    };

    open();

    return () => {
      closed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }
}

export interface UniversalAdapterCapabilities {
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

export interface UniversalAdapterDescriptor {
  adapterId: string;
  platformId: string;
  displayName: string;
  version: string;
  priority: number;
  integrationStatus: 'AVAILABLE_VERIFIED' | 'AVAILABLE_UNVERIFIED' | 'IN_DEVELOPMENT' | 'REQUIRES_CREDENTIALS' | 'UNSUPPORTED';
  transportSummary: string;
  description: string;
  setupRequirements: string[];
  limitations: string[];
  capabilities: UniversalAdapterCapabilities;
  connectorDownloadUrl?: string;
}

export interface UniversalNormalizedAccount {
  adapterId: string;
  platformId: string;
  accountId: string;
  deviceId: string | null;
  brokerName: string;
  serverName: string;
  maskedLogin: string;
  environment: MT5AccountMode;
  currency: string;
  leverage: number;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  floatingPnl: number;
  connectionStatus: string;
  lastSyncUtc: string | null;
  source: string;
}

export interface UniversalPortfolioSummary {
  accountCount: number;
  connectedAccountCount: number;
  totalBalance: number;
  totalEquity: number;
  totalFloatingPnl: number;
  openPositionCount: number;
  pendingOrderCount: number;
  perAccountRiskCeilingPct: number;
  emergencyStopActive: boolean;
  realAuthorized: boolean;
}

export interface UniversalSymbolSpec {
  adapterId: string;
  accountId: string;
  brokerId: string;
  nativeSymbol: string;
  canonicalSymbol: string;
  digits: number;
  tickSize: number;
  tickValue: number;
  contractSize: number;
  volumeStep: number;
  bid: number;
  ask: number;
  source: string;
}

export interface UniversalSymbolMapping {
  adapterId: string;
  accountId: string;
  brokerId: string;
  nativeSymbol: string;
  canonicalSymbol: string;
  category: string;
  explicitOverride: boolean;
}

export interface UniversalCommandRequest {
  adapterId: string;
  accountId: string;
  idempotencyKey: string;
  requestedEnvironment: MT5AccountMode;
  action: 'PLACE_MARKET_ORDER' | 'PLACE_PENDING_ORDER' | 'MODIFY_POSITION' | 'CLOSE_POSITION' | 'CANCEL_ORDER';
  nativeSymbol: string;
  side?: 'BUY' | 'SELL';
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
  state: string;
  brokerRetcode?: number | null;
  brokerMessage?: string | null;
  message?: string;
  rejectionReason?: string | null;
}

export const mt5Client = new MT5Client();
