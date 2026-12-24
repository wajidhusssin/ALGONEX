import React, { useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { ActiveTab } from '../types/trading';
import { ProfileAvatar } from './ProfileAvatar';
import {
  LayoutDashboard,
  TrendingUp,
  MonitorPlay,
  SearchCheck,
  LineChart,
  Cpu,
  Wallet,
  Layers,
  SlidersHorizontal,
  History,
  BarChart3,
  Bot,
  ShieldCheck,
  Newspaper,
  CalendarDays,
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
import { useLanguage } from '../context/LanguageContext';
import { mt5Client } from '../lib/mt5Client';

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
    { id: 'market_intelligence', label: 'Market News', icon: Newspaper },
    { id: 'economic_calendar', label: 'Economic Calendar', icon: CalendarDays },
  ]},
  { label: 'Research', items: [
    { id: 'broker_finder', label: 'Broker Finder', icon: SearchCheck },
  ]},
  { label: 'Trading', items: [
    { id: 'live_trading', label: 'Live Chart', icon: TrendingUp },
    { id: 'mt5_web_terminal', label: 'TradingView + Broker Web Terminal MT5 & MT4', icon: MonitorPlay },
    { id: 'charts', label: 'ALGONEX Professional Chart', icon: LineChart },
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
    { id: 'ai_assistant', label: 'Trading Sidekick', icon: Bot },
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
  const { activeTab, setActiveTab, userRole, setUserRole, brokerConnections } = useTrading();
  const { t } = useLanguage();
  const groups = userRole === 'owner' ? ownerGroups : traderGroups;
  const connectedCount = brokerConnections.filter((b) => b.status === 'CONNECTED').length;
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [terminalPasswordOpen, setTerminalPasswordOpen] = useState(false);
  const [terminalPassword, setTerminalPassword] = useState('');
  const [terminalPasswordError, setTerminalPasswordError] = useState('');
  const [terminalPasswordBusy, setTerminalPasswordBusy] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const toggleGroup = (label: string) => setCollapsedGroups((current) => ({ ...current, [label]: !current[label] }));
  const handleSelect = (id: ActiveTab) => {
    if (id === 'mt5_web_terminal') {
      try {
        if (window.sessionStorage.getItem('algonex-broker-lock-unlocked') !== '1') {
          setTerminalPassword('');
          setTerminalPasswordError('');
          setTerminalPasswordOpen(true);
          onCloseMobile();
          return;
        }
      } catch { /* Fall through to the password gate if session storage is unavailable. */ }
    }
    setActiveTab(id);
    onCloseMobile();
  };
  const submitTerminalPassword = async () => {
    if (terminalPassword.length < 1) { setTerminalPasswordError('Enter your Web Terminal password.'); return; }
    setTerminalPasswordBusy(true);
    setTerminalPasswordError('');
    try {
      const response = await fetch('/api/web-terminal/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: terminalPassword }),
        cache: 'no-store'
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setTerminalPasswordError(result.error || 'Unable to unlock Web Terminal.');
        return;
      }
      window.sessionStorage.setItem('algonex-broker-lock-unlocked', '1');
      setTerminalPasswordOpen(false);
      setTerminalPassword('');
      setActiveTab('mt5_web_terminal');
      onCloseMobile();
    } catch {
      setTerminalPasswordError('Unable to contact ALGONEX. Please try again.');
    } finally { setTerminalPasswordBusy(false); }
  };;

  const submitOwnerRecovery = async () => {
    if (!mt5Client.hasOwnerSession() || !mt5Client.getToken()) {
      setRecoveryError('Please sign in through the Owner menu first, then return here to reset the password.');
      return;
    }
    if (recoveryNewPassword.length < 8) {
      setRecoveryError('New password must contain at least 8 characters.');
      return;
    }
    setTerminalPasswordBusy(true);
    setRecoveryError('');
    try {
      const response = await fetch('/api/web-terminal/admin-reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + mt5Client.getToken() },
        body: JSON.stringify({ newPassword: recoveryNewPassword }),
        cache: 'no-store'
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setRecoveryError(result.error || 'Owner-authorized reset failed.');
        return;
      }
      window.sessionStorage.setItem('algonex-broker-lock-unlocked', '1');
      setRecoveryOpen(false);
      setTerminalPasswordOpen(false);
      setRecoveryNewPassword('');
      setTerminalPassword('');
      setActiveTab('mt5_web_terminal');
      onCloseMobile();
    } catch {
      setRecoveryError('Unable to contact ALGONEX. Please try again.');
    } finally { setTerminalPasswordBusy(false); }
  };

  const sidebarContent = (
    <div className={cn("flex flex-col h-full bg-[#0B2F55] transition-all duration-200", sidebarCollapsed && "sidebar-compact")}>
      <div className={cn("h-[76px] px-3 border-b border-white/15 flex items-center justify-between shrink-0 bg-[#0B2F55]", sidebarCollapsed && "justify-center px-2")}>
        <button type="button" onClick={() => handleSelect(userRole === 'owner' ? 'owner_dashboard' : 'dashboard')} className={cn("flex items-center gap-3 text-left cursor-pointer focus-visible:outline-none min-w-0", sidebarCollapsed && "hidden")}>
          <span className="rounded-lg bg-transparent px-1.5 py-1">
            <img src="/algonex-logo-dark.svg" alt="ALGONEX X Algorithmic Trading" className="w-[190px] max-w-full h-auto shrink-0" />
          </span>
        </button>
        <button type="button" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? "Expand navigation menu" : "Collapse navigation menu"} title={sidebarCollapsed ? "Expand menu" : "Collapse menu"} className="hidden lg:flex p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer">
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button type="button" onClick={onCloseMobile} aria-label="Close navigation menu" className="lg:hidden p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className={cn("px-3 pt-4 pb-2 shrink-0", sidebarCollapsed && "hidden")}>
        <div className="grid grid-cols-2 p-1 rounded-lg bg-[#0B2342] border border-white/15">
          <button type="button" onClick={() => { setUserRole('trader'); handleSelect('dashboard'); }} className={cn('py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap cursor-pointer', userRole === 'trader' ? 'bg-white/15 text-white shadow-xs' : 'text-white/70 hover:text-white')}>{t('Trader')}</button>
          <button type="button" onClick={() => { setUserRole('owner'); handleSelect('owner_dashboard'); }} className={cn('py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap cursor-pointer', userRole === 'owner' ? 'bg-white/15 text-white shadow-xs' : 'text-white/70 hover:text-white')}>{t('Owner')}</button>
        </div>
      </div>
      <nav className={cn("flex-1 overflow-y-auto px-3 py-3 space-y-5", sidebarCollapsed && "px-2 space-y-3")} aria-label="Main navigation">
        {groups.map((group) => {
          const isCollapsible = ['Trading', 'Analytics', 'Management'].includes(group.label);
          const isCollapsed = isCollapsible && !!collapsedGroups[group.label];
          return <div key={t(group.label)}>
          {sidebarCollapsed ? <div className="h-px bg-white/15 mx-2 my-2" /> : isCollapsible ? (
            <button type="button" onClick={() => toggleGroup(group.label)} aria-expanded={!isCollapsed} className="w-full flex items-center justify-between px-2.5 mb-1.5 text-[11px] font-bold tracking-wider text-white/65 uppercase hover:text-white transition-colors cursor-pointer">
              <span>{t(group.label)}</span>
              <ChevronDown className={cn('w-3.5 h-3.5 text-white/75 transition-transform duration-200', isCollapsed && '-rotate-90')} />
            </button>
          ) : (
            <div className="px-2.5 mb-1.5 text-[11px] font-bold tracking-wider text-white/65 uppercase">{t(group.label)}</div>
          )}
          {!isCollapsed && <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return <div key={item.id} className="relative group/nav">
                <button type="button" onClick={() => handleSelect(item.id)} aria-label={t(item.label)} className={cn('w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-bold transition-colors cursor-pointer whitespace-nowrap', sidebarCollapsed && 'justify-center px-2', isActive ? 'bg-[#24558A] text-white shadow-sm ring-1 ring-white/15' : 'text-white hover:bg-white/10 hover:text-white')}>
                  <span className={cn("flex items-center gap-2.5 min-w-0", sidebarCollapsed && "justify-center")}><Icon className={cn('w-4 h-4 shrink-0', 'text-red-400')} />{!sidebarCollapsed && <span className="truncate">{t(item.label)}</span>}</span>
                </button>
                {sidebarCollapsed && <span role="tooltip" className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-[80] -translate-y-1/2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 opacity-0 shadow-xl shadow-slate-900/10 transition-all duration-150 group-hover/nav:translate-x-0 group-hover/nav:opacity-100 group-focus-within/nav:translate-x-0 group-focus-within/nav:opacity-100 dark:border-[#30445f] dark:bg-[#142238] dark:text-white">{t(item.label)}</span>}
              </div>;
            })}
          </div>}
        </div>})}
      </nav>
      <div className={cn("p-4 border-t border-white/15 shrink-0", sidebarCollapsed && "hidden")}>
        <div className="mb-3 flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2">
          <ProfileAvatar className="h-8 w-8" />
          <span className="min-w-0 text-xs font-semibold text-white">{t('Account profile')}</span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">MT5 Gateway</span>
          <span className={cn('font-bold tabular-nums', connectedCount > 0 ? 'text-emerald-300' : 'text-white/70')}>{connectedCount > 0 ? `Connected (${connectedCount})` : t('Offline')}</span>
        </div>
        <div className="flex items-center justify-between text-xs mt-1.5">
          <span className="text-white/70 font-semibold">{t('Risk ceiling')}</span>
          <span className="font-mono font-bold text-white tabular-nums">2.0% max</span>
        </div>
        <div className="mt-3 pt-3 border-t border-white/10 text-[10px] font-extrabold tracking-wide text-white text-center">
          Developed by Wajid Hussain
        </div>
      </div>
    </div>
  );

  return <>
    <aside className={cn("hidden lg:flex flex-col shrink-0 border-r border-[#17436B] bg-[#0B2F55] transition-[width] duration-200 ease-in-out", sidebarCollapsed ? "w-[68px]" : "w-60")}>{sidebarContent}</aside>
    {mobileOpen && <div className="fixed inset-0 z-50 lg:hidden flex">
      <div className="fixed inset-0 bg-slate-900/30 dark:bg-black/60 backdrop-blur-[1px]" onClick={onCloseMobile} aria-hidden="true" />
      <aside className="relative w-64 max-w-[82vw] h-full border-r border-white/15 shadow-xl">{sidebarContent}</aside>
    </div>}
    {terminalPasswordOpen && <div className="fixed inset-0 z-[180] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="web-terminal-password-title">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"><Lock className="h-5 w-5" /></div>
        <h2 id="web-terminal-password-title" className="text-lg font-bold text-slate-900 dark:text-white">Web Terminal Password</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Enter the password configured in ALGONEX Render settings.</p>
        <form onSubmit={(event) => { event.preventDefault(); if (!terminalPasswordBusy) void submitTerminalPassword(); }}>
          <input autoFocus type="password" autoComplete="current-password" value={terminalPassword} onChange={(event) => setTerminalPassword(event.target.value)} placeholder="Web Terminal password" className="mt-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
          {terminalPasswordError && <p className="mt-2 text-xs font-medium text-red-600">{terminalPasswordError}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => { setTerminalPasswordOpen(false); setTerminalPassword(''); setTerminalPasswordError(''); }} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
            <button type="submit" disabled={terminalPasswordBusy || terminalPassword.length < 1} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">{terminalPasswordBusy ? 'Please wait…' : 'Unlock Web Terminal'}</button>
          </div>
        </form>
        <div className="mt-3 flex justify-start">
          <button type="button" onClick={() => { setRecoveryNewPassword(''); setRecoveryError(''); setRecoveryOpen(true); }} className="rounded-md px-2 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/30">Forgot password? Owner recovery</button>
        </div>
        <p className="mt-3 text-[11px] leading-4 text-slate-500 dark:text-slate-400">Password is checked securely by the ALGONEX server. Your broker login password is not used here.</p>
      </div>
    </div>}
    {recoveryOpen && <div className="fixed inset-0 z-[190] flex items-center justify-center bg-slate-950/75 p-4" role="dialog" aria-modal="true" aria-labelledby="web-terminal-owner-recovery-title">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <h2 id="web-terminal-owner-recovery-title" className="text-lg font-bold text-slate-900 dark:text-white">Owner Password Recovery</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">An authenticated ALGONEX Owner session is required. No admin password is stored or requested here.</p>
        <label className="mt-4 block text-xs font-semibold text-slate-700 dark:text-slate-300">New Web Terminal password
          <input autoFocus type="password" autoComplete="new-password" value={recoveryNewPassword} onChange={(event) => setRecoveryNewPassword(event.target.value)} placeholder="At least 8 characters" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
        </label>
        {recoveryError && <p className="mt-2 text-xs font-medium text-red-600">{recoveryError}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => { setRecoveryOpen(false); setRecoveryNewPassword(''); setRecoveryError(''); }} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-600 dark:text-slate-200">Cancel</button>
          <button type="button" disabled={terminalPasswordBusy || recoveryNewPassword.length < 8} onClick={() => void submitOwnerRecovery()} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{terminalPasswordBusy ? 'Please wait…' : 'Owner Reset Password'}</button>
        </div>
      </div>
    </div>}

  </>;
};
