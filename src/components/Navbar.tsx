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
  DoorOpen,
  User,
  LogOut,
  Settings,
  Clock3,
  Camera,
  X,
  Play,
} from 'lucide-react';
import { cn } from './utils/cn';
import { ProfileAvatar } from './ProfileAvatar';
import { PwaInstallButton } from './PwaInstallButton';
import { useLanguage } from '../context/LanguageContext';
import { btnDanger, btnPrimary, btnSecondary, inputBase } from './ui';

interface NavbarProps {
  onOpenMobileMenu: () => void;
  onBackToLanding: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenMobileMenu, onBackToLanding }) => {
  const { t } = useLanguage();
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
    riskSettings,
    toggleEmergencyStop,
    notifications,
    } = useTrading();

  const [showRealModal, setShowRealModal] = useState(false);
  const [showAddBrokerPrompt, setShowAddBrokerPrompt] = useState(false);
  const [showOwnerLogin, setShowOwnerLogin] = useState(false);
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerLoginError, setOwnerLoginError] = useState<string | null>(null);
  const [ownerLoginBusy, setOwnerLoginBusy] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [realError, setRealError] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [traderAvatar, setTraderAvatar] = useState(() => window.localStorage.getItem('algonex-trader-avatar') || '');
  const [avatarError, setAvatarError] = useState('');
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [clockNow, setClockNow] = useState(() => new Date());
  const [clockRegion, setClockRegion] = useState(() => window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai');

  const profileRef = useRef<HTMLDivElement>(null);

  const meta = NAV_META[activeTab] ?? NAV_META.dashboard;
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
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleAvatarUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setAvatarError('Choose a JPG, PNG or WEBP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarError('Image must be 5 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setAvatarError('Could not read this image. Please try another file.');
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => setAvatarError('This image could not be opened.');
      image.onload = () => {
        const canvas = document.createElement('canvas');
        const side = 256;
        canvas.width = side;
        canvas.height = side;
        const ctx = canvas.getContext('2d');
        if (!ctx) { setAvatarError('Image processing is unavailable in this browser.'); return; }
        const scale = Math.max(side / image.width, side / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        ctx.drawImage(image, (side - width) / 2, (side - height) / 2, width, height);
        try {
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          window.localStorage.setItem('algonex-trader-avatar', dataUrl);
          setTraderAvatar(dataUrl);
          window.dispatchEvent(new Event('algonex-avatar-change'));
        } catch {
          setAvatarError('Could not save the photo in this browser. Try a smaller image.');
        }
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const removeTraderAvatar = () => {
    window.localStorage.removeItem('algonex-trader-avatar');
    setTraderAvatar('');
    window.dispatchEvent(new Event('algonex-avatar-change'));
    setAvatarError('');
  };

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
    <header className="algonex-navbar min-h-14 sm:min-h-16 bg-[#0B2F55] border-b border-[#17436B] px-2 sm:px-4 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 shrink-0 shadow-sm min-w-0">
      {/* Left: Mobile menu + Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C293B] transition-colors cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5 text-green-600 dark:text-green-500" />
        </button>

        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="hidden sm:inline text-slate-300 whitespace-nowrap">
            {t(meta.section)}
          </span>
          <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span className="font-semibold text-white truncate">
            {t(meta.title)}
          </span>
        </div>
      </div>

      {/* Right: Connection · Environment · Emergency Stop · Notifications · Theme · Profile */}
      <div className="algonex-navbar-actions flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Regional timezone selector and synchronized live clock */}
        <div className="hidden sm:flex items-center gap-2 pr-2 border-r border-[#294767] text-slate-100 whitespace-nowrap">
          <select aria-label="Select regional timezone" value={clockRegion}
            onChange={(event) => {
              const zone = event.target.value;
              setClockRegion(zone);
              window.localStorage.setItem('algonex-session-region', zone);
              window.dispatchEvent(new CustomEvent('algonex-region-change', { detail: zone }));
            }}
            className="max-w-[150px] bg-[#0d2747] border border-white/35 rounded-md px-2 py-1.5 text-xs font-extrabold text-white outline-none focus:border-sky-400">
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
          <div className="flex items-center gap-2 text-white" title={clockRegion}>
          <Clock3 className="w-4 h-4 text-white" />
          <span className="font-mono text-sm font-extrabold tabular-nums text-white">{new Intl.DateTimeFormat('en-GB', { timeZone: clockRegion, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(clockNow)}</span>
          <span className="text-xs font-bold text-white">{new Intl.DateTimeFormat('en-GB', { timeZone: clockRegion, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(clockNow)}</span>
          <span className="text-xs font-extrabold text-white">{clockRegion === 'Asia/Dubai' ? 'GST' : (new Intl.DateTimeFormat('en', { timeZone: clockRegion, timeZoneName: 'short' }).formatToParts(clockNow).find((part) => part.type === 'timeZoneName')?.value || clockRegion)}</span>
          </div>
        </div>
        <PwaInstallButton />
        <button
          type="button"
          onClick={onBackToLanding}
          title="Go to Home"
          aria-label="Go to Home"
          className="inline-flex h-8 items-center gap-1 rounded-md border border-white/25 bg-white/10 px-2 text-[11px] font-semibold text-white transition-colors hover:bg-white/20 cursor-pointer whitespace-nowrap"
        >
          <DoorOpen className="h-4 w-4" />
          <span className="hidden sm:inline">HOME</span>
        </button>

        {userRole === 'trader' && (
          <button
            type="button"
            onClick={() => {
              let hasSavedBroker = false;
              try {
                const saved = JSON.parse(window.localStorage.getItem('algonex-saved-brokers') || '[]');
                hasSavedBroker = Array.isArray(saved) && saved.some((broker) => broker && typeof broker.url === 'string' && broker.url.trim());
              } catch { hasSavedBroker = false; }
              setEnvironment('DEMO');
              setActiveTab('mt5_web_terminal');
              if (!hasSavedBroker) {
                try { window.sessionStorage.setItem('algonex-open-add-broker', '1'); } catch { /* Storage may be unavailable. */ }
                window.dispatchEvent(new Event('algonex-open-add-broker'));
              }
            }}
            title="Open the Web Terminal in DEMO mode"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-500 px-3 text-[11px] font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-600 cursor-pointer whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>START TRADING</span>
          </button>
        )}

        {/* Emergency Stop */}
        <button
          type="button"
          onClick={toggleEmergencyStop}
          className={cn(
            'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer',
            riskSettings.emergencyStop
              ? 'bg-[#0B2F55] hover:bg-[#17436B] text-white border-emerald-500'
              : 'bg-[#0B2F55] hover:bg-[#17436B] text-white border-red-400'
          )}
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden md:inline">
            {riskSettings.emergencyStop ? t('Resume Trading') : t('Emergency Stop')}
          </span>
        </button>

        {/* Notifications — always visible with unread count */}
        <button
          type="button"
          onClick={() => setActiveTab('notifications')}
          title={notifications.filter((item) => !item.read).length > 0 ? `${notifications.filter((item) => !item.read).length} unread notifications` : 'Notifications'}
          aria-label={`Notifications, ${notifications.filter((item) => !item.read).length} unread`}
          className="relative w-8 h-8 rounded-lg flex items-center justify-center text-white hover:bg-white/10 border border-white/20 transition-colors cursor-pointer shrink-0"
        >
          <Bell className="w-4 h-4" />
          {notifications.filter((item) => !item.read).length > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-[17px] text-center ring-2 ring-[#0B2F55]">
              {notifications.filter((item) => !item.read).length > 99 ? '99+' : notifications.filter((item) => !item.read).length}
            </span>
          )}
        </button>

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
            <ProfileAvatar className="h-full w-full" />
          </button>

          {profileOpen && (
            <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-[#151F30] border border-slate-200 dark:border-[#1C293B] rounded-xl shadow-lg p-1.5 z-50">
              <div className="px-2.5 py-2 border-b border-slate-100 dark:border-[#1C293B] mb-1">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full overflow-hidden bg-slate-100 dark:bg-[#1C293B] border border-slate-200 dark:border-[#2A3B52] flex items-center justify-center text-sm font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                    <ProfileAvatar className="h-full w-full" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">{userRole === 'owner' ? t('Platform Owner') : t('Trader Account')}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{environment} environment</div>
                  </div>
                </div>
                <input ref={avatarInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarUpload} className="hidden" />
                <div className="flex items-center gap-2 mt-3">
                  <button type="button" onClick={() => avatarInputRef.current?.click()} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                    <Camera className="w-3.5 h-3.5" /> {traderAvatar ? 'Change photo' : 'Upload photo'}
                  </button>
                  {traderAvatar && <button type="button" onClick={removeTraderAvatar} className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-600"><X className="w-3 h-3" /> Remove</button>}
                </div>
                {avatarError && <p className="mt-2 text-[10px] text-red-600 dark:text-red-400">{avatarError}</p>}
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
                <span>Switch to {t(userRole === 'owner' ? 'Trader View' : 'Owner Console')}</span>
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
                <span>{t('Workspace Settings')}</span>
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
                  <span>{t('Lock REAL Environment')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {showAddBrokerPrompt && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="add-first-broker-title">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#151F30]">
            <h3 id="add-first-broker-title" className="text-base font-bold text-slate-900 dark:text-white">No broker added yet</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">Would you like to add your broker before opening the Web Terminal?</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => { setShowAddBrokerPrompt(false); setEnvironment('DEMO'); setActiveTab('mt5_web_terminal'); window.dispatchEvent(new Event('algonex-open-web-terminal')); }} className={btnSecondary}>Open Web Terminal</button>
              <button type="button" onClick={() => {
                try { window.sessionStorage.setItem('algonex-open-add-broker', '1'); } catch { /* Storage may be unavailable. */ }
                setShowAddBrokerPrompt(false);
                setEnvironment('DEMO');
                setActiveTab('mt5_web_terminal');
                window.dispatchEvent(new Event('algonex-open-web-terminal'));
                window.dispatchEvent(new Event('algonex-open-add-broker'));
              }} className={btnPrimary}>Add Broker</button>
            </div>
          </div>
        </div>
      )}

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
