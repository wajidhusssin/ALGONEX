import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, ShieldCheck, Monitor, Info, Link2, AlertTriangle, Copy, Check, Globe2 } from 'lucide-react';

const OFFICIAL_DEMO_URL = 'https://web.metatrader.app/terminal';
const IC_MARKETS_WEBTRADER_URL = 'https://webtrader-sc.ic.com/';
const STORAGE_KEY = 'algonex-mt5-broker-terminal-url';
const WORKSPACE_SIZE_KEY = 'algonex-mt5-workspace-size';
const DEFAULT_WORKSPACE_HEIGHT = 820;

export const Mt5WebTerminalView: React.FC = () => {
  const [brokerUrl, setBrokerUrl] = useState(() => {
    try { return window.localStorage.getItem(STORAGE_KEY) || ''; } catch { return ''; }
  });
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showIcMarketsConfirm, setShowIcMarketsConfirm] = useState(false);
  const [chartSymbol, setChartSymbol] = useState('FX:EURUSD');
  const workspaceRef = useRef<HTMLElement | null>(null);
  const [workspaceSize, setWorkspaceSize] = useState<{ width: number | null; height: number }>(() => {
    try {
      const savedSize = JSON.parse(window.localStorage.getItem(WORKSPACE_SIZE_KEY) || 'null');
      return {
        width: Number.isFinite(savedSize?.width) && savedSize.width >= 720 ? savedSize.width : null,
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
  const resetWorkspaceSize = () => {
    try { window.localStorage.removeItem(WORKSPACE_SIZE_KEY); } catch { /* Storage may be unavailable. */ }
    setWorkspaceSize({ width: null, height: DEFAULT_WORKSPACE_HEIGHT });
  };
  const tradingViewUrl = useMemo(() => `https://www.tradingview.com/widgetembed/?symbol=${encodeURIComponent(chartSymbol)}&interval=60&hide_top_toolbar=0&hide_side_toolbar=0&allow_symbol_change=1&save_image=1&details=1&calendar=0&hotlist=0&theme=light&style=1&timezone=Etc%2FUTC&withdateranges=1&locale=en`, [chartSymbol]);

  const validBrokerUrl = useMemo(() => {
    if (!brokerUrl.trim()) return false;
    try {
      const parsed = new URL(brokerUrl.trim());
      return parsed.protocol === 'https:' && parsed.hostname.includes('.');
    } catch { return false; }
  }, [brokerUrl]);

  const openTerminal = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const saveBrokerUrl = () => {
    if (!validBrokerUrl) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, brokerUrl.trim());
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2200);
    } catch {
      setSaved(false);
    }
  };

  const clearBrokerUrl = () => {
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* Storage may be unavailable. */ }
    setBrokerUrl('');
    setSaved(false);
  };

  const copyOfficialUrl = async () => {
    try {
      await navigator.clipboard.writeText(OFFICIAL_DEMO_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { setCopied(false); }
  };

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] w-full max-w-none flex-col gap-2">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">
            <Monitor className="h-4 w-4" /> External trading platform
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">MetaTrader 5 Web Terminal</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Launch MT5 in a separate secure browser tab from your ALGONEX workspace.</p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4" /> DEMO-first access
        </span>
      </div>

      <section ref={workspaceRef} style={{ width: workspaceSize.width ? `${workspaceSize.width}px` : '100%', height: `${workspaceSize.height}px`, resize: 'both', maxWidth: '100%', overflow: 'auto' }} className="flex min-h-[600px] min-w-0 max-w-full flex-none flex-col rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-950">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Resize workspace using the bottom-right corner. Size is saved on this device.</span>
          <button type="button" onClick={resetWorkspaceSize} className="shrink-0 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Reset Size</button>
        </div>
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-lg font-bold text-slate-900 dark:text-white">Parallel Trading Workspace</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Analyse on TradingView and execute manually in IC Markets WebTrader.</p></div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Chart symbol
            <select value={chartSymbol} onChange={(e) => setChartSymbol(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white">
              <option value="FX:EURUSD">EUR/USD</option><option value="FX:GBPUSD">GBP/USD</option><option value="FX:USDJPY">USD/JPY</option><option value="OANDA:XAUUSD">Gold (XAU/USD)</option><option value="OANDA:US30USD">US30</option><option value="BINANCE:BTCUSDT">BTC/USDT</option>
            </select>
          </label>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
          <div className="flex min-h-[560px] min-w-0 flex-col border-b border-slate-200 dark:border-slate-700 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2 dark:bg-slate-950"><span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">TradingView · Analysis</span><a href={tradingViewUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Open chart separately ↗</a></div>
            <iframe key={tradingViewUrl} title="TradingView analysis chart" src={tradingViewUrl} className="h-full min-h-[560px] w-full flex-1 border-0 bg-white" loading="lazy" allow="fullscreen" />
          </div>
          <div className="flex min-h-[560px] min-w-0 flex-col">
            <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2 dark:bg-slate-950"><span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">IC Markets · Broker execution</span><button type="button" onClick={() => setShowIcMarketsConfirm(true)} className="text-xs font-bold text-blue-700 hover:underline dark:text-blue-300">Open in new tab ↗</button></div>
            <iframe title="IC Markets WebTrader" src={IC_MARKETS_WEBTRADER_URL} className="h-[680px] w-full flex-1 border-0 bg-white" loading="lazy" allow="clipboard-read; clipboard-write; fullscreen" allowFullScreen />
            <div className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">If IC Markets prevents embedding this page, use “Open in new tab”. Broker login and execution remain on IC Markets.</div>
          </div>
        </div>
        <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">The chart and broker terminal are separate services: symbol, timeframe, drawings, prices, orders and positions are not synchronized by this layout. Confirm the instrument and quote on IC Markets before placing any order.</div>
      </section>

      <section className="rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 to-white p-5 shadow-sm dark:border-blue-900/60 dark:from-blue-950/40 dark:to-slate-900 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0B2F55] text-white"><Globe2 className="h-6 w-6" /></div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">Broker web terminal · IC Markets</div>
              <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">IC Markets MetaTrader WebTrader</h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-300">Open the IC Markets WebTrader page you supplied. Choose MT4 or MT5 and your broker server on the IC Markets page, then sign in directly with the broker.</p>
              <p className="mt-2 break-all font-mono text-xs text-slate-500 dark:text-slate-400">https://webtrader-sc.ic.com/</p>
            </div>
          </div>
          <button type="button" onClick={() => setShowIcMarketsConfirm(true)} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0B2F55] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#17436B]"><ExternalLink className="h-4 w-4" /> Open IC Markets WebTrader</button>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">MetaQuotes official demo</div>
              <h2 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">Try the MT5 Web Terminal</h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600 dark:text-slate-300">Open MetaQuotes' official web terminal for demo trading. It is hosted by MetaQuotes and is not connected to your broker account or ALGONEX automation.</p>
            </div>
            <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 sm:flex">
              <Monitor className="h-6 w-6" />
            </div>
          </div>
          <button type="button" onClick={() => openTerminal(OFFICIAL_DEMO_URL)} className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0B2F55] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#17436B] sm:w-auto">
            Launch MT5 Demo Terminal <ExternalLink className="h-4 w-4" />
          </button>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono">web.metatrader.app/terminal</span>
            <button type="button" onClick={copyOfficialUrl} className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? 'Copied' : 'Copy URL'}
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400"><Link2 className="h-4 w-4" /> Your broker's MT5 web terminal</div>
          <h2 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">Connect using broker URL</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">If your broker provides its own MT5 Web Terminal, save its official HTTPS address here. ALGONEX stores this link only in this browser.</p>
          <label htmlFor="mt5-broker-url" className="mt-4 block text-xs font-semibold text-slate-700 dark:text-slate-300">Broker Web Terminal URL</label>
          <input id="mt5-broker-url" type="url" inputMode="url" value={brokerUrl} onChange={(e) => { setBrokerUrl(e.target.value); setSaved(false); }} placeholder="https://terminal.yourbroker.com" className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-600 dark:bg-slate-950 dark:text-white dark:focus:ring-blue-950" />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={saveBrokerUrl} disabled={!validBrokerUrl} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40">{saved ? 'Saved' : 'Save URL'}</button>
            <button type="button" onClick={() => openTerminal(brokerUrl.trim())} disabled={!validBrokerUrl} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Open broker terminal <ExternalLink className="h-3.5 w-3.5" /></button>
            {brokerUrl && <button type="button" onClick={clearBrokerUrl} className="min-h-10 rounded-lg px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">Clear</button>}
          </div>
          {brokerUrl && !validBrokerUrl && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Enter a complete HTTPS URL supplied by your broker.</p>}
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        <div className="flex gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-blue-700 dark:text-blue-300" />
          <div><h3 className="text-sm font-bold text-blue-900 dark:text-blue-200">Separate platform session</h3><p className="mt-1 text-xs leading-5 text-blue-800 dark:text-blue-300">The terminal opens in a new tab. ALGONEX cannot read its login, balance, orders, or positions from that external page.</p></div>
        </div>
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
          <div><h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">Verify the broker domain</h3><p className="mt-1 text-xs leading-5 text-amber-800 dark:text-amber-300">Only use a terminal URL published by your broker. Never enter broker passwords into ALGONEX or share them in chat.</p></div>
        </div>
      </section>

      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
        <strong className="text-slate-800 dark:text-slate-200">ALGONEX safety:</strong> This launcher does not change ALGONEX's REAL lock or Emergency Stop. Orders placed directly in an external MT5 terminal are outside ALGONEX's gateway, 2.0% risk ceiling, and monitoring. Use ALGONEX's own order gateway when you need those platform controls.
      </div>
      {showIcMarketsConfirm && <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="icmarkets-live-confirm-title">
        <div className="w-full max-w-md rounded-2xl border border-amber-300 bg-white p-5 shadow-2xl dark:border-amber-800 dark:bg-slate-900 sm:p-6">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300"><AlertTriangle className="h-5 w-5" /><span className="text-xs font-extrabold uppercase tracking-wider">Live trading warning</span></div>
          <h2 id="icmarkets-live-confirm-title" className="mt-3 text-lg font-bold text-slate-900 dark:text-white">You are leaving ALGONEX for IC Markets</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">The IC Markets WebTrader may allow access to a REAL account. Orders placed there are not protected or monitored by ALGONEX's REAL lock, Emergency Stop, or 2.0% risk ceiling. Confirm only if you intend to continue to the broker's official site.</p>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setShowIcMarketsConfirm(false)} className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
            <button type="button" onClick={() => { setShowIcMarketsConfirm(false); window.open(IC_MARKETS_WEBTRADER_URL, '_blank', 'noopener,noreferrer'); }} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700">Continue to IC Markets <ExternalLink className="h-4 w-4" /></button>
          </div>
        </div>
      </div>}
    </div>
  );
};
