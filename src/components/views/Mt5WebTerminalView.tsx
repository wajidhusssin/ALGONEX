import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Copy, ExternalLink, Maximize2, Minimize2, Monitor, Plus, ShieldCheck, X } from 'lucide-react';

const WORKSPACE_SIZE_KEY = 'algonex-mt5-workspace-size';
const DEFAULT_WORKSPACE_HEIGHT = 820;
const BROKER_SUGGESTIONS: SavedBroker[] = [
  { id: 'exness-terminal', name: 'Exness Terminal', url: 'https://www.exness.com/exness-terminal/', logoUrl: 'https://www.exness.com/favicon.ico' },
  { id: 'exness-mt-webterminal', name: 'Exness MT WebTerminal', url: 'https://www.exness.com/metatrader-webterminal/', logoUrl: 'https://www.exness.com/favicon.ico' },
  { id: 'pepperstone-web-platform', name: 'Pepperstone Web Platform', url: 'https://pepperstone.com/en-ae/platforms/web-platform', logoUrl: 'https://pepperstone.com/favicon.ico' },
  { id: 'hfm-webtrader', name: 'HFM WebTrader', url: 'https://www.hfm.com/int/en/platforms/web-trader', logoUrl: 'https://www.hfm.com/favicon.ico' },
  { id: 'vantage-web-trading', name: 'Vantage Web Trading', url: 'https://www.vantagemarkets.com/en/trading-platform/web-trading/', logoUrl: 'https://www.vantagemarkets.com/favicon.ico' },
  { id: 'hantec-web-trader', name: 'Hantec Web Trader', url: 'https://hmarkets.com/trading-platforms/hantec-markets-web-trader/', logoUrl: 'https://hmarkets.com/favicon.ico' },
  { id: 'tickmill-webtrader', name: 'Tickmill WebTrader', url: 'https://www.tickmill.com/about/faq/topics/webtrader', logoUrl: 'https://www.tickmill.com/favicon.ico' },
  { id: 'titanfx-webtrader', name: 'Titan FX WebTrader', url: 'https://www.titanfx.com/trading-platforms/webtrader', logoUrl: 'https://www.titanfx.com/favicon.ico' },
  { id: 'vtmarkets-webtrader', name: 'VT Markets WebTrader', url: 'https://www.vtmarkets.com/', logoUrl: 'https://www.vtmarkets.com/favicon.ico' },
  { id: 'ig-web-platform', name: 'IG Trading Platform', url: 'https://www.ig.com/en/trading-platforms', logoUrl: 'https://www.ig.com/favicon.ico' },
  { id: 'cmc-next-generation', name: 'CMC Markets Next Generation', url: 'https://www.cmcmarkets.com/en', logoUrl: 'https://www.cmcmarkets.com/favicon.ico' },
  { id: 'forexcom-web-trader', name: 'FOREX.com Web Trader', url: 'https://www.forex.com/en-us/platforms/', logoUrl: 'https://www.forex.com/favicon.ico' },
  { id: 'oanda-web-platform', name: 'OANDA Web Platform', url: 'https://www.oanda.com/', logoUrl: 'https://www.oanda.com/favicon.ico' },
  { id: 'avatrade-webtrader', name: 'AvaTrade WebTrader', url: 'https://www.avatrade.com/trading-platforms/webtrader', logoUrl: 'https://www.avatrade.com/favicon.ico' },
  { id: 'plus500-webtrader', name: 'Plus500 WebTrader', url: 'https://www.plus500.com/', logoUrl: 'https://www.plus500.com/favicon.ico' },
  { id: 'xtb-xstation', name: 'XTB xStation', url: 'https://www.xtb.com/', logoUrl: 'https://www.xtb.com/favicon.ico' },
  { id: 'thinkmarkets-thinktrader', name: 'ThinkMarkets ThinkTrader', url: 'https://www.thinkmarkets.com/', logoUrl: 'https://www.thinkmarkets.com/favicon.ico' },
  { id: 'trade-nation-tntrader', name: 'Trade Nation TN Trader', url: 'https://tradenation.com/', logoUrl: 'https://tradenation.com/favicon.ico' },
  { id: 'etoro-web', name: 'eToro Web Platform', url: 'https://www.etoro.com/', logoUrl: 'https://www.etoro.com/favicon.ico' },
  { id: 'saxo-web', name: 'SaxoTrader', url: 'https://www.home.saxo/', logoUrl: 'https://www.home.saxo/favicon.ico' },
  { id: 'swissquote-web', name: 'Swissquote Web Platform', url: 'https://www.swissquote.com/', logoUrl: 'https://www.swissquote.com/favicon.ico' },
  { id: 'dukascopy-jforex', name: 'Dukascopy JForex Web', url: 'https://www.dukascopy.com/', logoUrl: 'https://www.dukascopy.com/favicon.ico' },
  { id: 'justmarkets-webterminal', name: 'JustMarkets WebTerminal', url: 'https://justmarkets.com/', logoUrl: 'https://justmarkets.com/favicon.ico' },
  { id: 'octa-octatrader', name: 'OctaTrader', url: 'https://www.octafx.com/', logoUrl: 'https://www.octafx.com/favicon.ico' },
  { id: 'pu-prime-webtrader', name: 'PU Prime WebTrader', url: 'https://www.puprime.com/', logoUrl: 'https://www.puprime.com/favicon.ico' },
  { id: 'roboforex-rstocks', name: 'RoboForex R StocksTrader', url: 'https://www.roboforex.com/', logoUrl: 'https://www.roboforex.com/favicon.ico' },
  { id: 'marketscom-web', name: 'Markets.com Web Platform', url: 'https://www.markets.com/', logoUrl: 'https://www.markets.com/favicon.ico' },
  { id: 'fxcm-trading-station', name: 'FXCM Trading Station Web', url: 'https://www.fxcm.com/', logoUrl: 'https://www.fxcm.com/favicon.ico' },
  { id: 'admirals-platform', name: 'Admirals Web Platform', url: 'https://admiralmarkets.com/', logoUrl: 'https://admiralmarkets.com/favicon.ico' },
  { id: 'ic-markets-webtrader', name: 'IC Markets MetaTrader WebTrader', url: 'https://webtrader.icmarkets.com/', logoUrl: 'https://www.icmarkets.com/favicon.ico' },
  { id: 'fp-markets-webtrader', name: 'FP Markets MT4/MT5 WebTrader', url: 'https://www.fpmarkets.com/en-ae/platforms/mt4-and-mt5-for-webtrader/', logoUrl: 'https://www.fpmarkets.com/favicon.ico' },
  { id: 'fbs-mt5-webtrader', name: 'FBS MT5 WebTrader', url: 'https://fbs.com/trading/metatrader-5/mt5-web', logoUrl: 'https://fbs.com/favicon.ico' },
  { id: 'instaforex-webtrader', name: 'InstaForex WebTrader', url: 'https://www.instaforex.com/', logoUrl: 'https://www.instaforex.com/favicon.ico' },
  { id: 'zero-markets-webtrader', name: 'ZERO Markets MT4/MT5 WebTrader', url: 'https://www.zeromarkets.com/platforms/webtrader-mt4-mt5/', logoUrl: 'https://www.zeromarkets.com/favicon.ico' },
  { id: 'fxt-webtrader', name: 'FXT WebTrader', url: 'https://www.fxt.com/', logoUrl: 'https://www.fxt.com/favicon.ico' },
  { id: 'mh-markets-webtrader', name: 'MH Markets MT5 WebTrader', url: 'https://www.mhmarkets.com/', logoUrl: 'https://www.mhmarkets.com/favicon.ico' }
];;
type SavedBroker = { id: string; name: string; url: string; logoUrl: string };

const BROKER_UNLOCKED_KEY = 'algonex-broker-lock-unlocked';

export const Mt5WebTerminalView: React.FC = () => {
  const [chartSymbol, setChartSymbol] = useState('FX:EURUSD');
  const [terminalUrl, setTerminalUrl] = useState(() => {
    try { return window.localStorage.getItem('algonex-broker-terminal-url') || ''; } catch { return ''; }
  });
  const [savedBrokers, setSavedBrokers] = useState<SavedBroker[]>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('algonex-saved-brokers') || '[]');
      return Array.isArray(saved) ? saved.filter((item) => item && typeof item.name === 'string' && typeof item.url === 'string') : [];
    } catch { return []; }
  });
  const [addBrokerOpen, setAddBrokerOpen] = useState(() => {
    try {
      const shouldOpen = window.sessionStorage.getItem('algonex-open-add-broker') === '1';
      if (shouldOpen) window.sessionStorage.removeItem('algonex-open-add-broker');
      return shouldOpen;
    } catch { return false; }
  });
  const [newBrokerName, setNewBrokerName] = useState('');
  const [brokerSuggestionsOpen, setBrokerSuggestionsOpen] = useState(false);
  const [newBrokerUrl, setNewBrokerUrl] = useState('');
  const [newBrokerLogoUrl, setNewBrokerLogoUrl] = useState('');
  const [saveBrokerForFuture, setSaveBrokerForFuture] = useState(true);
  const [brokerFormError, setBrokerFormError] = useState('');
  const [brokerUnlocked, setBrokerUnlocked] = useState(() => {
    try { return window.sessionStorage.getItem(BROKER_UNLOCKED_KEY) === '1'; } catch { return false; }
  });
  const [brokerLockPromptOpen, setBrokerLockPromptOpen] = useState(() => {
    try { return window.sessionStorage.getItem(BROKER_UNLOCKED_KEY) !== '1'; } catch { return true; }
  });
  const [brokerPassword, setBrokerPassword] = useState('');
  const [brokerPasswordError, setBrokerPasswordError] = useState('');
  const [brokerPasswordBusy, setBrokerPasswordBusy] = useState(false);
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false);
  const [resetOldPassword, setResetOldPassword] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetPasswordError, setResetPasswordError] = useState('');
  const [adminResetOpen, setAdminResetOpen] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminResetNewPassword, setAdminResetNewPassword] = useState('');
  const [adminResetError, setAdminResetError] = useState('');
  const [resizeEnabled, setResizeEnabled] = useState(true);
  const [brokerPanelVisible, setBrokerPanelVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [brokerFocusMode, setBrokerFocusMode] = useState(false);
  const [incognitoHelpOpen, setIncognitoHelpOpen] = useState(false);
  const [incognitoUrlCopied, setIncognitoUrlCopied] = useState(false);
  const [analysisWidth, setAnalysisWidth] = useState(() => {
    try {
      const saved = Number(window.localStorage.getItem('algonex-mt5-panel-split'));
      return Number.isFinite(saved) && saved >= 25 && saved <= 75 ? saved : 50;
    } catch { return 50; }
  });
  const workspaceRef = useRef<HTMLElement | null>(null);
  const brokerIframeRef = useRef<HTMLIFrameElement | null>(null);

  const toggleBrokerFocusMode = async () => {
    if (brokerFocusMode) {
      setBrokerFocusMode(false);
      if (document.fullscreenElement === workspaceRef.current) {
        try { await document.exitFullscreen(); } catch { /* Browser may block exit. */ }
      }
      return;
    }
    setBrokerPanelVisible(true);
    setBrokerFocusMode(true);
    try {
      if (workspaceRef.current && document.fullscreenElement !== workspaceRef.current) {
        await workspaceRef.current.requestFullscreen();
      }
    } catch { /* Broker focus mode still expands inside the page if fullscreen is blocked. */ }
  };

  const toggleWorkspaceFullscreen = async () => {
    const element = workspaceRef.current;
    if (!element) return;
    try {
      if (document.fullscreenElement === element) {
        await document.exitFullscreen();
        try { (screen.orientation as ScreenOrientation & { unlock?: () => void }).unlock?.(); } catch { /* Orientation lock is not supported in every browser. */ }
      } else {
        await element.requestFullscreen();
        // Android browsers and installed PWAs may support automatic landscape.
        // iPhone Safari does not currently expose this API; its layout adapts when
        // the user rotates the device.
        try {
          const orientation = screen.orientation as ScreenOrientation & { lock?: (value: 'landscape') => Promise<void> };
          await orientation.lock?.('landscape');
        } catch { /* Keep fullscreen usable when orientation locking is unavailable. */ }
      }
    } catch { /* Fullscreen may be blocked by browser or embedding permissions. */ }
  };

  useEffect(() => {
    const openAddBroker = () => {
      setBrokerFormError('');
      setAddBrokerOpen(true);
    };
    window.addEventListener('algonex-open-add-broker', openAddBroker);
    return () => window.removeEventListener('algonex-open-add-broker', openAddBroker);
  }, []);

  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(document.fullscreenElement === workspaceRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [workspaceSize, setWorkspaceSize] = useState<{ width: number | null; height: number }>(() => {
    try {
      const savedSize = JSON.parse(window.localStorage.getItem(WORKSPACE_SIZE_KEY) || 'null');
      return {
        width: Number.isFinite(savedSize?.width) && savedSize.width >= 900 ? savedSize.width : null,
        height: Number.isFinite(savedSize?.height) && savedSize.height >= 600 ? savedSize.height : DEFAULT_WORKSPACE_HEIGHT
      };
    } catch { return { width: null, height: DEFAULT_WORKSPACE_HEIGHT }; }
  });

  useEffect(() => {
    const element = workspaceRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let saveTimer: number | undefined;
    const observer = new ResizeObserver(([entry]) => {
      const bounds = (entry.target as HTMLElement).getBoundingClientRect();
      const width = Math.round(bounds.width);
      const height = Math.round(bounds.height);
      setWorkspaceSize((current) => current.width === width && current.height === height ? current : { width, height });
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        try { window.localStorage.setItem(WORKSPACE_SIZE_KEY, JSON.stringify({ width, height })); } catch { /* Storage may be unavailable. */ }
      }, 250);
    });
    observer.observe(element);
    return () => { observer.disconnect(); window.clearTimeout(saveTimer); };
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem('algonex-mt5-panel-split', String(analysisWidth)); } catch { /* Storage may be unavailable. */ }
  }, [analysisWidth]);

  const resizePanels = (clientX: number) => {
    const grid = workspaceRef.current?.querySelector('[data-panel-grid]');
    if (!grid) return;
    const bounds = grid.getBoundingClientRect();
    const next = ((clientX - bounds.left) / bounds.width) * 100;
    setAnalysisWidth(Math.max(25, Math.min(75, next)));
  };

  useEffect(() => { try { window.localStorage.setItem('algonex-broker-terminal-url', terminalUrl); } catch { /* Storage may be unavailable. */ } }, [terminalUrl]);
  useEffect(() => { try { window.localStorage.setItem('algonex-saved-brokers', JSON.stringify(savedBrokers)); } catch { /* Storage may be unavailable. */ } }, [savedBrokers]);
  const validTerminalUrl = (() => {
    if (!brokerUnlocked) return '';
    const entered = terminalUrl.trim();
    if (!/^https?:\/\//i.test(entered)) return '';
    try {
      const parsed = new URL(entered);
      if (parsed.hostname === 'my.exness.com' && parsed.pathname.startsWith('/webtrading')) {
        return 'https://www.exness.com/webterminal/';
      }
      return parsed.href;
    } catch { return ''; }
  })();

  const matchingBrokerSuggestions = (() => {
    const query = newBrokerName.trim().toLowerCase();
    const combined = [...savedBrokers, ...BROKER_SUGGESTIONS];
    const unique = combined.filter((broker, index, all) => all.findIndex((item) => item.url === broker.url) === index);
    return (query ? unique.filter((broker) => broker.name.toLowerCase().includes(query)) : unique)
      .slice(0, 6);
  })();

  const chooseBrokerSuggestion = (broker: SavedBroker) => {
    setNewBrokerName(broker.name);
    setNewBrokerUrl(broker.url);
    setNewBrokerLogoUrl(broker.logoUrl || '');
    setBrokerSuggestionsOpen(false);
    setBrokerFormError('');
  };

  const addBroker = () => {
    const name = newBrokerName.trim();
    const enteredUrl = newBrokerUrl.trim();
    if (!name) { setBrokerFormError('Enter a broker name.'); return; }
    let parsed: URL;
    try { parsed = new URL(enteredUrl); } catch { setBrokerFormError('Enter a valid broker WebTrader URL.'); return; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') { setBrokerFormError('Broker URL must start with http:// or https://.'); return; }
    const url = parsed.href;
    let logoUrl = 'https://' + parsed.hostname + '/favicon.ico';
    if (newBrokerLogoUrl.trim()) {
      try {
        const logo = new URL(newBrokerLogoUrl.trim());
        if (logo.protocol !== 'https:' && logo.protocol !== 'http:') { setBrokerFormError('Broker icon URL must start with http:// or https://.'); return; }
        logoUrl = logo.href;
      } catch { setBrokerFormError('Enter a valid broker icon image URL.'); return; }
    }
    const broker: SavedBroker = { id: `${Date.now()}-${parsed.hostname}`, name, url, logoUrl };
    if (saveBrokerForFuture) {
      setSavedBrokers((current) => {
        const next = [...current.filter((item) => item.url !== url), broker];
        try { window.localStorage.setItem('algonex-saved-brokers', JSON.stringify(next)); } catch { setBrokerFormError('Could not save this broker in this browser. Check browser storage settings.'); }
        return next;
      });
    }
    setTerminalUrl(url);
    setNewBrokerName('');
    setBrokerSuggestionsOpen(false);
    setNewBrokerUrl('');
    setNewBrokerLogoUrl('');
    setBrokerFormError('');
    setAddBrokerOpen(false);
  };

  const submitBrokerPassword = async () => {
    if (!brokerPassword) { setBrokerPasswordError('Enter your Web Terminal password.'); return; }
    setBrokerPasswordBusy(true);
    setBrokerPasswordError('');
    try {
      const response = await fetch('/api/web-terminal/unlock', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: brokerPassword }), cache: 'no-store'
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) { setBrokerPasswordError(result.error || 'Incorrect password.'); return; }
      window.sessionStorage.setItem(BROKER_UNLOCKED_KEY, '1');
      setBrokerUnlocked(true);
      setBrokerLockPromptOpen(false);
      setBrokerPassword('');
    } catch { setBrokerPasswordError('Unable to contact the password service.'); }
    finally { setBrokerPasswordBusy(false); }
  };

  const resetBrokerTerminalPassword = async () => {
    if (!resetOldPassword || resetNewPassword.length < 8) {
      setResetPasswordError('Enter your current password and a new password of at least 8 characters.');
      return;
    }
    setBrokerPasswordBusy(true);
    setResetPasswordError('');
    try {
      const response = await fetch('/api/web-terminal/change-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldPassword: resetOldPassword, newPassword: resetNewPassword }), cache: 'no-store'
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) { setResetPasswordError(result.error || 'Password change failed.'); return; }
      setResetPasswordOpen(false);
      setResetOldPassword('');
      setResetNewPassword('');
      setResetPasswordError('');
      setBrokerPasswordError('');
    } catch { setResetPasswordError('Unable to contact the password service.'); }
    finally { setBrokerPasswordBusy(false); }
  };

  const submitAdminPasswordReset = async () => {
    if (!adminPassword || adminResetNewPassword.length < 8) {
      setAdminResetError('Enter the ALGONEX admin password and a new password of at least 8 characters.');
      return;
    }
    setBrokerPasswordBusy(true);
    setAdminResetError('');
    try {
      const login = await fetch('/api/mt5/auth/owner-login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: adminPassword }), cache: 'no-store'
      });
      const loginResult = await login.json().catch(() => ({}));
      if (!login.ok || !loginResult.sessionToken) {
        setAdminResetError(loginResult.error || 'Admin password is incorrect.');
        return;
      }
      const reset = await fetch('/api/web-terminal/admin-reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + loginResult.sessionToken },
        body: JSON.stringify({ newPassword: adminResetNewPassword }), cache: 'no-store'
      });
      const resetResult = await reset.json().catch(() => ({}));
      if (!reset.ok) { setAdminResetError(resetResult.error || 'Admin password reset failed.'); return; }
      window.sessionStorage.setItem(BROKER_UNLOCKED_KEY, '1');
      setBrokerUnlocked(true);
      setBrokerLockPromptOpen(false);
      setAdminResetOpen(false);
      setResetPasswordOpen(false);
      setAdminPassword('');
      setAdminResetNewPassword('');
      setAdminResetError('');
      setBrokerPassword('');
    } catch { setAdminResetError('Unable to contact the ALGONEX admin service.'); }
    finally { setBrokerPasswordBusy(false); }
  };

  const lockBrokerTerminal = () => {
    try { window.sessionStorage.removeItem(BROKER_UNLOCKED_KEY); } catch { /* Storage may be unavailable. */ }
    setBrokerUnlocked(false);
    setBrokerPassword('');
    setBrokerPasswordError('');
  };

  const resetWorkspaceSize = () => {
    try { window.localStorage.removeItem(WORKSPACE_SIZE_KEY); } catch { /* Storage may be unavailable. */ }
    setWorkspaceSize({ width: null, height: DEFAULT_WORKSPACE_HEIGHT });
  };

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;
    container.replaceChildren();
    const widget = document.createElement('div');
    widget.className = 'tradingview-widget-container__widget';
    widget.style.height = '100%';
    widget.style.width = '100%';
    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.async = true;
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.text = JSON.stringify({
      autosize: true,
      symbol: chartSymbol,
      interval: '60',
      timezone: 'Etc/UTC',
      theme: 'light',
      style: '1',
      locale: 'en',
      allow_symbol_change: true,
      hide_top_toolbar: false,
      hide_side_toolbar: false,
      withdateranges: true,
      details: true,
      hotlist: false,
      calendar: false,
      hide_volume: false,
      save_image: true,
      support_host: 'https://www.tradingview.com'
    });
    container.append(widget, script);
    return () => { container.replaceChildren(); };
  }, [chartSymbol]);

  return (
    <div className="algonex-terminal-page flex min-h-[calc(100dvh-8rem)] w-full max-w-none flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400"><Monitor className="h-4 w-4" /> Broker trading workspace</div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">TradingView + Broker Web Terminal</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Analyse on TradingView and use your chosen broker’s web terminal alongside it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
            <ShieldCheck className="h-4 w-4" /> Separate chart and broker panels
          </span>
        </div>
      </div>

      <section ref={workspaceRef} style={{ width: isFullscreen ? '100vw' : workspaceSize.width ? `${workspaceSize.width}px` : '100%', height: isFullscreen ? '100dvh' : `${workspaceSize.height}px`, resize: isFullscreen || !resizeEnabled ? 'none' : 'both', maxWidth: isFullscreen ? '100vw' : '100%', overflow: 'auto' }} className="algonex-terminal-workspace flex min-h-[600px] min-w-0 max-w-full flex-none flex-col rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-950">
          <span className="min-w-0 flex-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">{brokerPanelVisible ? 'Side-by-side chart and broker workspace' : 'Full-width TradingView chart'} · Layout saved on this device</span>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
            <button type="button" onClick={() => setBrokerPanelVisible((visible) => !visible)} aria-pressed={brokerPanelVisible} className={`shrink-0 rounded-md border px-2 py-1.5 text-[11px] font-bold leading-tight ${brokerPanelVisible ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200' : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{brokerPanelVisible ? 'Hide Broker' : 'Show Broker'}</button>
            {!brokerUnlocked && <button type="button" onClick={() => { setBrokerPassword(''); setBrokerPasswordError(''); setBrokerLockPromptOpen(true); }} className="shrink-0 rounded-md border border-emerald-300 px-2 py-1.5 text-[11px] font-bold leading-tight text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/30">Unlock Broker</button>}
            {brokerUnlocked && <button type="button" onClick={lockBrokerTerminal} className="shrink-0 rounded-md border border-amber-300 px-2 py-1.5 text-[11px] font-bold leading-tight text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/30">Lock Broker</button>}
            <button type="button" onClick={() => setResizeEnabled((enabled) => !enabled)} aria-pressed={resizeEnabled} className={`shrink-0 rounded-md border px-2 py-1.5 text-[11px] font-bold leading-tight ${resizeEnabled ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-slate-300 text-slate-700 dark:border-slate-600 dark:text-slate-200'}`}>Resize: {resizeEnabled ? 'ON' : 'OFF'}</button>
            {!isFullscreen && <button type="button" onClick={resetWorkspaceSize} className="shrink-0 rounded-md border border-slate-300 px-2 py-1.5 text-[11px] font-bold leading-tight text-slate-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Reset Size</button>}
            <button type="button" onClick={toggleWorkspaceFullscreen} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-300 bg-emerald-700 px-2 py-1.5 text-[11px] font-bold leading-tight text-white hover:bg-emerald-800" aria-label={isFullscreen ? 'Exit full screen chart and broker workspace' : 'View chart and broker side by side in full screen'}>{isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</button>
          </div>
        </div>
        <div data-panel-grid className={`algonex-terminal-grid grid min-h-0 flex-1 gap-0 ${brokerFocusMode || !brokerPanelVisible ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-[minmax(0,var(--analysis-width))_8px_minmax(0,1fr)]'}`} style={{ '--analysis-width': `${resizeEnabled ? analysisWidth : 50}%` } as React.CSSProperties}>
          {!brokerFocusMode && <section className={`flex min-h-[560px] min-w-0 flex-col ${brokerPanelVisible ? 'border-r border-slate-200 dark:border-slate-700' : 'w-full'}`}>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-950">
              <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">TradingView · Analysis</h2><p className="text-[11px] text-slate-500 dark:text-slate-400">Chart analysis only · No broker orders sent here</p></div>
            </div>
            <div ref={chartContainerRef} className="tradingview-widget-container h-full min-h-[500px] w-full flex-1 bg-white" />
          </section>}

          {brokerPanelVisible && !brokerFocusMode && <div role="separator" aria-orientation="vertical" aria-label="Resize TradingView and broker panels" aria-valuenow={Math.round(analysisWidth)} aria-valuemin={25} aria-valuemax={75} tabIndex={0} onPointerDown={(event) => { if (!resizeEnabled) return; event.currentTarget.setPointerCapture(event.pointerId); resizePanels(event.clientX); }} onPointerMove={(event) => { if (resizeEnabled && event.buttons === 1) resizePanels(event.clientX); }} onKeyDown={(event) => { if (!resizeEnabled) return; if (event.key === 'ArrowLeft') { event.preventDefault(); setAnalysisWidth((value) => Math.max(25, value - 2)); } else if (event.key === 'ArrowRight') { event.preventDefault(); setAnalysisWidth((value) => Math.min(75, value + 2)); } else if (event.key === 'Home') { event.preventDefault(); setAnalysisWidth(50); } }} className={`group relative hidden touch-none items-center justify-center outline-none lg:flex ${resizeEnabled ? 'cursor-col-resize bg-slate-100 hover:bg-emerald-100 focus-visible:bg-emerald-100 dark:bg-slate-800 dark:hover:bg-emerald-950' : 'cursor-default bg-slate-100/60 dark:bg-slate-800/60'}`} aria-disabled={!resizeEnabled} title={resizeEnabled ? 'Drag to resize panels; use arrow keys for fine adjustment' : 'Panel resizing is turned off'}><span className="h-12 w-1 rounded-full bg-slate-400 transition-colors group-hover:bg-emerald-600 group-focus-visible:bg-emerald-600 dark:bg-slate-500" /><span className="absolute inset-y-0 -left-2 -right-2" /></div>}

          {brokerPanelVisible && <section className={`flex min-h-0 min-w-0 flex-col ${brokerFocusMode ? 'h-full w-full' : 'min-h-[560px]'}`}>
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-950">
              <div className="min-w-0 flex-[1_1_180px]"><h2 className="text-sm font-bold text-slate-900 dark:text-white">Broker Web Terminal</h2><p className="text-[11px] text-slate-500 dark:text-slate-400">{brokerFocusMode ? 'Expanded broker workspace' : 'Choose a saved broker or add your own'}</p></div>
              <button type="button" onClick={() => { try { brokerIframeRef.current?.contentWindow?.history.back(); } catch { /* Broker may restrict embedded history navigation. */ } }} disabled={!validTerminalUrl} title="Go back in broker terminal" aria-label="Go back in broker terminal" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"><ArrowLeft className="h-4 w-4" /></button><button type="button" onClick={() => void toggleBrokerFocusMode()} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-300 bg-emerald-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800">{brokerFocusMode ? 'Exit Broker Full Screen' : 'Broker Full Screen'}</button>
              <button type="button" onClick={() => { setBrokerFormError(''); setAddBrokerOpen(true); }} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"><Plus className="h-3.5 w-3.5" /> Add Your Broker</button>
              {validTerminalUrl && <><button type="button" onClick={() => window.open(validTerminalUrl, '_blank', 'noopener,noreferrer')} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"><ExternalLink className="h-3.5 w-3.5" /> Open in new tab</button><button type="button" onClick={() => { setIncognitoUrlCopied(false); setIncognitoHelpOpen(true); }} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">Incognito help</button></>}
            </div>
            {savedBrokers.length > 0 && <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
              {savedBrokers.map((broker) => <div key={broker.id} className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 ${terminalUrl === broker.url ? 'border-emerald-400 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/40' : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950'}`}>
                <button type="button" onClick={() => setTerminalUrl(broker.url)} title={`Connect to ${broker.name}`} className="inline-flex items-center gap-2 px-1 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <img src={broker.logoUrl} alt="" className="h-5 w-5 rounded object-contain" onError={(event) => {
                    const image = event.currentTarget;
                    const stage = Number(image.dataset.fallback || '0');
                    let host = '';
                    try { host = new URL(broker.url).hostname; } catch { /* Invalid saved URL. */ }
                    if (stage === 0 && host) { image.dataset.fallback = '1'; image.src = 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&sz=128'; }
                    else if (stage === 1 && host) { image.dataset.fallback = '2'; image.src = 'https://icon.horse/icon/' + host; }
                    else { image.style.display = 'none'; }
                  }} />
                  {broker.name}
                </button>
                {brokerUnlocked && <button type="button" onClick={() => { if (window.confirm(`Remove ${broker.name} from your saved brokers?`)) { setSavedBrokers((current) => { const next = current.filter((item) => item.id !== broker.id); try { window.localStorage.setItem('algonex-saved-brokers', JSON.stringify(next)); } catch { /* Storage may be unavailable. */ } return next; }); if (terminalUrl === broker.url) setTerminalUrl(''); } }} aria-label={`Remove ${broker.name}`} title={`Remove ${broker.name}`} className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"><X className="h-3.5 w-3.5" /></button>}
              </div>)}
            </div>}
            {validTerminalUrl ? <iframe ref={brokerIframeRef} title="Broker Web Terminal" src={validTerminalUrl} className={`w-full flex-1 border-0 bg-white ${brokerFocusMode ? 'h-full min-h-0' : 'h-full min-h-[500px]'}`} loading="eager" allow="clipboard-read; clipboard-write; fullscreen; payment; storage-access" referrerPolicy="strict-origin-when-cross-origin" /> : <div className="flex min-h-[500px] flex-1 flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center dark:bg-slate-950"><Monitor className="h-10 w-10 text-slate-400" /><div><p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Your broker terminal goes here</p><p className="mt-1 max-w-md text-xs leading-5 text-slate-500 dark:text-slate-400">Paste your broker’s WebTrader URL above. The address is saved on this device.</p></div></div>}
          </section>}
        </div>
      </section>


      {!brokerUnlocked && brokerLockPromptOpen && <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="broker-password-title">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"><ShieldCheck className="h-5 w-5" /></div>
          <h2 id="broker-password-title" className="text-lg font-bold text-slate-900 dark:text-white">Unlock Broker Terminal</h2>
          <p className="mt-1 text-sm leading-5 text-slate-500 dark:text-slate-400">Enter the database-protected ALGONEX Web Terminal password.</p>
          <label className="mt-4 block text-xs font-semibold text-slate-700 dark:text-slate-300">Your password
            <input type="password" autoComplete="current-password" value={brokerPassword} onChange={(event) => setBrokerPassword(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !brokerPasswordBusy) void submitBrokerPassword(); }} placeholder="At least 8 characters" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
          </label>
          {brokerPasswordError && <p className="mt-2 text-xs font-medium text-red-600">{brokerPasswordError}</p>}
          <button type="button" disabled={brokerPasswordBusy || brokerPassword.length < 1} onClick={() => void submitBrokerPassword()} className="mt-4 w-full rounded-md bg-emerald-700 px-3 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">{brokerPasswordBusy ? 'Please wait…' : 'Unlock Terminal'}</button>
          <div className="mt-3 flex items-center justify-between gap-2">
            <button type="button" onClick={() => { setResetOldPassword(''); setResetNewPassword(''); setResetPasswordError(''); setAdminResetOpen(false); setResetPasswordOpen(true); }} className="rounded-md px-2 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30">Change Password</button>
            <button type="button" onClick={() => { setBrokerPassword(''); setBrokerPasswordError(''); setBrokerLockPromptOpen(false); }} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
          </div>
          <p className="mt-3 text-[11px] leading-4 text-slate-500 dark:text-slate-400">Password hashes are stored in the ALGONEX PostgreSQL database. Broker account passwords are never used here.</p>
        </div>
      </div>}

      {adminResetOpen && <div className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="admin-reset-password-title">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <h2 id="admin-reset-password-title" className="text-lg font-bold text-slate-900 dark:text-white">Forgot Password — Admin Recovery</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Verify the ALGONEX Owner/Admin password to reset the Web Terminal password.</p>
          <label className="mt-4 block text-xs font-semibold text-slate-700 dark:text-slate-300">Admin password
            <input autoFocus type="password" autoComplete="current-password" value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
          </label>
          <label className="mt-3 block text-xs font-semibold text-slate-700 dark:text-slate-300">New Web Terminal password
            <input type="password" autoComplete="new-password" value={adminResetNewPassword} onChange={(event) => setAdminResetNewPassword(event.target.value)} placeholder="At least 8 characters" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
          </label>
          {adminResetError && <p className="mt-2 text-xs font-medium text-red-600">{adminResetError}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => { setAdminResetOpen(false); setAdminPassword(''); setAdminResetNewPassword(''); setAdminResetError(''); }} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-600 dark:text-slate-200">Cancel</button>
            <button type="button" disabled={brokerPasswordBusy || !adminPassword || adminResetNewPassword.length < 8} onClick={() => void submitAdminPasswordReset()} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{brokerPasswordBusy ? 'Please wait…' : 'Verify Admin & Reset'}</button>
          </div>
        </div>
      </div>}

      {resetPasswordOpen && <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="reset-broker-password-title">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"><ShieldCheck className="h-5 w-5" /></div>
          <h2 id="reset-broker-password-title" className="text-lg font-bold text-slate-900 dark:text-white">Change Web Terminal Password</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Verify your current password before setting a new one.</p>
          <label className="mt-4 block text-xs font-semibold text-slate-700 dark:text-slate-300">Old password
            <input autoFocus type="password" autoComplete="current-password" value={resetOldPassword} onChange={(event) => setResetOldPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
          </label>
          <label className="mt-3 block text-xs font-semibold text-slate-700 dark:text-slate-300">New password
            <input type="password" autoComplete="new-password" value={resetNewPassword} onChange={(event) => setResetNewPassword(event.target.value)} placeholder="At least 8 characters" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
          </label>
          {resetPasswordError && <p className="mt-2 text-xs font-medium text-red-600">{resetPasswordError}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" disabled={brokerPasswordBusy || !resetOldPassword || resetNewPassword.length < 8} onClick={() => void resetBrokerTerminalPassword()} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">{brokerPasswordBusy ? 'Please wait…' : 'Verify & Change'}</button>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <button type="button" onClick={() => { setResetPasswordOpen(false); setAdminPassword(''); setAdminResetNewPassword(''); setAdminResetError(''); setAdminResetOpen(true); }} className="rounded-md px-2 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/30">Forgot password? Admin reset</button>
            <button type="button" onClick={() => { setResetPasswordOpen(false); setResetOldPassword(''); setResetNewPassword(''); setResetPasswordError(''); }} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-slate-600 dark:text-slate-200">Cancel</button>
          </div>
        </div>
      </div>}

      {addBrokerOpen && <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="add-broker-title">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div><h2 id="add-broker-title" className="text-base font-bold text-slate-900 dark:text-white">Add Your Broker</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Save the broker WebTrader address. ALGONEX will use it in the terminal panel.</p></div>
            <button type="button" onClick={() => setAddBrokerOpen(false)} aria-label="Close add broker" className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
          </div>
          <label className="mt-4 block text-xs font-semibold text-slate-700 dark:text-slate-300">Broker name
            <div className="mt-1 flex gap-2">
              <input value={newBrokerName} onFocus={() => setBrokerSuggestionsOpen(true)} onChange={(event) => { setNewBrokerName(event.target.value); setBrokerSuggestionsOpen(true); }} placeholder="e.g. Exness, Pepperstone, IC Markets" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
              <button type="button" onClick={() => setBrokerSuggestionsOpen((open) => !open)} className="shrink-0 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">Suggest me</button>
            </div>
            {brokerSuggestionsOpen && matchingBrokerSuggestions.length > 0 && <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950">
              {matchingBrokerSuggestions.map((broker) => <div key={broker.id} className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 last:border-0 dark:border-slate-800">
                <button type="button" onClick={() => chooseBrokerSuggestion(broker)} className="min-w-0 flex-1 text-left hover:text-emerald-700 dark:hover:text-emerald-300">
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{broker.name}</span>
                  <span className="mt-0.5 block break-all text-[11px] text-emerald-700 dark:text-emerald-400">{broker.url}</span>
                </button>
                {savedBrokers.some((item) => item.url === broker.url) && <button type="button" onClick={() => {
                  setSavedBrokers((current) => {
                    const next = current.filter((item) => item.url !== broker.url);
                    try { window.localStorage.setItem('algonex-saved-brokers', JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
                    return next;
                  });
                  if (terminalUrl === broker.url) setTerminalUrl('');
                }} aria-label={`Remove ${broker.name} from saved brokers`} title="Remove saved broker" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"><X className="h-4 w-4" /></button>}
              </div>)}
            </div>}
          </label>
          <label className="mt-3 block text-xs font-semibold text-slate-700 dark:text-slate-300">Broker WebTrader URL
            <input type="url" value={newBrokerUrl} onChange={(event) => setNewBrokerUrl(event.target.value)} placeholder="https://broker.com/webtrader" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
          </label>
          <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
            <input type="checkbox" checked={saveBrokerForFuture} onChange={(event) => setSaveBrokerForFuture(event.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
            <span><strong className="block text-xs">Save broker link for future</strong><span className="mt-0.5 block font-normal text-slate-500 dark:text-slate-400">Keep this broker in your saved broker list on this device. Uncheck to connect without saving it.</span></span>
          </label>
          <label className="mt-3 block text-xs font-semibold text-slate-700 dark:text-slate-300">Broker icon image URL (optional)
            <input type="url" value={newBrokerLogoUrl} onChange={(event) => setNewBrokerLogoUrl(event.target.value)} placeholder="https://broker.com/logo.png" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white" />
          </label>
          {brokerFormError && <p className="mt-2 text-xs font-medium text-red-600">{brokerFormError}</p>}
          <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">ALGONEX first tries the broker website favicon, then two fallback icon services. You can paste a direct logo image URL if the automatic icon is missing. Your saved broker list is stored only in this browser.</p>
          <div className="mt-4 flex items-center justify-between gap-2">
            <button type="button" onClick={() => { setBrokerFormError(''); setAddBrokerOpen(false); }} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">← Back to Broker Terminal</button>
            <button type="button" onClick={addBroker} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800">Save & Connect</button>
          </div>
        </div>
      </div>}


      {incognitoHelpOpen && validTerminalUrl && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="incognito-help-title">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div><h2 id="incognito-help-title" className="text-base font-bold text-slate-900 dark:text-white">Open broker in Incognito</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Chrome controls private windows. ALGONEX cannot launch Incognito directly.</p></div>
            <button type="button" onClick={() => setIncognitoHelpOpen(false)} aria-label="Close incognito help" className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
          </div>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-slate-700 dark:text-slate-300">
            <li>Press <strong>Ctrl + Shift + N</strong> to open a Chrome Incognito window.</li>
            <li>Copy the broker address below.</li>
            <li>Paste it into the Incognito window and sign in there.</li>
          </ol>
          <div className="mt-4 break-all rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">{validTerminalUrl}</div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setIncognitoHelpOpen(false)} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Close</button>
            <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(validTerminalUrl); setIncognitoUrlCopied(true); } catch { setIncognitoUrlCopied(false); } }} className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800"><Copy className="h-3.5 w-3.5" /> {incognitoUrlCopied ? 'Copied' : 'Copy broker URL'}</button>
          </div>
        </div>
      </div>}

    </div>
  );
};
