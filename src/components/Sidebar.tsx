import React from 'react';
import { useTrading } from '../context/TradingContext';
import { ActiveTab } from '../types/trading';
import {
  LayoutDashboard,
  TrendingUp,
  LineChart,
  Cpu,
  Wallet,
  Layers,
  SlidersHorizontal,
  History,
  BarChart3,
  Bot,
  ShieldCheck,
  BellRing,
  Settings,
  Server,
  Users,
  Link2,
  FileText,
  Activity,
  Lock,
  AlertOctagon,
  ListOrdered,
  X,
} from 'lucide-react';
import { cn } from './utils/cn';

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const traderGroups: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
      { id: 'notifications', label: 'Notifications', icon: BellRing },
    ],
  },
  {
    label: 'Trading',
    items: [
      { id: 'live_trading', label: 'Live Trading', icon: TrendingUp },
      { id: 'charts', label: 'Charts', icon: LineChart },
      { id: 'open_positions', label: 'Open Positions', icon: Activity },
      { id: 'orders', label: 'Orders', icon: ListOrdered },
      { id: 'strategy_builder', label: 'Strategy Builder', icon: Cpu },
      { id: 'my_strategies', label: 'My Strategies', icon: Layers },
      { id: 'automated_trading', label: 'Automated Trading', icon: Bot },
    ],
  },
  {
    label: 'Analytics',
    items: [
      { id: 'backtesting', label: 'Backtesting', icon: SlidersHorizontal },
      { id: 'trade_history', label: 'Trade History', icon: History },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'ai_assistant', label: 'AI Assistant', icon: Bot },
    ],
  },
  {
    label: 'Management',
    items: [
      { id: 'broker_connections', label: 'Broker Connections', icon: Link2 },
      { id: 'trading_accounts', label: 'Trading Accounts', icon: Wallet },
      { id: 'risk_management', label: 'Risk Management', icon: ShieldCheck },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ownerGroups: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { id: 'owner_dashboard', label: 'Owner Dashboard', icon: LayoutDashboard },
      { id: 'system_health', label: 'System Health', icon: Activity },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'user_management', label: 'User Management', icon: Users },
      { id: 'broker_management', label: 'Broker Management', icon: Server },
      { id: 'account_monitoring', label: 'Account Monitoring', icon: Wallet },
      { id: 'strategy_monitoring', label: 'Strategy Monitoring', icon: Layers },
    ],
  },
  {
    label: 'Governance',
    items: [
      { id: 'execution_logs', label: 'Execution Logs', icon: FileText },
      { id: 'security_permissions', label: 'Security & Permissions', icon: Lock },
      { id: 'global_risk_controls', label: 'Global Risk Controls', icon: AlertOctagon },
      { id: 'audit_logs', label: 'Audit Logs', icon: History },
      { id: 'platform_configuration', label: 'Platform Configuration', icon: Settings },
    ],
  },
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const { activeTab, setActiveTab, userRole, setUserRole, brokerConnections, notifications } =
    useTrading();

  const groups = userRole === 'owner' ? ownerGroups : traderGroups;
  const connectedCount = brokerConnections.filter((b) => b.status === 'CONNECTED').length;
  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleSelect = (id: ActiveTab) => {
    setActiveTab(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#0A101C]">
      {/* Brand */}
      <div className="h-[76px] px-4 border-b border-slate-200/80 dark:border-[#1C293B] flex items-center justify-between shrink-0 bg-gradient-to-r from-white via-slate-50 to-emerald-50/50 dark:from-[#0A101C] dark:via-[#0A101C] dark:to-emerald-950/20">
        <button
          type="button"
          onClick={() => handleSelect(userRole === 'owner' ? 'owner_dashboard' : 'dashboard')}
          className="flex items-center gap-3 text-left cursor-pointer focus-visible:outline-none"
        >
          <img src="/cabnexa-mark.svg" alt="CABNEXA" className="w-10 h-10 shrink-0 drop-shadow-sm" />
          <span className="flex flex-col leading-none">
            <span className="text-[17px] font-extrabold tracking-[-0.04em] text-[#102B59] dark:text-white whitespace-nowrap">
              CABNE<span className="text-emerald-600 dark:text-emerald-400">X</span>A
            </span>
            <span className="mt-1.5 text-[9px] font-bold tracking-[0.24em] text-slate-500 dark:text-slate-400 whitespace-nowrap">
              ALGO TRADING
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1C293B] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Role Switcher */}
      <div className="px-3 pt-4 pb-2 shrink-0">
        <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B]">
          <button
            type="button"
            onClick={() => {
              setUserRole('trader');
              handleSelect('dashboard');
            }}
            className={cn(
              'py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer',
              userRole === 'trader'
                ? 'bg-white dark:bg-[#1C293B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            )}
          >
            Trader
          </button>
          <button
            type="button"
            onClick={() => {
              setUserRole('owner');
              handleSelect('owner_dashboard');
            }}
            className={cn(
              'py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer',
              userRole === 'owner'
                ? 'bg-white dark:bg-[#1C293B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            )}
          >
            Owner
          </button>
        </div>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5" aria-label="Main navigation">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 dark:text-slate-500 uppercase">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const showUnread = item.id === 'notifications' && unreadCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={cn(
                      'w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap',
                      isActive
                        ? 'bg-emerald-50 dark:bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-[#151F30] hover:text-slate-900 dark:hover:text-slate-100 font-medium'
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={cn(
                          'w-4 h-4 shrink-0',
                          isActive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {showUnread && (
                      <span className="text-[11px] font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Quiet bottom connection summary */}
      <div className="p-4 border-t border-slate-200 dark:border-[#1C293B] shrink-0">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">MT5 Gateway</span>
          <span
            className={cn(
              'font-medium tabular-nums',
              connectedCount > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            )}
          >
            {connectedCount > 0 ? `Connected (${connectedCount})` : 'Offline'}
          </span>
        </div>
        <div className="flex items-center justify-between text-xs mt-1.5">
          <span className="text-slate-500 dark:text-slate-400">Risk ceiling</span>
          <span className="font-mono font-medium text-slate-700 dark:text-slate-300 tabular-nums">
            2.0% max
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:flex w-60 flex-col shrink-0 border-r border-slate-200 dark:border-[#1C293B] bg-white dark:bg-[#0A101C]">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30 dark:bg-black/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[82vw] h-full border-r border-slate-200 dark:border-[#1C293B] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
};
