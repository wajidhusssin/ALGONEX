import React, { useState } from 'react';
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
  Newspaper,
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
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
  { label: 'Workspace', items: [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'notifications', label: 'Notifications', icon: BellRing },
    { id: 'market_intelligence', label: 'Market Intelligence', icon: Newspaper },
  ]},
  { label: 'Trading', items: [
    { id: 'live_trading', label: 'Live Trading', icon: TrendingUp },
    { id: 'charts', label: 'Charts', icon: LineChart },
    { id: 'open_positions', label: 'Open Positions', icon: Activity },
    { id: 'orders', label: 'Orders', icon: ListOrdered },
    { id: 'strategy_builder', label: 'Strategy Builder', icon: Cpu },
    { id: 'my_strategies', label: 'My Strategies', icon: Layers },
    { id: 'automated_trading', label: 'Automated Trading', icon: Bot },
  ]},
  { label: 'Analytics', items: [
    { id: 'backtesting', label: 'Backtesting', icon: SlidersHorizontal },
    { id: 'trade_history', label: 'Trade History', icon: History },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'ai_assistant', label: 'AI Assistant', icon: Bot },
  ]},
  { label: 'Management', items: [
    { id: 'broker_connections', label: 'Broker Connections', icon: Link2 },
    { id: 'trading_accounts', label: 'Trading Accounts', icon: Wallet },
    { id: 'risk_management', label: 'Risk Management', icon: ShieldCheck },
    { id: 'settings', label: 'Settings', icon: Settings },
  ]},
];

const ownerGroups: NavGroup[] = [
  { label: 'Overview', items: [
    { id: 'owner_dashboard', label: 'Owner Dashboard', icon: LayoutDashboard },
    { id: 'system_health', label: 'System Health', icon: Activity },
  ]},
  { label: 'Operations', items: [
    { id: 'user_management', label: 'User Management', icon: Users },
    { id: 'broker_management', label: 'Broker Management', icon: Server },
    { id: 'account_monitoring', label: 'Account Monitoring', icon: Wallet },
    { id: 'strategy_monitoring', label: 'Strategy Monitoring', icon: Layers },
  ]},
  { label: 'Governance', items: [
    { id: 'execution_logs', label: 'Execution Logs', icon: FileText },
    { id: 'security_permissions', label: 'Security & Permissions', icon: Lock },
    { id: 'global_risk_controls', label: 'Global Risk Controls', icon: AlertOctagon },
    { id: 'audit_logs', label: 'Audit Logs', icon: History },
    { id: 'platform_configuration', label: 'Platform Configuration', icon: Settings },
  ]},
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const { activeTab, setActiveTab, userRole, setUserRole, brokerConnections, notifications } = useTrading();
  const groups = userRole === 'owner' ? ownerGroups : traderGroups;
  const connectedCount = brokerConnections.filter((b) => b.status === 'CONNECTED').length;
  const unreadCount = notifications.filter((n) => !n.read).length;
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const toggleGroup = (label: string) => setCollapsedGroups((current) => ({ ...current, [label]: !current[label] }));
  const handleSelect = (id: ActiveTab) => { setActiveTab(id); onCloseMobile(); };

  const sidebarContent = (
    <div className={cn("flex flex-col h-full bg-white dark:bg-[#0A101C] transition-all duration-200", sidebarCollapsed && "sidebar-compact")}>
      <div className={cn("h-[76px] px-3 border-b border-slate-200/80 dark:border-[#1C293B] flex items-center justify-between shrink-0 bg-gradient-to-r from-white via-slate-50 to-emerald-50/50 dark:from-[#0A101C] dark:via-[#0A101C] dark:to-emerald-950/20", sidebarCollapsed && "justify-center px-2")}>
        <button type="button" onClick={() => handleSelect(userRole === 'owner' ? 'owner_dashboard' : 'dashboard')} className={cn("flex items-center gap-3 text-left cursor-pointer focus-visible:outline-none min-w-0", sidebarCollapsed && "hidden")}>
          <span className="rounded-lg bg-white px-1.5 py-1 shadow-sm ring-1 ring-slate-200/70 dark:ring-slate-700/50">
            <img src="/algonex-logo.svg" alt="ALGONEX Algorithmic Trading" className="w-[190px] max-w-full h-auto shrink-0 dark:hidden" />
            <img src="/algonex-logo-dark.svg" alt="ALGONEX Algorithmic Trading" className="hidden dark:block w-[190px] max-w-full h-auto shrink-0" />
          </span>
        </button>
        <button type="button" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? "Expand navigation menu" : "Collapse navigation menu"} title={sidebarCollapsed ? "Expand menu" : "Collapse menu"} className="hidden lg:flex p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1C293B] transition-colors cursor-pointer">
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button type="button" onClick={onCloseMobile} aria-label="Close navigation menu" className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1C293B] transition-colors cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className={cn("px-3 pt-4 pb-2 shrink-0", sidebarCollapsed && "hidden")}>
        <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B]">
          <button type="button" onClick={() => { setUserRole('trader'); handleSelect('dashboard'); }} className={cn('py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer', userRole === 'trader' ? 'bg-white dark:bg-[#1C293B] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white')}>Trader</button>
          <button type="button" onClick={() => { setUserRole('owner'); handleSelect('owner_dashboard'); }} className={cn('py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer', userRole === 'owner' ? 'bg-white dark:bg-[#1C293B] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white')}>Owner</button>
        </div>
      </div>
      <nav className={cn("flex-1 overflow-y-auto px-3 py-3 space-y-5", sidebarCollapsed && "px-2 space-y-3")} aria-label="Main navigation">
        {groups.map((group) => {
          const isCollapsible = ['Trading', 'Analytics', 'Management'].includes(group.label);
          const isCollapsed = isCollapsible && !!collapsedGroups[group.label];
          return <div key={group.label}>
          {sidebarCollapsed ? <div className="h-px bg-slate-200 dark:bg-[#1C293B] mx-2 my-2" /> : isCollapsible ? (
            <button type="button" onClick={() => toggleGroup(group.label)} aria-expanded={!isCollapsed} className="w-full flex items-center justify-between px-2.5 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 dark:text-slate-500 uppercase hover:text-slate-700 dark:hover:text-slate-300 transition-colors cursor-pointer">
              <span>{group.label}</span>
              <ChevronDown className={cn('w-3.5 h-3.5 transition-transform duration-200', isCollapsed && '-rotate-90')} />
            </button>
          ) : (
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 dark:text-slate-500 uppercase">{group.label}</div>
          )}
          {!isCollapsed && <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const showUnread = item.id === 'notifications' && unreadCount > 0;
              return <div key={item.id} className="relative group/nav">
                <button type="button" onClick={() => handleSelect(item.id)} aria-label={item.label} className={cn('w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap', sidebarCollapsed && 'justify-center px-2', isActive ? 'bg-emerald-50 dark:bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-[#151F30] hover:text-slate-900 dark:hover:text-white hover:font-bold')}>
                  <span className={cn("flex items-center gap-2.5 min-w-0", sidebarCollapsed && "justify-center")}><Icon className={cn('w-4 h-4 shrink-0', isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500')} />{!sidebarCollapsed && <span className="truncate">{item.label}</span>}</span>
                  {showUnread && !sidebarCollapsed && <span className="text-[11px] font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">{unreadCount}</span>}
                </button>
                {sidebarCollapsed && <span role="tooltip" className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-[80] -translate-y-1/2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 opacity-0 shadow-xl shadow-slate-900/10 transition-all duration-150 group-hover/nav:translate-x-0 group-hover/nav:opacity-100 group-focus-within/nav:translate-x-0 group-focus-within/nav:opacity-100 dark:border-[#30445f] dark:bg-[#142238] dark:text-white">{item.label}</span>}
              </div>;
            })}
          </div>}
        </div>})}
      </nav>
      <div className={cn("p-4 border-t border-slate-200 dark:border-[#1C293B] shrink-0", sidebarCollapsed && "hidden")}>
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">MT5 Gateway</span>
          <span className={cn('font-medium tabular-nums', connectedCount > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400')}>{connectedCount > 0 ? `Connected (${connectedCount})` : 'Offline'}</span>
        </div>
        <div className="flex items-center justify-between text-xs mt-1.5">
          <span className="text-slate-500 dark:text-slate-400">Risk ceiling</span>
          <span className="font-mono font-medium text-slate-700 dark:text-slate-300 tabular-nums">2.0% max</span>
        </div>
      </div>
    </div>
  );

  return <>
    <aside className={cn("hidden lg:flex flex-col shrink-0 border-r border-slate-200 dark:border-[#1C293B] bg-white dark:bg-[#0A101C] transition-[width] duration-200 ease-in-out", sidebarCollapsed ? "w-[68px]" : "w-60")}>{sidebarContent}</aside>
    {mobileOpen && <div className="fixed inset-0 z-50 lg:hidden flex">
      <div className="fixed inset-0 bg-slate-900/30 dark:bg-black/60 backdrop-blur-[1px]" onClick={onCloseMobile} aria-hidden="true" />
      <aside className="relative w-64 max-w-[82vw] h-full border-r border-slate-200 dark:border-[#1C293B] shadow-xl">{sidebarContent}</aside>
    </div>}
  </>;
};
