import { ActiveTab } from '../types/trading';

export interface NavMeta {
  title: string;
  section: string;
  description: string;
}

export const NAV_META: Record<ActiveTab, NavMeta> = {
  dashboard: {
    title: 'Overview',
    section: 'Workspace',
    description: 'Portfolio balances, live market quotes, equity curve, and active exposure.',
  },
  mt5_web_terminal: {
    title: 'TradingView + Broker',
    section: 'Trading',
    description: 'Analyse on TradingView and execute manually in the IC Markets WebTrader side by side.',
  },
  live_trading: {
    title: 'Live Chart',
    section: 'Trading',
    description: 'Place market orders with real-time margin checks and risk ceiling validation.',
  },
  charts: {
    title: 'Charts',
    section: 'Trading',
    description: 'Multi-timeframe candlestick analysis with volume and technical indicator overlays.',
  },
  open_positions: {
    title: 'Open Positions',
    section: 'Trading',
    description: 'Monitor active trades, unrealized profit and loss, and stop-loss protection.',
  },
  orders: {
    title: 'Orders',
    section: 'Trading',
    description: 'Review and manage pending limit and stop orders awaiting execution.',
  },
  trade_history: {
    title: 'Trade History',
    section: 'Analytics',
    description: 'Complete execution ledger with commissions, swaps, and strategy attribution.',
  },
  analytics: {
    title: 'Analytics',
    section: 'Analytics',
    description: 'Performance metrics, win rate distribution, and profit factor breakdown.',
  },
  backtesting: {
    title: 'Backtesting',
    section: 'Analytics',
    description: 'Validate strategies on historical data before enabling automated execution.',
  },
  strategy_builder: {
    title: 'Strategy Builder',
    section: 'Trading',
    description: 'Compose entry and exit conditions visually or draft rules with AI assistance.',
  },
  my_strategies: {
    title: 'My Strategies',
    section: 'Trading',
    description: 'Manage draft, paused, and active automated strategies across instruments.',
  },
  automated_trading: {
    title: 'Automated Trading',
    section: 'Trading',
    description: 'Control running DEMO execution loops and verify runtime readiness.',
  },
  ctrader_bot_system: {
    title: 'cTrader Bot System',
    section: 'BOT TRADING',
    description: 'Manage cTrader authorization, DEMO accounts, market connectivity, strategy bots and execution readiness.',
  },
  ai_assistant: {
    title: 'Trading Sidekick',
    section: 'Analytics',
    description: 'Ask trading questions, explore market concepts, and get conversational AI analysis with a little humour.',
  },
  broker_finder: {
    title: 'Broker Finder',
    section: 'Research',
    description: 'Compare brokers by your selected country, regulatory entity, trading costs, platforms, and support.',
  },
  broker_connections: {
    title: 'Broker Connections',
    section: 'Management',
    description: 'Connect MetaTrader 5 terminals and monitor gateway health.',
  },
  trading_accounts: {
    title: 'Trading Accounts',
    section: 'Management',
    description: 'Inspect DEMO and REAL account balances, leverage, and margin status.',
  },
  risk_management: {
    title: 'Risk Management',
    section: 'Management',
    description: 'Enforce daily loss limits, drawdown controls, and the 2.0% open-risk ceiling.',
  },
  notifications: {
    title: 'Notifications',
    section: 'Management',
    description: 'Review execution confirmations, risk alerts, and environment status updates.',
  },
  market_intelligence: {
    title: 'Market News',
    section: 'Analytics',
    description: 'Official market news, session status, and verified market analysis.',
  },
  economic_calendar: {
    title: 'Economic Calendar',
    section: 'Workspace',
    description: 'Upcoming economic releases, impact levels, and actual versus forecast results.',
  },
  settings: {
    title: 'Settings',
    section: 'Management',
    description: 'Configure theme appearance, timezone preferences, and workspace defaults.',
  },
  owner_dashboard: {
    title: 'Owner Dashboard',
    section: 'Overview',
    description: 'Platform-wide account monitoring, execution health, and audit surveillance.',
  },
  user_management: {
    title: 'User Management',
    section: 'Operations',
    description: 'Registered traders, workspace roles, and account access permissions.',
  },
  broker_management: {
    title: 'Broker Management',
    section: 'Operations',
    description: 'MetaTrader 5 gateway connectivity, latency, and adapter configuration.',
  },
  account_monitoring: {
    title: 'Account Monitoring',
    section: 'Operations',
    description: 'Cross-account DEMO and REAL status, margin usage, and exposure overview.',
  },
  strategy_monitoring: {
    title: 'Strategy Monitoring',
    section: 'Operations',
    description: 'Independent status of all active, paused, and draft trading strategies.',
  },
  system_health: {
    title: 'System Health',
    section: 'Operations',
    description: 'Service availability, market feed synchronization, and execution readiness.',
  },
  execution_logs: {
    title: 'Execution Logs',
    section: 'Governance',
    description: 'Order dispatch records, broker confirmations, and runtime events.',
  },
  security_permissions: {
    title: 'Security & Permissions',
    section: 'Governance',
    description: 'Role-based access controls and REAL environment authorization gates.',
  },
  global_risk_controls: {
    title: 'Global Risk Controls',
    section: 'Governance',
    description: 'Immutable platform safety ceilings and emergency stop overrides.',
  },
  audit_logs: {
    title: 'Audit Logs',
    section: 'Governance',
    description: 'Immutable administrative trail of configuration and environment changes.',
  },
  platform_configuration: {
    title: 'Platform Configuration',
    section: 'Governance',
    description: 'Core workspace defaults, supported instruments, and safety policies.',
  },
};
