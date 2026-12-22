import React, { useState, useRef, useEffect } from 'react';
import { useTrading } from '../context/TradingContext';
import { NAV_META } from '../lib/navigation';
import {
  Sun,
  Moon,
  Bell,
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  Menu,
  ShieldAlert,
  ChevronRight,
  User,
  LogOut,
  Settings,
  Clock3,
} from 'lucide-react';
import { cn } from './utils/cn';
import { btnDanger, btnPrimary, btnSecondary, inputBase } from './ui';

interface NavbarProps {
  onOpenMobileMenu: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenMobileMenu }) => {
  const {
    theme,
    toggleTheme,
    userRole,
    setUserRole,
    loginOwner,
    activeTab,
    setActiveTab,
    environment,
    setEnvironment,
    realUnlocked,
    unlockRealEnvironment,
    brokerConnections,
    mt5FeedLive,
    riskSettings,
    toggleEmergencyStop,
    notifications,
    markNotificationRead,
  } = useTrading();

  const [showRealModal, setShowRealModal] = useState(false);
  const [showOwnerLogin, setShowOwnerLogin] = useState(false);
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerLoginError, setOwnerLoginError] = useState<string | null>(null);
  const [ownerLoginBusy, setOwnerLoginBusy] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [realError, setRealError] = useState<string | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [clockNow, setClockNow] = useState(() => new Date());
  const [clockRegion, setClockRegion] = useState(() => window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai');

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const meta = NAV_META[activeTab];
  const connected = brokerConnections.some((b) => b.status === 'CONNECTED');

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(new Date()), 1000);
    const syncRegion = (event?: Event) => {
      const selected = (event as CustomEvent<string> | undefined)?.detail || window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai';
      setClockRegion(selected);
    };
    window.addEventListener('algonex-region-change', syncRegion);
    window.addEventListener('storage', syncRegion);
    return () => { window.clearInterval(timer); window.removeEventListener('algonex-region-change', syncRegion); window.removeEventListener('storage', syncRegion); };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOwnerLogin = async (e: React.FormEvent) => {
    e.preventDefault(); setOwnerLoginError(null); setOwnerLoginBusy(true);
    try { await loginOwner(ownerPassword); setOwnerPassword(''); setShowOwnerLogin(false); setProfileOpen(false); }
    catch (err) { setOwnerLoginError(err instanceof Error ? err.message : 'Owner login failed.'); }
    finally { setOwnerLoginBusy(false); }
  };

  const handleUnlockReal = async (e: React.FormEvent) => {
    e.preventDefault();
    setRealError(null);
    if (confirmText === 'ENABLE REAL TRADING') {
      const res = await unlockRealEnvironment(true);
      if (res.ok) {
        setShowRealModal(false);
        setConfirmText('');
      } else {
        setRealError(res.error || 'Unable to unlock REAL trading server-side.');
      }
    }
  };

  return (
    <header className="h-16 bg-[#071a33] border-b border-[#193657] px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30 shrink-0 shadow-sm">
      {/* Left: Mobile menu + Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C293B] transition-colors cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="hidden sm:inline text-slate-300 whitespace-nowrap">
            {meta.section}
          </span>
          <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span className="font-semibold text-white truncate">
            {meta.title}
          </span>
        </div>
      </div>

      {/* Right: Connection · Environment · Emergency Stop · Notifications · Theme · Profile */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Regional timezone selector and synchronized live clock */}
        <div className="hidden sm:flex items-center gap-2 pr-2 border-r border-[#294767] text-slate-100 whitespace-nowrap">
          <select aria-label="Select regional timezone" value={clockRegion}
            onChange={(event) => {
              const zone = event.target.value;
              setClockRegion(zone);
              window.localStorage.setItem('algonex-session-region', zone);
              window.dispatchEvent(new CustomEvent('algonex-region-change', { detail: zone }));
            }}
            className="max-w-[132px] bg-[#0d2747] border border-[#315477] rounded-md px-1.5 py-1 text-[10px] text-slate-200 outline-none focus:border-sky-400">
            <option value="Asia/Dubai">Dubai · GST</option>
            <option value="Europe/London">London · UK</option>
            <option value="America/New_York">New York · ET</option>
            <option value="America/Los_Angeles">Los Angeles · PT</option>
            <option value="Asia/Tokyo">Tokyo · JST</option>
            <option value="Asia/Singapore">Singapore · SGT</option>
            <option value="Asia/Hong_Kong">Hong Kong · HKT</option>
            <option value="Australia/Sydney">Sydney · AEDT</option>
            <option value="Asia/Karachi">Karachi · PKT</option>
            <option value="Asia/Kolkata">Mumbai · IST</option>
            <option value="Europe/Berlin">Frankfurt · CET</option>
            <option value="America/Toronto">Toronto · ET</option>
            <option value="UTC">UTC</option>
          </select>
          <div className="flex items-center gap-1.5 text-slate-100" title={clockRegion}>
          <Clock3 className="w-3.5 h-3.5 text-sky-300" />
          <span className="font-mono text-xs font-semibold tabular-nums">{new Intl.DateTimeFormat('en-GB', { timeZone: clockRegion, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(clockNow)}</span>
          <span className="text-[10px] text-slate-400">{clockRegion === 'Asia/Dubai' ? 'GST' : (new Intl.DateTimeFormat('en', { timeZone: clockRegion, timeZoneName: 'short' }).formatToParts(clockNow).find((part) => part.type === 'timeZoneName')?.value || clockRegion)}</span>
          </div>
        </div>
        {/* Subtle unboxed connection state */}
        <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pr-2 border-r border-slate-200 dark:border-[#1C293B] whitespace-nowrap">
          <span>{mt5FeedLive ? 'Market Feed: Live (MT5)' : 'Market Feed: Offline'}</span>
          <span aria-hidden="true">·</span>
          <span className={connected ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-500 dark:text-slate-400 font-medium'}>
            {connected ? 'MT5 Connected' : 'No Terminal'}
          </span>
        </div>

        {/* Environment Switcher */}
        <div className="hidden sm:flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B]">
          <button
            type="button"
            onClick={() => setEnvironment('DEMO')}
            className={cn(
              'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
              environment === 'DEMO'
                ? 'bg-white dark:bg-[#1C293B] text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            )}
          >
            DEMO
          </button>
          <button
            type="button"
            onClick={() => {
              if (!realUnlocked) {
                setShowRealModal(true);
              } else {
                setEnvironment('REAL');
              }
            }}
            className={cn(
              'px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer',
              environment === 'REAL'
                ? 'bg-white dark:bg-[#1C293B] text-amber-700 dark:text-amber-400 shadow-xs'
                : realUnlocked
                ? 'text-amber-700 dark:text-amber-400 hover:text-amber-800'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            )}
          >
            {realUnlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            <span>REAL</span>
          </button>
        </div>

        {/* Emergency Stop */}
        <button
          type="button"
          onClick={toggleEmergencyStop}
          className={cn(
            'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer',
            riskSettings.emergencyStop
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
              : 'bg-white dark:bg-red-950/30 hover:bg-red-50 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/60'
          )}
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden md:inline">
            {riskSettings.emergencyStop ? 'Resume Trading' : 'Emergency Stop'}
          </span>
        </button>

        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((o) => !o)}
            aria-label="Notifications"
            className="relative w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C293B] border border-transparent hover:border-slate-200 dark:hover:border-[#2A3B52] transition-colors cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#151F30] border border-slate-200 dark:border-[#1C293B] rounded-xl shadow-lg p-2 z-50">
              <div className="flex items-center justify-between px-2.5 py-2 border-b border-slate-100 dark:border-[#1C293B]">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Notifications
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    setActiveTab('notifications');
                  }}
                  className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                >
                  View all
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto py-1 space-y-1">
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">No notifications</p>
                ) : (
                  notifications.slice(0, 6).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => markNotificationRead(n.id)}
                      className={cn(
                        'w-full text-left p-2.5 rounded-lg text-xs transition-colors cursor-pointer',
                        n.read
                          ? 'hover:bg-slate-50 dark:hover:bg-[#1C293B]/60 text-slate-500 dark:text-slate-400'
                          : 'bg-emerald-50/70 dark:bg-emerald-500/10 text-slate-800 dark:text-slate-100'
                      )}
                    >
                      <div className="font-semibold text-slate-900 dark:text-white">{n.title}</div>
                      <div className="mt-0.5 leading-relaxed">{n.message}</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 tabular-nums">
                        {new Date(n.timestamp).toLocaleTimeString()}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Theme Toggle — Moon in Light Mode, Sun in Dark Mode */}
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C293B] border border-transparent hover:border-slate-200 dark:hover:border-[#2A3B52] transition-colors cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-600" />
          )}
        </button>

        {/* User Profile Menu */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => setProfileOpen((o) => !o)}
            aria-label="User profile menu"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#1C293B] border border-slate-200 dark:border-[#2A3B52] text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center hover:border-slate-300 dark:hover:border-slate-600 transition-colors cursor-pointer"
          >
            WT
          </button>

          {profileOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#151F30] border border-slate-200 dark:border-[#1C293B] rounded-xl shadow-lg p-1.5 z-50">
              <div className="px-2.5 py-2 border-b border-slate-100 dark:border-[#1C293B] mb-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {userRole === 'owner' ? 'Platform Owner' : 'Trader Account'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {environment} environment
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (userRole === 'owner') { setUserRole('trader'); setActiveTab('dashboard'); }
                  else { setShowOwnerLogin(true); setOwnerLoginError(null); }
                  setProfileOpen(false);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C293B] transition-colors cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-slate-400" />
                <span>Switch to {userRole === 'owner' ? 'Trader View' : 'Owner Console'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('settings');
                  setProfileOpen(false);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C293B] transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-slate-400" />
                <span>Workspace Settings</span>
              </button>
              {realUnlocked && (
                <button
                  type="button"
                  onClick={() => {
                    unlockRealEnvironment(false);
                    setProfileOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Lock REAL Environment</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {showOwnerLogin && (
        <div className="fixed inset-0 bg-slate-900/40 dark:bg-black/65 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-[#151F30] border border-slate-200 dark:border-[#2A3B52] rounded-2xl max-w-sm w-full p-6 shadow-xl">
            <h3 className="font-semibold text-base text-slate-900 dark:text-white mb-1">Owner Authentication</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Enter your owner password to access the Owner Console.</p>
            {ownerLoginError && <div className="mb-3 text-xs text-red-600 bg-red-50 dark:bg-red-950/30 rounded-lg px-3 py-2">{ownerLoginError}</div>}
            <form onSubmit={handleOwnerLogin} className="space-y-4">
              <input type="password" autoComplete="current-password" value={ownerPassword} onChange={(e) => setOwnerPassword(e.target.value)} placeholder="Owner password" className={inputBase} required maxLength={256} />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => { setShowOwnerLogin(false); setOwnerPassword(''); setOwnerLoginError(null); }} className={btnSecondary}>Cancel</button>
                <button type="submit" disabled={!ownerPassword || ownerLoginBusy} className={btnPrimary}>{ownerLoginBusy ? 'Signing in…' : 'Sign in'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REAL Environment Authorization Modal */}
      {showRealModal && (
        <div className="fixed inset-0 bg-slate-900/40 dark:bg-black/65 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-[#151F30] border border-slate-200 dark:border-[#2A3B52] rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-base text-slate-900 dark:text-white">
                  Unlock REAL Trading Environment
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Real capital execution requires explicit authorization and passing readiness checks.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B] p-3.5 rounded-xl mb-4 space-y-2 text-xs text-slate-700 dark:text-slate-300">
              <div className="flex items-center gap-2">
                {connected ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                )}
                <span>
                  {connected
                    ? 'Authenticated MT5 terminal connected'
                    : 'No authenticated MT5 terminal connected (REAL orders will be blocked)'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Immutable 2.0% combined open-risk ceiling enforced server-side</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Emergency stop override active and prioritized</span>
              </div>
            </div>

            {realError && (
              <div className="mb-3 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
                {realError}
              </div>
            )}

            <form onSubmit={handleUnlockReal} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Type <span className="font-mono font-semibold">ENABLE REAL TRADING</span> to confirm
                </label>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="ENABLE REAL TRADING"
                  className={inputBase}
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowRealModal(false);
                    setConfirmText('');
                    setRealError(null);
                  }}
                  className={btnSecondary}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={confirmText !== 'ENABLE REAL TRADING'}
                  className={confirmText === 'ENABLE REAL TRADING' ? btnPrimary : btnDanger}
                >
                  Authorize REAL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
};
