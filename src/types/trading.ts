export type TradingEnvironment = 'DEMO' | 'REAL';

export interface AccountInfo {
  login: string;
  server: string;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  leverage: string;
  currency: string;
  environment: TradingEnvironment;
}

export interface BrokerConnection {
  id: string;
  brokerName: string;
  server: string;
  login: string;
  status: 'CONNECTED' | 'DISCONNECTED' | 'CONNECTING';
  pingMs: number;
  lastSync: string;
  environment: TradingEnvironment;
}

export interface MarketPrice {
  symbol: string;
  name: string;
  category: 'Forex' | 'Metals' | 'Indices' | 'Crypto';
  bid: number;
  ask: number;
  spread: number;
  high24h: number;
  low24h: number;
  change24h: number;
  timestamp: string;
}

export type StrategyState = 
  | 'Draft' 
  | 'Backtesting' 
  | 'DEMO Running' 
  | 'REAL Locked' 
  | 'REAL Running' 
  | 'Paused' 
  | 'Stopped' 
  | 'Failed';

export interface StrategyRule {
  indicator: string;
  condition?: string;
  compareTo?: string;
  value?: number;
}

export interface StrategyBotSettings {
  riskMode: 'MANUAL' | 'BOT_MANAGED';
  manualRiskPerTradePercent: number;
  maxRiskPerTradePercent: number;
  dailyLossLimitPercent: number;
  maxDrawdownPercent: number;
  maxOpenPositions: number;
  executionTimeframe: 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4' | 'D1' | 'W1';
  takeProfitMode: 'AUTO' | 'MANUAL';
  autoRiskRewardRatio: number;
  manualStopLossPips: number | null;
  manualTakeProfitPips: number | null;
}

export type StrategyConditionKind =
  | 'CLOSE_ABOVE_PREVIOUS_HIGH'
  | 'CLOSE_BELOW_PREVIOUS_LOW'
  | 'BULLISH_ENGULFING'
  | 'BEARISH_ENGULFING'
  | 'BULLISH_FVG'
  | 'BEARISH_FVG'
  | 'BOS_UP'
  | 'BOS_DOWN'
  | 'CHOCH_UP'
  | 'CHOCH_DOWN'
  | 'EMA_CROSS_ABOVE'
  | 'EMA_CROSS_BELOW'
  | 'RSI_ABOVE'
  | 'RSI_BELOW'
  | 'RSI_CROSS_ABOVE'
  | 'RSI_CROSS_BELOW'
  | 'MACD_CROSS_ABOVE'
  | 'MACD_CROSS_BELOW';

export interface StrategyCondition {
  id: string;
  kind: StrategyConditionKind;
  side: 'LONG' | 'SHORT' | 'ANY';
  provenance: 'SOURCE' | 'MANUAL';
  sourceEvidenceRef?: string | null;
  /** Required only for BOS_UP/BOS_DOWN/CHOCH_UP/CHOCH_DOWN; confirms the swing using right-side candles. */
  swingStrength?: number;
  fastPeriod?: number;
  slowPeriod?: number;
  indicatorPeriod?: number;
  threshold?: number;
  signalPeriod?: number;
}

export interface StrategyExecutionSpec {
  version: 1;
  status: 'INCOMPLETE';
  entryConditions: StrategyCondition[];
  exitConditions: StrategyCondition[];
  entryMatchMode?: 'ALL' | 'ANY';
  exitMatchMode?: 'ALL' | 'ANY';
}

export interface StrategyEvidence {
  id: string;
  rule: string;
  quote: string;
  locator: string;
}

export interface Strategy {
  sourceKind?: 'youtube' | 'document' | 'transcript' | 'custom';
  sourceUrl?: string;
  sourceTitle?: string;
  id: string;
  name: string;
  description: string;
  instrument: string;
  timeframe: string;
  state: StrategyState;
  rules: {
    entry: StrategyRule[];
    exit: StrategyRule[];
    riskPercent: number;
  };
  botSettings?: StrategyBotSettings;
  executionSpec?: StrategyExecutionSpec;
  sourceEvidence?: StrategyEvidence[];
  performance: {
    netProfit: number;
    winRate: number;
    totalTrades: number;
    profitFactor: number;
    maxDrawdown: number;
  };
  createdAt: string;
}

export interface Position {
  id: string;
  symbol: string;
  type: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  currentPrice: number;
  sl: number;
  tp: number;
  profit: number;
  swap: number;
  openTime: string;
}

export interface Order {
  id: string;
  symbol: string;
  type: 'BUY' | 'SELL' | 'BUY_LIMIT' | 'SELL_LIMIT';
  volume: number;
  price: number;
  sl: number;
  tp: number;
  status: 'PENDING' | 'EXECUTED' | 'CANCELLED';
  timestamp: string;
}

export interface TradeRecord {
  id: string;
  symbol: string;
  type: 'BUY' | 'SELL';
  volume: number;
  entryPrice: number;
  exitPrice: number;
  openTime: string;
  closeTime: string;
  pnl: number;
  commission: number;
  swap: number;
  result: 'WIN' | 'LOSS';
  strategyName: string;
  /** Persisted strategy identity; name-only matches must never be used for bot attribution. */
  strategyId?: string;
}

export interface RiskSettings {
  maxRiskPerTrade: number; // e.g. 1.0%
  maxCombinedRisk: number; // immutable ceiling 2.0%
  dailyLossLimit: number; // e.g. $1,000
  maxDrawdown: number; // e.g. 5.0%
  maxOpenPositions: number;
  emergencyStop: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  timestamp: string;
  read: boolean;
}

export interface AuditLog {
  id: string;
  action: string;
  user: string;
  details: string;
  environment: string;
  timestamp: string;
}

export type ActiveTab = 
  | 'dashboard'
  | 'live_trading'
  | 'mt5_web_terminal'
  | 'charts'
  | 'broker_connections'
  | 'broker_finder'
  | 'trading_accounts'
  | 'strategy_builder'
  | 'my_strategies'
  | 'backtesting'
  | 'automated_trading'
  | 'ctrader_bot_system'
  | 'open_positions'
  | 'orders'
  | 'trade_history'
  | 'analytics'
  | 'ai_assistant'
  | 'risk_management'
  | 'notifications'
  | 'market_intelligence'
  | 'economic_calendar'
  | 'settings'
  | 'owner_dashboard'
  | 'user_management'
  | 'broker_management'
  | 'account_monitoring'
  | 'strategy_monitoring'
  | 'system_health'
  | 'execution_logs'
  | 'security_permissions'
  | 'global_risk_controls'
  | 'audit_logs'
  | 'platform_configuration';
