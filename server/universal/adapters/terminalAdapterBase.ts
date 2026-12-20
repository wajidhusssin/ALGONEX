import { MT5GatewayService, type WorkspaceUserSession } from '../../mt5/gateway.ts';
import type {
  AdapterConnectionStatus,
  AdapterDescriptor,
  BrokerAdapter,
  NormalizedAccount,
  NormalizedCandle,
  NormalizedOrder,
  NormalizedPosition,
  NormalizedSymbolSpec,
  NormalizedTradeRecord,
  UniversalCommandRequest,
  UniversalCommandResult,
  UserContext
} from '../types.ts';
import { UniversalGatewayError } from '../types.ts';
import { SymbolMappingService } from '../symbolMapper.ts';

/**
 * Shared base wrapping a dedicated proprietary terminal gateway instance.
 * MT5 and MT4 each supply their OWN isolated MT5GatewayService + durable store + descriptor.
 */
export class ProprietaryTerminalAdapter implements BrokerAdapter {
  readonly descriptor: AdapterDescriptor;
  readonly gateway: MT5GatewayService;
  private readonly symbolMapper: SymbolMappingService;

  constructor(descriptor: AdapterDescriptor, gateway: MT5GatewayService, symbolMapper: SymbolMappingService) {
    this.descriptor = descriptor;
    this.gateway = gateway;
    this.symbolMapper = symbolMapper;
  }

  private asSession(user: UserContext): WorkspaceUserSession {
    return {
      tokenHash: '',
      userId: user.userId,
      displayName: user.displayName || user.userId,
      role: user.role,
      createdAtMs: 0,
      expiresAtMs: Number.MAX_SAFE_INTEGER
    };
  }

  private normalizeAccount(a: ReturnType<MT5GatewayService['listAccounts']>[number]): NormalizedAccount {
    const terminal = this.gateway.store.getTerminals().find((t) => t.terminalId === a.terminalId);
    const brokerId = `${this.descriptor.platformId}:${a.broker.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    return {
      userId: a.userId,
      brokerId,
      adapterId: this.descriptor.adapterId,
      platformId: this.descriptor.platformId,
      accountId: a.accountId,
      deviceId: a.terminalId,
      brokerName: a.broker,
      serverName: a.server,
      maskedLogin: a.maskedLogin,
      environment: a.accountMode,
      currency: a.currency,
      leverage: a.leverage,
      balance: a.balance,
      equity: a.equity,
      margin: a.margin,
      freeMargin: a.freeMargin,
      marginLevel: a.marginLevel,
      floatingPnl: a.profit,
      tradeAllowed: a.tradeAllowed,
      connectionStatus: terminal?.status === 'CONNECTED'
        ? 'CONNECTED'
        : terminal?.status === 'DEGRADED'
        ? 'DEGRADED'
        : terminal?.status === 'REVOKED'
        ? 'REVOKED'
        : 'DISCONNECTED',
      lastSyncUtc: a.updatedAtUtc,
      source: `${this.descriptor.platformId.toUpperCase()}_AUTHENTICATED`,
      rawBrokerMetadata: {
        brokerOffsetSec: a.brokerOffsetSec,
        connectorVersion: terminal?.connectorVersion || null
      }
    };
  }

  async connect(user: UserContext, options?: Record<string, unknown>) {
    const label = typeof options?.label === 'string' && options.label.trim() ? options.label.trim() : `${this.descriptor.displayName} Terminal`;
    return this.gateway.createPairingCode(this.asSession(user), label);
  }

  async authenticate(payload: Record<string, unknown>) {
    return this.gateway.registerTerminal(payload as Parameters<MT5GatewayService['registerTerminal']>[0]);
  }

  async disconnect(user: UserContext, deviceOrAccountId: string) {
    const term = this.gateway.store.getTerminals().find(
      (t) => t.terminalId === deviceOrAccountId || t.accountId === deviceOrAccountId
    );
    if (!term) throw new UniversalGatewayError(404, 'TERMINAL_NOT_FOUND', `Terminal ${deviceOrAccountId} not found.`);
    return this.gateway.disconnectTerminal(this.asSession(user), term.terminalId);
  }

  async getConnectionStatus(user: UserContext): Promise<AdapterConnectionStatus> {
    const list = this.gateway.listConnections(this.asSession(user));
    const connected = list.filter((t) => t.status === 'CONNECTED');
    const lastHb = list
      .map((t) => t.lastHeartbeatUtc)
      .filter((x): x is string => Boolean(x))
      .sort()
      .reverse()[0] || null;
    return {
      adapterId: this.descriptor.adapterId,
      platformId: this.descriptor.platformId,
      integrationStatus: this.descriptor.integrationStatus,
      connectedTerminals: connected.length,
      totalTerminals: list.length,
      feedHealthy: connected.length > 0,
      lastHeartbeatUtc: lastHb,
      message: connected.length > 0
        ? `${connected.length} authenticated ${this.descriptor.platformId.toUpperCase()} terminal(s) streaming.`
        : `No live ${this.descriptor.platformId.toUpperCase()} terminal connected.`
    };
  }

  async getAccounts(user: UserContext): Promise<NormalizedAccount[]> {
    return this.gateway.listAccounts(this.asSession(user)).map((a) => this.normalizeAccount(a));
  }

  async getAccountInfo(user: UserContext, accountId: string): Promise<NormalizedAccount> {
    const acct = this.gateway.getAccountOwned(this.asSession(user), accountId);
    return this.normalizeAccount(acct);
  }

  async getSymbols(user: UserContext, accountId: string): Promise<NormalizedSymbolSpec[]> {
    const acct = this.gateway.getAccountOwned(this.asSession(user), accountId);
    const brokerId = `${this.descriptor.platformId}:${acct.broker.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    const raw = this.gateway.store.getSymbols().filter((s) => s.accountId === acct.accountId);
    return raw.map((s) => {
      const resolved = this.symbolMapper.resolve(this.descriptor.adapterId, acct.accountId, s.symbol);
      const spec: NormalizedSymbolSpec = {
        userId: s.userId,
        adapterId: this.descriptor.adapterId,
        accountId: s.accountId,
        brokerId,
        nativeSymbol: s.symbol,
        canonicalSymbol: resolved.canonicalSymbol,
        category: resolved.category,
        digits: s.digits,
        point: s.point,
        tickSize: s.tickSize,
        tickValue: s.tickValue,
        contractSize: s.contractSize,
        volumeMin: s.volumeMin,
        volumeMax: s.volumeMax,
        volumeStep: s.volumeStep,
        stopsLevel: s.stopsLevel,
        spreadPoints: s.spread,
        bid: s.bid,
        ask: s.ask,
        last: s.last,
        tickTimeUtc: s.tickTimeUtc,
        source: `${this.descriptor.platformId.toUpperCase()}_AUTHENTICATED`,
        updatedAtUtc: s.updatedAtUtc
      };
      return this.symbolMapper.recordSpec(spec);
    });
  }

  async getSymbolSpecifications(user: UserContext, accountId: string, nativeSymbol: string): Promise<NormalizedSymbolSpec | null> {
    const all = await this.getSymbols(user, accountId);
    return all.find((s) => s.nativeSymbol.toUpperCase() === nativeSymbol.toUpperCase()) || null;
  }

  async subscribeMarketData(user: UserContext, accountId: string, symbols: string[]) {
    this.gateway.getAccountOwned(this.asSession(user), accountId);
    return {
      subscribed: symbols.map((s) => s.toUpperCase()),
      note: 'Configure InpSymbols in the terminal EA to control active Market Watch symbol feeds.'
    };
  }

  async unsubscribeMarketData(_user: UserContext, _accountId: string, symbols: string[]) {
    return { unsubscribed: symbols.map((s) => s.toUpperCase()) };
  }

  async getHistoricalCandles(
    user: UserContext,
    accountId: string,
    nativeSymbol: string,
    timeframe: string
  ): Promise<{ source: string; candles: NormalizedCandle[]; updatedAtUtc: string | null }> {
    const acct = this.gateway.getAccountOwned(this.asSession(user), accountId);
    const key = `${acct.accountId}:${nativeSymbol.toUpperCase()}:${timeframe.toUpperCase()}`;
    const series = this.gateway.store.getCandles().find((c) => c.key === key);
    if (!series) return { source: 'UNAVAILABLE', candles: [], updatedAtUtc: null };
    return {
      source: `${this.descriptor.platformId.toUpperCase()}_AUTHENTICATED`,
      candles: series.candles,
      updatedAtUtc: series.updatedAtUtc
    };
  }

  async getOpenPositions(user: UserContext, accountId: string): Promise<NormalizedPosition[]> {
    const acct = this.gateway.getAccountOwned(this.asSession(user), accountId);
    const brokerId = `${this.descriptor.platformId}:${acct.broker.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    return this.gateway.store
      .getPositions()
      .filter((p) => p.accountId === acct.accountId)
      .map((p) => ({
        userId: p.userId,
        adapterId: this.descriptor.adapterId,
        brokerId,
        accountId: p.accountId,
        positionId: p.ticket,
        nativeSymbol: p.symbol,
        canonicalSymbol: this.symbolMapper.resolve(this.descriptor.adapterId, acct.accountId, p.symbol).canonicalSymbol,
        side: p.side,
        volume: p.volume,
        entryPrice: p.openPrice,
        currentPrice: p.currentPrice,
        stopLoss: p.stopLoss,
        takeProfit: p.takeProfit,
        floatingPnl: p.profit,
        commission: p.commission,
        swap: p.swap,
        openTimeUtc: p.openTimeUtc,
        rawComment: p.comment
      }));
  }

  async getPendingOrders(user: UserContext, accountId: string): Promise<NormalizedOrder[]> {
    const acct = this.gateway.getAccountOwned(this.asSession(user), accountId);
    const brokerId = `${this.descriptor.platformId}:${acct.broker.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    return this.gateway.store
      .getOrders()
      .filter((o) => o.accountId === acct.accountId)
      .map((o) => ({
        userId: o.userId,
        adapterId: this.descriptor.adapterId,
        brokerId,
        accountId: o.accountId,
        orderId: o.ticket,
        nativeSymbol: o.symbol,
        canonicalSymbol: this.symbolMapper.resolve(this.descriptor.adapterId, acct.accountId, o.symbol).canonicalSymbol,
        orderType: o.orderType,
        volume: o.volume,
        requestedPrice: o.openPrice,
        stopLoss: o.stopLoss,
        takeProfit: o.takeProfit,
        status: o.state,
        setupTimeUtc: o.setupTimeUtc,
        rawComment: o.comment
      }));
  }

  async getTradeHistory(user: UserContext, accountId: string): Promise<NormalizedTradeRecord[]> {
    const acct = this.gateway.getAccountOwned(this.asSession(user), accountId);
    const brokerId = `${this.descriptor.platformId}:${acct.broker.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    return this.gateway.store
      .getDeals()
      .filter((d) => d.accountId === acct.accountId)
      .map((d) => ({
        userId: d.userId,
        adapterId: this.descriptor.adapterId,
        brokerId,
        accountId: d.accountId,
        executionId: d.ticket,
        orderId: d.orderTicket,
        nativeSymbol: d.symbol,
        canonicalSymbol: this.symbolMapper.resolve(this.descriptor.adapterId, acct.accountId, d.symbol).canonicalSymbol,
        side: d.dealType,
        entry: d.entry,
        volume: d.volume,
        price: d.price,
        profit: d.profit,
        commission: d.commission,
        swap: d.swap,
        timeUtc: d.timeUtc
      }));
  }

  private exec(user: UserContext, req: UniversalCommandRequest): UniversalCommandResult {
    const cmd = this.gateway.createCommand(this.asSession(user), {
      accountId: req.accountId,
      idempotencyKey: req.idempotencyKey,
      requestedEnvironment: req.requestedEnvironment,
      action: req.action,
      symbol: req.nativeSymbol,
      side: req.side,
      volume: req.volume,
      price: req.price,
      stopLoss: req.stopLoss,
      takeProfit: req.takeProfit,
      ticket: req.ticket,
      comment: req.comment
    });
    return {
      commandId: cmd.commandId,
      adapterId: this.descriptor.adapterId,
      accountId: cmd.accountId,
      state: cmd.state,
      brokerRetcode: cmd.brokerRetcode,
      brokerMessage: cmd.brokerMessage,
      riskEvaluation: cmd.riskEvaluation,
      orderTicket: cmd.orderTicket,
      dealTicket: cmd.dealTicket,
      updatedAtUtc: cmd.updatedAtUtc
    };
  }

  async placeOrder(user: UserContext, req: UniversalCommandRequest) { return this.exec(user, req); }
  async modifyOrder(user: UserContext, req: UniversalCommandRequest) { return this.exec(user, req); }
  async cancelOrder(user: UserContext, req: UniversalCommandRequest) { return this.exec(user, req); }
  async modifyPosition(user: UserContext, req: UniversalCommandRequest) { return this.exec(user, req); }
  async closePosition(user: UserContext, req: UniversalCommandRequest) { return this.exec(user, req); }

  async reconcileAccount(user: UserContext, deviceOrAccountId: string) {
    const term = this.gateway.store.getTerminals().find(
      (t) => t.terminalId === deviceOrAccountId || t.accountId === deviceOrAccountId
    );
    if (!term) throw new UniversalGatewayError(404, 'TERMINAL_NOT_FOUND', 'Terminal not found.');
    const r = this.gateway.reconcileTerminal(this.asSession(user), term.terminalId);
    return {
      summary: r.summary,
      resolved: r.resolvedUnknownCommands,
      unresolved: r.unresolvedCommands
    };
  }

  async getExecutionStatus(user: UserContext, commandId: string): Promise<UniversalCommandResult> {
    const cmd = this.gateway.getCommand(this.asSession(user), commandId);
    return {
      commandId: cmd.commandId,
      adapterId: this.descriptor.adapterId,
      accountId: cmd.accountId,
      state: cmd.state,
      brokerRetcode: cmd.brokerRetcode,
      brokerMessage: cmd.brokerMessage,
      riskEvaluation: cmd.riskEvaluation,
      orderTicket: cmd.orderTicket,
      dealTicket: cmd.dealTicket,
      updatedAtUtc: cmd.updatedAtUtc
    };
  }

  async applyGlobalEmergencyStop(user: UserContext, enabled: boolean, reason?: string) {
    this.gateway.setEmergencyStop(this.asSession(user), enabled, reason);
  }

  async applyGlobalRealLock(user: UserContext, unlocked: boolean, confirmationPhrase?: string) {
    this.gateway.setRealLock(this.asSession(user), unlocked, confirmationPhrase);
  }
}
