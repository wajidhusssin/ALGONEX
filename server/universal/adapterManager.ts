import path from 'path';
import { MT5GatewayService } from '../mt5/gateway.ts';
import { MAX_COMBINED_RISK_PCT } from '../mt5/types.ts';
import { SymbolMappingService } from './symbolMapper.ts';
import { ProprietaryTerminalAdapter } from './adapters/terminalAdapterBase.ts';
import { createCTraderAdapter } from './adapters/ctraderAdapter.ts';
import { createFixAdapter } from './adapters/fixAdapter.ts';
import { createOfficialApiAdapter } from './adapters/officialApiAdapter.ts';
import {
  UniversalGatewayError,
  type AdapterConnectionStatus,
  type AdapterDescriptor,
  type BrokerAdapter,
  type NormalizedAccount,
  type NormalizedOrder,
  type NormalizedPosition,
  type NormalizedSymbolSpec,
  type UniversalCommandRequest,
  type UniversalCommandResult,
  type UserContext
} from './types.ts';

export interface PortfolioExposureSummary {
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

export class BrokerAdapterManager {
  readonly symbolMapper = new SymbolMappingService();
  private readonly adapters = new Map<string, BrokerAdapter>();

  register(adapter: BrokerAdapter) {
    if (this.adapters.has(adapter.descriptor.adapterId)) {
      throw new Error(`Adapter "${adapter.descriptor.adapterId}" is already registered.`);
    }
    this.adapters.set(adapter.descriptor.adapterId, adapter);
  }

  getAdapter(adapterId: string): BrokerAdapter {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new UniversalGatewayError(404, 'ADAPTER_NOT_FOUND', `Broker adapter "${adapterId}" is not registered.`);
    }
    return adapter;
  }

  listDescriptors(): AdapterDescriptor[] {
    return Array.from(this.adapters.values())
      .map((a) => a.descriptor)
      .sort((a, b) => a.priority - b.priority);
  }

  async listStatuses(user: UserContext): Promise<AdapterConnectionStatus[]> {
    const list = Array.from(this.adapters.values()).sort((a, b) => a.descriptor.priority - b.descriptor.priority);
    return Promise.all(list.map((a) => a.getConnectionStatus(user)));
  }

  async listAllAccounts(user: UserContext): Promise<NormalizedAccount[]> {
    const out: NormalizedAccount[] = [];
    for (const adapter of this.adapters.values()) {
      const accounts = await adapter.getAccounts(user);
      out.push(...accounts);
    }
    return out;
  }

  async getPortfolioSummary(user: UserContext): Promise<PortfolioExposureSummary> {
    const accounts = await this.listAllAccounts(user);
    let openPositionCount = 0;
    let pendingOrderCount = 0;
    let totalBalance = 0;
    let totalEquity = 0;
    let totalFloatingPnl = 0;
    let connectedAccountCount = 0;

    for (const acct of accounts) {
      totalBalance += acct.balance;
      totalEquity += acct.equity;
      totalFloatingPnl += acct.floatingPnl;
      if (acct.connectionStatus === 'CONNECTED') connectedAccountCount++;
      const adapter = this.adapters.get(acct.adapterId);
      if (adapter) {
        const pos = await adapter.getOpenPositions(user, acct.accountId);
        const ord = await adapter.getPendingOrders(user, acct.accountId);
        openPositionCount += pos.length;
        pendingOrderCount += ord.length;
      }
    }

    const mt5 = this.adapters.get('mt5') as ProprietaryTerminalAdapter | undefined;
    const state = mt5?.gateway.store.getState();

    return {
      accountCount: accounts.length,
      connectedAccountCount,
      totalBalance: Number(totalBalance.toFixed(2)),
      totalEquity: Number(totalEquity.toFixed(2)),
      totalFloatingPnl: Number(totalFloatingPnl.toFixed(2)),
      openPositionCount,
      pendingOrderCount,
      perAccountRiskCeilingPct: MAX_COMBINED_RISK_PCT,
      emergencyStopActive: Boolean(state?.emergencyStop),
      realAuthorized: Boolean(state?.realAuthorized)
    };
  }

  async listAllSymbols(user: UserContext, filter?: { adapterId?: string; accountId?: string; canonicalSymbol?: string }): Promise<NormalizedSymbolSpec[]> {
    const accounts = await this.listAllAccounts(user);
    const out: NormalizedSymbolSpec[] = [];
    for (const acct of accounts) {
      if (filter?.adapterId && acct.adapterId !== filter.adapterId) continue;
      if (filter?.accountId && acct.accountId !== filter.accountId) continue;
      const adapter = this.adapters.get(acct.adapterId);
      if (!adapter) continue;
      const specs = await adapter.getSymbols(user, acct.accountId);
      for (const s of specs) {
        if (filter?.canonicalSymbol && s.canonicalSymbol !== filter.canonicalSymbol.toUpperCase()) continue;
        out.push(s);
      }
    }
    return out;
  }

  async listAllPositions(user: UserContext): Promise<NormalizedPosition[]> {
    const accounts = await this.listAllAccounts(user);
    const out: NormalizedPosition[] = [];
    for (const acct of accounts) {
      const adapter = this.adapters.get(acct.adapterId);
      if (adapter) out.push(...(await adapter.getOpenPositions(user, acct.accountId)));
    }
    return out;
  }

  async listAllOrders(user: UserContext): Promise<NormalizedOrder[]> {
    const accounts = await this.listAllAccounts(user);
    const out: NormalizedOrder[] = [];
    for (const acct of accounts) {
      const adapter = this.adapters.get(acct.adapterId);
      if (adapter) out.push(...(await adapter.getPendingOrders(user, acct.accountId)));
    }
    return out;
  }

  /**
   * Capability-checked command router across all registered adapters.
   * Unsupported operations are rejected honestly (never emulated).
   */
  async routeCommand(user: UserContext, req: UniversalCommandRequest): Promise<UniversalCommandResult> {
    const adapter = this.getAdapter(req.adapterId);
    const caps = adapter.descriptor.capabilities;

    if (req.action === 'PLACE_MARKET_ORDER' && !caps.marketOrders) {
      throw new UniversalGatewayError(422, 'CAPABILITY_UNSUPPORTED', `${adapter.descriptor.displayName} does not support market orders.`);
    }
    if (req.action === 'PLACE_PENDING_ORDER') {
      if (req.isStopLimit && !caps.stopLimitOrders) {
        throw new UniversalGatewayError(422, 'CAPABILITY_UNSUPPORTED', `${adapter.descriptor.displayName} does not support Stop-Limit pending orders.`);
      }
      if ((req.side === 'BUY_LIMIT' || req.side === 'SELL_LIMIT') && !caps.limitOrders) {
        throw new UniversalGatewayError(422, 'CAPABILITY_UNSUPPORTED', `${adapter.descriptor.displayName} does not support limit orders.`);
      }
      if ((req.side === 'BUY_STOP' || req.side === 'SELL_STOP') && !caps.stopOrders) {
        throw new UniversalGatewayError(422, 'CAPABILITY_UNSUPPORTED', `${adapter.descriptor.displayName} does not support stop orders.`);
      }
      return adapter.placeOrder(user, req);
    }
    if (req.action === 'MODIFY_POSITION') {
      if (!caps.modifySLTP) {
        throw new UniversalGatewayError(422, 'CAPABILITY_UNSUPPORTED', `${adapter.descriptor.displayName} does not support SL/TP modifications.`);
      }
      return adapter.modifyPosition(user, req);
    }
    if (req.action === 'CLOSE_POSITION') {
      if (!caps.fullClose) {
        throw new UniversalGatewayError(422, 'CAPABILITY_UNSUPPORTED', `${adapter.descriptor.displayName} does not support closing positions.`);
      }
      return adapter.closePosition(user, req);
    }
    if (req.action === 'CANCEL_ORDER') {
      if (!caps.cancelOrder) {
        throw new UniversalGatewayError(422, 'CAPABILITY_UNSUPPORTED', `${adapter.descriptor.displayName} does not support cancelling pending orders.`);
      }
      return adapter.cancelOrder(user, req);
    }
    if (req.action === 'PLACE_MARKET_ORDER') {
      return adapter.placeOrder(user, req);
    }
    throw new UniversalGatewayError(422, 'ACTION_UNSUPPORTED', 'The requested broker command action is not supported.');
  }

  /**
   * Authoritative Emergency Stop broadcast across EVERY registered adapter.
   */
  async broadcastEmergencyStop(user: UserContext, enabled: boolean, reason?: string) {
    for (const adapter of this.adapters.values()) {
      await adapter.applyGlobalEmergencyStop(user, enabled, reason);
    }
    return {
      emergencyStop: enabled,
      reason: enabled ? reason || 'Global Emergency Stop activated across all adapters.' : null,
      adaptersNotified: Array.from(this.adapters.keys())
    };
  }

  /**
   * Global REAL lock across EVERY registered adapter.
   */
  async broadcastRealLock(user: UserContext, unlocked: boolean, confirmationPhrase?: string) {
    for (const adapter of this.adapters.values()) {
      await adapter.applyGlobalRealLock(user, unlocked, confirmationPhrase);
    }
    return {
      realAuthorized: unlocked,
      adaptersUpdated: Array.from(this.adapters.keys())
    };
  }

  destroy() {
    const mt4 = this.adapters.get('mt4') as ProprietaryTerminalAdapter | undefined;
    mt4?.gateway.destroy();
  }
}

export function createDefaultAdapterManager(
  mt5Gateway: MT5GatewayService,
  options?: { mt4DataDir?: string; enableMt4Sweep?: boolean; now?: () => number }
) {
  const manager = new BrokerAdapterManager();

  // Priority 1 — Proprietary MT5 Adapter (wraps existing MT5GatewayService)
  manager.register(
    new ProprietaryTerminalAdapter(
      {
        adapterId: 'mt5',
        platformId: 'mt5',
        displayName: 'MetaTrader 5 (MT5)',
        version: '1.0.0',
        priority: 1,
        integrationStatus: 'AVAILABLE_UNVERIFIED',
        transportSummary: 'WSS (/ws/mt5) + HTTPS WebRequest (/api/mt5/connector/*)',
        description:
          'CABNEXA proprietary broker-independent MQL5 Expert Advisor connecting directly to your MetaTrader 5 terminal with zero stored broker passwords.',
        setupRequirements: [
          'Download CABNEXA_Connector.mq5 and compile in MetaEditor.',
          'Allowlist your CABNEXA origin under Tools → Options → Expert Advisors.',
          'Generate a one-time pairing code and attach the EA to any DEMO chart.'
        ],
        limitations: [
          'Live broker verification pending attachment to a real MT5 terminal.'
        ],
        capabilities: {
          marketOrders: true,
          limitOrders: true,
          stopOrders: true,
          stopLimitOrders: true,
          modifyPendingOrder: true,
          modifySLTP: true,
          partialClose: true,
          fullClose: true,
          cancelOrder: true,
          historicalCandles: true,
          supportedTimeframes: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'],
          liveTicks: true,
          streamingWebSocket: true,
          accountSync: true,
          reconciliation: true,
          passwordlessPairing: true,
          oauthRequired: false,
          requiresBrokerApproval: false
        },
        connectorDownloadUrl: '/api/mt5/connector/download'
      },
      mt5Gateway,
      manager.symbolMapper
    )
  );

  // Priority 2 — Independent Proprietary MT4 Adapter (separate durable store + native MQL4 EA)
  const mt4Gateway = new MT5GatewayService({
    dataDir: options?.mt4DataDir || path.join(process.cwd(), 'data', 'mt4-gateway'),
    enableSweepTimer: options?.enableMt4Sweep ?? true,
    now: options?.now
  });
  manager.register(
    new ProprietaryTerminalAdapter(
      {
        adapterId: 'mt4',
        platformId: 'mt4',
        displayName: 'MetaTrader 4 (MT4)',
        version: '1.0.0',
        priority: 2,
        integrationStatus: 'AVAILABLE_UNVERIFIED',
        transportSummary: 'HTTPS WebRequest (/api/universal/mt4/*) — native MQL4',
        description:
          'Dedicated MQL4 Expert Advisor for MetaTrader 4 terminals. Completely separate runtime from MQL5 with honest MT4 capability boundaries.',
        setupRequirements: [
          'Download CABNEXA_MT4_Connector.mq4 and compile in MetaEditor 4.',
          'Allowlist your CABNEXA origin under Tools → Options → Expert Advisors.',
          'Generate an MT4 pairing code and attach the EA to a DEMO chart.'
        ],
        limitations: [
          'MT4 does not support Stop-Limit orders or native WebSocket streaming.',
          'Live broker verification pending attachment to a real MT4 terminal.'
        ],
        capabilities: {
          marketOrders: true,
          limitOrders: true,
          stopOrders: true,
          stopLimitOrders: false,
          modifyPendingOrder: true,
          modifySLTP: true,
          partialClose: true,
          fullClose: true,
          cancelOrder: true,
          historicalCandles: true,
          supportedTimeframes: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'],
          liveTicks: true,
          streamingWebSocket: false,
          accountSync: true,
          reconciliation: true,
          passwordlessPairing: true,
          oauthRequired: false,
          requiresBrokerApproval: false
        },
        connectorDownloadUrl: '/api/universal/mt4/download'
      },
      mt4Gateway,
      manager.symbolMapper
    )
  );

  // Priority 3 — Official cTrader Open API (REQUIRES_CREDENTIALS)
  manager.register(createCTraderAdapter());

  // Priority 4 — FIX 4.4 / 4.2 API (IN_DEVELOPMENT)
  manager.register(createFixAdapter());

  // Priority 5 — Official Broker REST/WS APIs (IN_DEVELOPMENT)
  manager.register(createOfficialApiAdapter());

  return { manager, mt4Gateway };
}
