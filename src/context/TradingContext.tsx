import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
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
  addStrategy: (strategy: Strategy) => void;
  updateStrategyState: (id: string, state: Strategy['state']) => void;
  deleteStrategy: (id: string) => void;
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

const referenceMarketCatalog: MarketPrice[] = [
  { symbol: 'EURUSD', name: 'Euro vs US Dollar', category: 'Forex', bid: 1.08452, ask: 1.08465, spread: 1.3, high24h: 1.08920, low24h: 1.08150, change24h: 0.0, timestamp: '' },
  { symbol: 'GBPUSD', name: 'British Pound vs US Dollar', category: 'Forex', bid: 1.27120, ask: 1.27138, spread: 1.8, high24h: 1.27650, low24h: 1.26800, change24h: 0.0, timestamp: '' },
  { symbol: 'XAUUSD', name: 'Gold vs US Dollar', category: 'Metals', bid: 2654.80, ask: 2655.20, spread: 4.0, high24h: 2668.50, low24h: 2640.10, change24h: 0.0, timestamp: '' },
  { symbol: 'BTCUSD', name: 'Bitcoin vs US Dollar', category: 'Crypto', bid: 95420.0, ask: 95460.0, spread: 40.0, high24h: 96800.0, low24h: 94100.0, change24h: 0.0, timestamp: '' },
  { symbol: 'US30', name: 'Wall Street 30 Index', category: 'Indices', bid: 43620.5, ask: 43624.5, spread: 4.0, high24h: 43850.0, low24h: 43400.0, change24h: 0.0, timestamp: '' }
];

const initialStrategies: Strategy[] = [
  {
    id: 'strat-1',
    name: 'EMA Crossover & RSI Trend Momentum',
    description: 'Enters BUY when 20 EMA crosses above 50 EMA and RSI is above 50 on M15 timeframe.',
    instrument: 'EURUSD',
    timeframe: 'M15',
    state: 'Draft',
    rules: {
      entry: [
        { indicator: 'EMA 20', condition: 'crosses_above', compareTo: 'EMA 50' },
        { indicator: 'RSI 14', condition: 'greater_than', value: 50 }
      ],
      exit: [
        { indicator: 'Stop Loss', value: 30 },
        { indicator: 'Take Profit', value: 60 }
      ],
      riskPercent: 1.0
    },
    performance: {
      netProfit: 0,
      winRate: 0,
      totalTrades: 0,
      profitFactor: 0,
      maxDrawdown: 0
    },
    createdAt: new Date(Date.now() - 86400000 * 14).toISOString()
  },
  {
    id: 'strat-2',
    name: 'Gold Breakout & Liquidity Sweep',
    description: 'Trades London session breakouts on XAUUSD using support and resistance confirmation.',
    instrument: 'XAUUSD',
    timeframe: 'H1',
    state: 'Draft',
    rules: {
      entry: [
        { indicator: 'Resistance Level', condition: 'breakout', value: 2660 },
        { indicator: 'ATR 14', condition: 'less_than', value: 15 }
      ],
      exit: [
        { indicator: 'Stop Loss', value: 45 },
        { indicator: 'Take Profit', value: 90 }
      ],
      riskPercent: 0.8
    },
    performance: {
      netProfit: 0,
      winRate: 0,
      totalTrades: 0,
      profitFactor: 0,
      maxDrawdown: 0
    },
    createdAt: new Date(Date.now() - 86400000 * 3).toISOString()
  }
];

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

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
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
  const [marketPrices, setMarketPrices] = useState<MarketPrice[]>(referenceMarketCatalog);
  const [strategies, setStrategies] = useState<Strategy[]>(initialStrategies);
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

  const [notifications, setNotifications] = useState<NotificationItem[]>([
    {
      id: 'notif-boot',
      title: 'MT5 Gateway Ready',
      message: 'No MT5 terminal connected yet. Pair CABNEXA_Connector.mq5 from Broker Connections.',
      type: 'info',
      timestamp: new Date().toISOString(),
      read: false
    }
  ]);

  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([
    {
      id: 'aud-boot',
      action: 'GATEWAY_READY',
      user: 'system',
      details: 'CABNEXA Proprietary MT5 Gateway initialized. Awaiting authenticated terminal connection.',
      environment: 'DEMO',
      timestamp: new Date().toISOString()
    }
  ]);

  const applySnapshot = useCallback((snap: MT5UiSnapshot) => {
    setMt5Snapshot(snap);
    setMt5Error(null);

    // Sync server-side immutable safety locks
    setRiskSettings((prev) => ({
      ...prev,
      emergencyStop: snap.state.emergencyStop,
      maxCombinedRisk: 2.0
    }));
    setRealUnlocked(snap.state.realAuthorized);
    if (!snap.state.realAuthorized) {
      setEnvironment('DEMO');
    }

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
    const envTarget = snap.state.realAuthorized ? environment : 'DEMO';
    const matchingAccount =
      snap.accounts.find((a) => (a.accountMode === 'REAL' ? 'REAL' : 'DEMO') === envTarget) ||
      snap.accounts[0];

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

    // Map genuine MT5 open positions
    setPositions(
      snap.positions.map((p) => ({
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
      snap.orders.map((o) => ({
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

    // Overlay genuine MT5 ticks onto market catalog (never fabricate live prices)
    if (snap.symbols.length > 0) {
      setMarketPrices((prev) => {
        const bySym = new Map(prev.map((m) => [m.symbol.toUpperCase(), m]));
        for (const s of snap.symbols) {
          const existing = bySym.get(s.symbol.toUpperCase());
          const spreadPips = s.point > 0 ? Number(((s.ask - s.bid) / (s.digits === 5 || s.digits === 3 ? s.point * 10 : s.point)).toFixed(1)) : s.spread;
          bySym.set(s.symbol.toUpperCase(), {
            symbol: s.symbol,
            name: existing?.name || `${s.symbol} (MT5)`,
            category: existing?.category || 'Forex',
            bid: s.bid,
            ask: s.ask,
            spread: spreadPips,
            high24h: Math.max(existing?.high24h || s.ask, s.ask),
            low24h: existing ? Math.min(existing.low24h, s.bid) : s.bid,
            change24h: existing?.change24h || 0,
            timestamp: s.tickTimeUtc || s.updatedAtUtc
          });
        }
        return Array.from(bySym.values());
      });
    }

    // Mirror server audit logs
    if (snap.audit.length > 0) {
      setAuditLogs(
        snap.audit.map((a) => ({
          id: a.id,
          action: a.event,
          user: a.userId || 'system',
          details: a.message,
          environment: snap.state.realAuthorized ? 'REAL' : 'DEMO',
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

  const mt5FeedLive = Boolean(
    mt5Snapshot?.connections.some((c) => c.status === 'CONNECTED' && c.terminalConnected)
  );

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      return next;
    });
  };

  const unlockRealEnvironment = async (confirmed: boolean): Promise<{ ok: boolean; error?: string }> => {
    try {
      const state = await mt5Client.setRealLock(
        confirmed,
        confirmed ? 'ENABLE REAL TRADING' : undefined,
        roleKey
      );
      setRealUnlocked(state.realAuthorized);
      setEnvironment(state.realAuthorized ? 'REAL' : 'DEMO');
      await refreshMt5Snapshot();
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          title: state.realAuthorized ? 'REAL Environment Unlocked' : 'REAL Environment Locked',
          message: state.realAuthorized
            ? 'Server-side REAL trading unlocked. Immutable 2.0% ceiling remains enforced.'
            : 'REAL trading locked server-side. Returned to DEMO mode.',
          type: state.realAuthorized ? 'warning' : 'info',
          timestamp: new Date().toISOString(),
          read: false
        },
        ...prev
      ]);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to update REAL lock.' };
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

  const addStrategy = (strat: Strategy) => {
    setStrategies((prev) => [strat, ...prev]);
    addAuditLog('STRATEGY_CREATE', `Created new strategy: ${strat.name}`);
  };

  const updateStrategyState = (id: string, state: Strategy['state']) => {
    setStrategies((prev) => prev.map((s) => (s.id === id ? { ...s, state } : s)));
    addAuditLog('STRATEGY_STATE_CHANGE', `Strategy ${id} state changed to ${state}`);
  };

  const deleteStrategy = (id: string) => {
    setStrategies((prev) => prev.filter((s) => s.id !== id));
    addAuditLog('STRATEGY_DELETE', `Deleted strategy ${id}`);
  };

  const closePosition = (id: string) => {
    const pos = positions.find((p) => p.id === id);
    if (!pos) return;
    setPositions((prev) => prev.filter((p) => p.id !== id));
    setTradeHistory((prev) => [
      {
        id: `TRD-${Date.now()}`,
        symbol: pos.symbol,
        type: pos.type,
        volume: pos.volume,
        entryPrice: pos.openPrice,
        exitPrice: pos.currentPrice,
        openTime: pos.openTime,
        closeTime: new Date().toISOString(),
        pnl: pos.profit,
        commission: -3.5,
        swap: pos.swap,
        result: pos.profit >= 0 ? 'WIN' : 'LOSS',
        strategyName: 'Manual / Autonomous Execution'
      },
      ...prev
    ]);
    addAuditLog('POSITION_CLOSE', `Closed position ${id} with PnL $${pos.profit}`);
  };

  const openPosition = (pos: Omit<Position, 'id' | 'currentPrice' | 'profit' | 'openTime'>) => {
    const newPos: Position = {
      ...pos,
      id: `POS-${Math.floor(Math.random() * 9000) + 1000}`,
      currentPrice: pos.openPrice,
      profit: 0.0,
      openTime: new Date().toISOString()
    };
    setPositions((prev) => [newPos, ...prev]);
    addAuditLog('POSITION_OPEN', `Local preview ${pos.type} position on ${pos.symbol} (${pos.volume} lots)`);
  };

  const cancelOrder = (id: string) => {
    setOrders((prev) => prev.filter((o) => o.id !== id));
    addAuditLog('ORDER_CANCEL', `Cancelled pending order ${id}`);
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
