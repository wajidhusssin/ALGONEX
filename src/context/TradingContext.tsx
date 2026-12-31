import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  AccountInfo,
  BrokerConnection,
  MarketPrice,
  Strategy,
  Position,
  Order,
  TradeRecord,
  RiskSettings,
  NotificationItem,
  AuditLog,
  TradingEnvironment,
  ActiveTab
} from '../types/trading';
import {
  mt5Client,
  type MT5UiSnapshot,
  type PairingCodeResult
} from '../lib/mt5Client';

interface TradingContextType {
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  userRole: 'trader' | 'owner';
  setUserRole: (role: 'trader' | 'owner') => void;
  loginOwner: (password: string) => Promise<void>;
  environment: TradingEnvironment;
  setEnvironment: (env: TradingEnvironment) => void;
  realUnlocked: boolean;
  unlockRealEnvironment: (confirmed: boolean) => Promise<{ ok: boolean; error?: string }>;
  account: AccountInfo;
  brokerConnections: BrokerConnection[];
  mt5Snapshot: MT5UiSnapshot | null;
  mt5WsConnected: boolean;
  mt5FeedLive: boolean;
  mt5Error: string | null;
  refreshMt5Snapshot: () => Promise<void>;
  generatePairingCode: (label: string) => Promise<PairingCodeResult>;
  disconnectMt5Terminal: (terminalId: string) => Promise<void>;
  reconcileMt5Terminal: (terminalId: string) => Promise<string>;
  connectBroker: (config: { brokerName: string; server: string; login: string; pass: string }) => Promise<void>;
  marketPrices: MarketPrice[];
  strategies: Strategy[];
  addStrategy: (strategy: Strategy) => Promise<void>;
  updateStrategyState: (id: string, state: Strategy['state']) => Promise<void>;
  updateStrategyBotSettings: (id: string, settings: NonNullable<Strategy['botSettings']>) => Promise<void>;
  deleteStrategy: (id: string) => Promise<void>;
  positions: Position[];
  closePosition: (id: string) => void;
  openPosition: (pos: Omit<Position, 'id' | 'currentPrice' | 'profit' | 'openTime'>) => void;
  orders: Order[];
  cancelOrder: (id: string) => void;
  tradeHistory: TradeRecord[];
  riskSettings: RiskSettings;
  updateRiskSettings: (settings: Partial<RiskSettings>) => void;
  toggleEmergencyStop: () => Promise<void>;
  notifications: NotificationItem[];
  markNotificationRead: (id: string) => void;
  addNotification: (item: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>) => void;
  auditLogs: AuditLog[];
  addAuditLog: (action: string, details: string) => void;
}

const TradingContext = createContext<TradingContextType | undefined>(undefined);

const emptyAccount = (env: TradingEnvironment): AccountInfo => ({
  login: 'No Terminal',
  server: 'Not connected',
  balance: 0,
  equity: 0,
  margin: 0,
  freeMargin: 0,
  leverage: '—',
  currency: 'USD',
  environment: env
});

export const TradingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('cabnexa_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('cabnexa_theme', theme);
  }, [theme]);

  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    const saved = localStorage.getItem('algonex_active_tab');
    return saved ? saved as ActiveTab : 'dashboard';
  });
  const setActiveTab = (tab: ActiveTab) => {
    setActiveTabState(tab);
    localStorage.setItem('algonex_active_tab', tab);
  };
  const [userRole, setUserRoleState] = useState<'trader' | 'owner'>('trader');
  const setUserRole = (role: 'trader' | 'owner') => {
    if (role === 'trader') { mt5Client.clearSession(); setUserRoleState('trader'); }
    else if (mt5Client.hasOwnerSession()) setUserRoleState('owner');
  };
  const loginOwner = async (password: string) => {
    await mt5Client.loginOwner(password);
    setUserRoleState('owner');
    setActiveTab('owner_dashboard');
  };
  const [environment, setEnvironment] = useState<TradingEnvironment>('DEMO');
  const [realUnlocked, setRealUnlocked] = useState<boolean>(false);

  const [mt5Snapshot, setMt5Snapshot] = useState<MT5UiSnapshot | null>(null);
  const [mt5WsConnected, setMt5WsConnected] = useState<boolean>(false);
  const [mt5Error, setMt5Error] = useState<string | null>(null);

  const [account, setAccount] = useState<AccountInfo>(emptyAccount('DEMO'));
  const [brokerConnections, setBrokerConnections] = useState<BrokerConnection[]>([]);
  const [marketPrices, setMarketPrices] = useState<MarketPrice[]>([]);
  const [strategies, setStrategies] = useState<Strategy[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tradeHistory, setTradeHistory] = useState<TradeRecord[]>([]);

  const [riskSettings, setRiskSettings] = useState<RiskSettings>({
    maxRiskPerTrade: 1.0,
    maxCombinedRisk: 2.0, // Immutable ceiling 2.0%
    dailyLossLimit: 1500.0,
    maxDrawdown: 5.0,
    maxOpenPositions: 5,
    emergencyStop: false
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const previousBrokerPositions = useRef<{ accountId: string; positions: Map<string, { symbol: string; side: string; volume: number; openPrice: number }> } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const applySnapshot = useCallback((snap: MT5UiSnapshot) => {
    setMt5Snapshot(snap);
    setMt5Error(null);

    // Sync server-side immutable safety locks
    setRiskSettings((prev) => ({
      ...prev,
      emergencyStop: snap.state.emergencyStop,
      maxCombinedRisk: 2.0
    }));
    setRealUnlocked(Boolean(snap.state.realAuthorized));

    // Map genuine registered MT5 terminals
    setBrokerConnections(
      snap.connections.map((t) => ({
        id: t.terminalId,
        brokerName: `${t.broker} (${t.label})`,
        server: t.server,
        login: t.maskedLogin,
        status: t.status === 'CONNECTED' ? 'CONNECTED' : 'DISCONNECTED',
        pingMs: t.pingMs,
        lastSync: t.lastSyncUtc || t.lastHeartbeatUtc || 'Never',
        environment: t.accountMode === 'REAL' ? 'REAL' : 'DEMO'
      }))
    );

    // Pick genuine account snapshot matching active environment if available
    const envTarget = environment;
    const matchingAccount = snap.accounts.find(
      (a) => (a.accountMode === 'REAL' ? 'REAL' : 'DEMO') === envTarget
    );

    if (matchingAccount) {
      setAccount({
        login: matchingAccount.maskedLogin,
        server: matchingAccount.server,
        balance: matchingAccount.balance,
        equity: matchingAccount.equity,
        margin: matchingAccount.margin,
        freeMargin: matchingAccount.freeMargin,
        leverage: `1:${matchingAccount.leverage}`,
        currency: matchingAccount.currency,
        environment: matchingAccount.accountMode === 'REAL' ? 'REAL' : 'DEMO'
      });
    } else {
      setAccount(emptyAccount(envTarget));
    }

    // Detect broker-confirmed position opens/closes between authenticated snapshots.
    const currentBrokerPositions = new Map(
      snap.positions.filter((p) => matchingAccount && p.accountId === matchingAccount.accountId)
        .map((p) => [p.ticket, { symbol: p.symbol, side: p.side, volume: p.volume, openPrice: p.openPrice }])
    );
    const previous = previousBrokerPositions.current;
    if (matchingAccount && previous?.accountId === matchingAccount.accountId) {
      const events: NotificationItem[] = [];
      for (const [ticket, position] of currentBrokerPositions) {
        if (!previous.positions.has(ticket)) events.push({
          id: `trade-open-${ticket}-${Date.now()}`, title: 'Trade opened',
          message: `${position.symbol} ${position.side} · ${position.volume} lots · entry ${position.openPrice}`,
          type: 'success', timestamp: new Date().toISOString(), read: false
        });
      }
      for (const [ticket, position] of previous.positions) {
        if (!currentBrokerPositions.has(ticket)) events.push({
          id: `trade-close-${ticket}-${Date.now()}`, title: 'Trade closed',
          message: `${position.symbol} ${position.side} · ${position.volume} lots · ticket ${ticket} is no longer open. Check broker history for the confirmed exit price and P/L.`,
          type: 'info', timestamp: new Date().toISOString(), read: false
        });
      }
      if (events.length) setNotifications((existing) => [...events, ...existing].slice(0, 200));
    }
    previousBrokerPositions.current = matchingAccount
      ? { accountId: matchingAccount.accountId, positions: currentBrokerPositions }
      : null;

    // Map genuine MT5 open positions
    setPositions(
      snap.positions.filter((p) => matchingAccount && p.accountId === matchingAccount.accountId).map((p) => ({
        id: p.ticket,
        symbol: p.symbol,
        type: p.side,
        volume: p.volume,
        openPrice: p.openPrice,
        currentPrice: p.currentPrice,
        sl: p.stopLoss,
        tp: p.takeProfit,
        profit: p.profit,
        swap: p.swap,
        openTime: p.openTimeUtc
      }))
    );

    // Map genuine MT5 pending orders
    setOrders(
      snap.orders.filter((o) => matchingAccount && o.accountId === matchingAccount.accountId).map((o) => ({
        id: o.ticket,
        symbol: o.symbol,
        type: (o.orderType.replace('ORDER_TYPE_', '') as Order['type']) || 'BUY_LIMIT',
        volume: o.volume,
        price: o.openPrice,
        sl: o.stopLoss,
        tp: o.takeProfit,
        status: 'PENDING',
        timestamp: o.setupTimeUtc
      }))
    );

    // Only show symbols and quotes received in the authenticated MT5 snapshot.
    setMarketPrices(
      snap.symbols.filter((s) => matchingAccount && s.accountId === matchingAccount.accountId).map((s) => {
        const symbol = s.symbol.toUpperCase();
        const category: MarketPrice['category'] =
          /XAU|XAG|GOLD|SILVER|PLATINUM|PALLADIUM/.test(symbol) ? 'Metals' :
          /BTC|ETH|USDT|LTC|XRP/.test(symbol) ? 'Crypto' :
          /US30|NAS100|SPX500|GER40|UK100|JP225/.test(symbol) ? 'Indices' :
          'Forex';
        const spreadPips = s.point > 0
          ? Number(((s.ask - s.bid) / (s.digits === 5 || s.digits === 3 ? s.point * 10 : s.point)).toFixed(1))
          : s.spread;
        return {
          symbol: s.symbol,
          name: s.symbol,
          category,
          bid: s.bid,
          ask: s.ask,
          spread: spreadPips,
          high24h: s.ask,
          low24h: s.bid,
          change24h: 0,
          timestamp: s.tickTimeUtc || s.updatedAtUtc
        };
      })
    );

    // Mirror server audit logs
    if (snap.audit.length > 0) {
      setAuditLogs(
        snap.audit.map((a) => ({
          id: a.id,
          action: a.event,
          user: a.userId || 'system',
          details: a.message,
          environment: environment,
          timestamp: a.timestampUtc
        }))
      );
    }
  }, [environment]);

  const roleKey: 'TRADER' | 'OWNER' = userRole === 'owner' ? 'OWNER' : 'TRADER';

  const refreshMt5Snapshot = useCallback(async () => {
    try {
      const snap = await mt5Client.getSnapshot(roleKey);
      applySnapshot(snap);
    } catch (err) {
      setMt5Error(err instanceof Error ? err.message : 'Unable to reach MT5 Gateway.');
    }
  }, [applySnapshot, roleKey]);

  // Establish authenticated WS stream to /ws/ui whenever role changes
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let active = true;

    (async () => {
      try {
        const token = await mt5Client.ensureSession(roleKey);
        if (!active) return;
        const snap = await mt5Client.getSnapshot(roleKey);
        if (!active) return;
        applySnapshot(snap);
        cleanup = mt5Client.connectSocket(
          token,
          (nextSnap) => {
            if (active) applySnapshot(nextSnap);
          },
          (ok) => {
            if (active) setMt5WsConnected(ok);
          }
        );
      } catch (err) {
        if (active) setMt5Error(err instanceof Error ? err.message : 'Gateway initialization error.');
      }
    })();

    return () => {
      active = false;
      cleanup?.();
    };
  }, [roleKey, applySnapshot]);

  useEffect(() => {
    let active = true;
    mt5Client.getStrategies(roleKey).then((saved) => {
      if (active) setStrategies(saved);
    }).catch((err) => {
      if (active) setMt5Error(err instanceof Error ? err.message : 'Saved strategies could not be loaded.');
    });
    return () => { active = false; };
  }, [roleKey]);

  const activeAccountMode = environment;
  const mt5FeedLive = Boolean(
    mt5Snapshot?.connections.some(
      (c) => c.status === 'CONNECTED' && c.terminalConnected && c.accountMode === activeAccountMode
    )
  );

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      return next;
    });
  };

  const unlockRealEnvironment = async (confirmed: boolean): Promise<{ ok: boolean; error?: string }> => {
    if (!confirmed) return { ok: false, error: 'Explicit confirmation is required.' };
    try {
      // The server remains authoritative: only an authenticated Owner can unlock REAL,
      // and the gateway validates the exact confirmation phrase and audits the change.
      const state = await mt5Client.setRealLock(true, 'ENABLE REAL TRADING', roleKey);
      setRealUnlocked(Boolean(state.realAuthorized));
      if (!state.realAuthorized) return { ok: false, error: 'The server did not authorize REAL trading.' };
      setEnvironment('REAL');
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'REAL trading remains locked.' };
    }
  };

  const generatePairingCode = async (label: string) => {
    const res = await mt5Client.createPairingCode(label, roleKey);
    await refreshMt5Snapshot();
    return res;
  };

  const disconnectMt5Terminal = async (terminalId: string) => {
    await mt5Client.disconnectTerminal(terminalId, roleKey);
    await refreshMt5Snapshot();
  };

  const reconcileMt5Terminal = async (terminalId: string) => {
    const res = await mt5Client.reconcileTerminal(terminalId, roleKey);
    await refreshMt5Snapshot();
    return res.summary;
  };

  // Deprecated legacy handler kept for interface compatibility (never simulates connection)
  const connectBroker = async () => {
    throw new Error('Password-based simulated connections are disabled. Use Pairing Code + CABNEXA_Connector.mq5.');
  };

  const addStrategy = async (strat: Strategy) => {
    try {
      const saved = await mt5Client.saveStrategy({ ...strat, state: 'Draft' }, roleKey);
      setStrategies((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      addAuditLog('STRATEGY_CREATE', `Saved new strategy: ${saved.name}`);
    } catch (err) {
      setMt5Error(err instanceof Error ? err.message : 'Strategy could not be saved.');
      throw err;
    }
  };

  const updateStrategyBotSettings = async (id: string, settings: NonNullable<Strategy['botSettings']>) => {
    const safeSettings = {
      ...settings,
      manualRiskPerTradePercent: Math.min(2, Math.max(0.1, settings.manualRiskPerTradePercent)),
      maxRiskPerTradePercent: Math.min(2, Math.max(0.1, settings.maxRiskPerTradePercent)),
      dailyLossLimitPercent: Math.min(10, Math.max(0.1, settings.dailyLossLimitPercent)),
      maxDrawdownPercent: Math.min(20, Math.max(0.5, settings.maxDrawdownPercent)),
      maxOpenPositions: Math.min(10, Math.max(1, Math.floor(settings.maxOpenPositions))),
      autoRiskRewardRatio: Math.min(10, Math.max(0.5, settings.autoRiskRewardRatio)),
      manualStopLossPips: settings.manualStopLossPips === null ? null : Math.max(0.1, settings.manualStopLossPips),
      manualTakeProfitPips: settings.manualTakeProfitPips === null ? null : Math.max(0.1, settings.manualTakeProfitPips)
    };
    const current = strategies.find((strategy) => strategy.id === id);
    if (!current) throw new Error('Saved strategy was not found.');
    const saved = await mt5Client.updateStrategy({ ...current, botSettings: safeSettings }, roleKey);
    setStrategies((prev) => prev.map((strategy) => strategy.id === id ? saved : strategy));
    addAuditLog('STRATEGY_BOT_SETTINGS_UPDATE', 'Saved risk, timeframe and TP settings for strategy ' + id);
  };

  const updateStrategyState = async (id: string, state: Strategy['state']) => {
    if (state === 'DEMO Running' || state === 'REAL Running' || state === 'Backtesting') {
      throw new Error('Bot execution and backtesting are not connected. This strategy state cannot be set.');
    }
    const current = strategies.find((strategy) => strategy.id === id);
    if (!current) throw new Error('Saved strategy was not found.');
    const saved = await mt5Client.updateStrategy({ ...current, state }, roleKey);
    setStrategies((prev) => prev.map((strategy) => strategy.id === id ? saved : strategy));
    addAuditLog('STRATEGY_STATE_CHANGE', `Strategy ${id} state changed to ${state}`);
  };

  const deleteStrategy = async (id: string) => {
    await mt5Client.deleteStrategy(id, roleKey);
    setStrategies((prev) => prev.filter((strategy) => strategy.id !== id));
    addAuditLog('STRATEGY_DELETE', `Deleted strategy ${id}`);
  };

  const closePosition = (_id: string) => {
    throw new Error('Position closing is unavailable until an authenticated broker execution command is implemented. No local close is recorded.');
  };

  const openPosition = (_pos: Omit<Position, 'id' | 'currentPrice' | 'profit' | 'openTime'>) => {
    throw new Error('Local order simulation is disabled. No order was sent or position created.');
  };

  const cancelOrder = (_id: string) => {
    throw new Error('Order cancellation is unavailable until an authenticated broker execution command is implemented. No local cancellation is recorded.');
  };

  const updateRiskSettings = (settings: Partial<RiskSettings>) => {
    const validated = { ...settings };
    if (validated.maxCombinedRisk !== undefined && validated.maxCombinedRisk > 2.0) {
      validated.maxCombinedRisk = 2.0;
    }
    setRiskSettings((prev) => ({ ...prev, ...validated }));
    addAuditLog('RISK_SETTINGS_UPDATE', 'Updated risk parameters.');
  };

  const toggleEmergencyStop = async () => {
    const nextState = !riskSettings.emergencyStop;
    try {
      await mt5Client.setEmergencyStop(
        nextState,
        nextState ? 'Manual Emergency Stop activated from workspace header' : undefined,
        roleKey
      );
      if (nextState) {
        setStrategies((sList) => sList.map((s) => (s.state.includes('Running') ? { ...s, state: 'Paused' } : s)));
      }
      setRiskSettings((prev) => ({ ...prev, emergencyStop: nextState }));
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          title: 'EMERGENCY STOP',
          message: nextState
            ? 'EMERGENCY STOP ACTIVATED server-side. New automated entries and pending orders blocked.'
            : 'Server-side Emergency Stop cleared.',
          type: nextState ? 'error' : 'info',
          timestamp: new Date().toISOString(),
          read: false
        },
        ...prev
      ]);
      await refreshMt5Snapshot();
    } catch (err) {
      setMt5Error(err instanceof Error ? err.message : 'Failed to toggle Emergency Stop.');
    }
  };

  const addNotification = (item: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>) => {
    setNotifications((prev) => [{ ...item, id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, timestamp: new Date().toISOString(), read: false }, ...prev].slice(0, 200));
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const addAuditLog = (action: string, details: string) => {
    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        action,
        user: userRole,
        details,
        environment,
        timestamp: new Date().toISOString()
      },
      ...prev
    ]);
  };

  return (
    <TradingContext.Provider value={{
      theme,
      toggleTheme,
      activeTab,
      setActiveTab,
      userRole,
      setUserRole,
      loginOwner,
      environment,
      setEnvironment,
      realUnlocked,
      unlockRealEnvironment,
      account,
      brokerConnections,
      mt5Snapshot,
      mt5WsConnected,
      mt5FeedLive,
      mt5Error,
      refreshMt5Snapshot,
      generatePairingCode,
      disconnectMt5Terminal,
      reconcileMt5Terminal,
      connectBroker,
      marketPrices,
      strategies,
      addStrategy,
      updateStrategyState,
      updateStrategyBotSettings,
      deleteStrategy,
      positions,
      closePosition,
      openPosition,
      orders,
      cancelOrder,
      tradeHistory,
      riskSettings,
      updateRiskSettings,
      toggleEmergencyStop,
      notifications,
      markNotificationRead,
      addNotification,
      auditLogs,
      addAuditLog
    }}>
      <div className={theme === 'dark' ? 'dark bg-[#0B1220] text-[#F8FAFC] min-h-screen' : 'bg-white text-[#0F172A] min-h-screen'}>
        {children}
      </div>
    </TradingContext.Provider>
  );
};

export const useTrading = () => {
  const context = useContext(TradingContext);
  if (!context) {
    throw new Error('useTrading must be used within a TradingProvider');
  }
  return context;
};
