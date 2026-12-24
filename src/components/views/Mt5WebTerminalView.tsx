import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Monitor, ShieldCheck, Lock, Unlock } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';

const WORKSPACE_SIZE_KEY = 'algonex-mt5-workspace-size';
const DEFAULT_WORKSPACE_HEIGHT = 820;

export const Mt5WebTerminalView: React.FC = () => {
  const { userRole, realUnlocked, unlockRealEnvironment } = useTrading();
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

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] w-full max-w-none flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400"><Monitor className="h-4 w-4" /> Demo-only trading workspace</div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">MetaTrader 5 Web Terminal</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Analyse the market here. Connect a DEMO account through ALGONEX Broker Connections.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${realUnlocked ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200' : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'}`}>
            {realUnlocked ? <Unlock className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            {realUnlocked ? 'REAL accounts enabled' : 'REAL accounts blocked in ALGONEX'}
          </span>
          {userRole === 'owner' && <button type="button" onClick={async () => {
            if (realUnlocked) {
              if (!window.confirm('Disable REAL account access now? ALGONEX will block REAL account connections and return the workspace to DEMO.')) return;
              const result = await unlockRealEnvironment(false);
              if (!result.ok) window.alert(result.error || 'Unable to disable REAL access.');
              return;
            }
            if (!window.confirm('OWNER SECURITY CONFIRMATION\n\nEnable REAL broker account access? This permits REAL accounts to connect to ALGONEX. Emergency Stop and the 2.0% risk ceiling remain enforced.')) return;
            const phrase = window.prompt('Type exactly: ENABLE REAL TRADING');
            if (phrase !== 'ENABLE REAL TRADING') { window.alert('Confirmation did not match. REAL access remains blocked.'); return; }
            const result = await unlockRealEnvironment(true);
            if (!result.ok) window.alert(result.error || 'Unable to enable REAL access.');
          }} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-white ${realUnlocked ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'}`}>
            {realUnlocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            {realUnlocked ? 'Disable REAL' : 'Enable REAL'}
          </button>}
        </div>
      </div>

      <section ref={workspaceRef} style={{ width: workspaceSize.width ? `${workspaceSize.width}px` : '100%', height: `${workspaceSize.height}px`, resize: 'both', maxWidth: '100%', overflow: 'auto' }} className="flex min-h-[600px] min-w-0 max-w-full flex-none flex-col rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-950">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Drag the bottom-right corner to resize. Your size is saved on this device.</span>
          <button type="button" onClick={resetWorkspaceSize} className="shrink-0 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Reset Size</button>
        </div>
        <div className="flex shrink-0 flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-lg font-bold text-slate-900 dark:text-white">TradingView · Market Analysis</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Analysis only. This chart cannot log in to a broker or place orders.</p></div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Chart symbol
            <select value={chartSymbol} onChange={(e) => setChartSymbol(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white">
              <option value="FX:EURUSD">EUR/USD</option><option value="FX:GBPUSD">GBP/USD</option><option value="FX:USDJPY">USD/JPY</option><option value="OANDA:XAUUSD">Gold (XAU/USD)</option><option value="OANDA:US30USD">US30</option><option value="BINANCE:BTCUSDT">BTC/USDT</option>
            </select>
          </label>
        </div>
        <iframe title="TradingView market analysis chart" src={tradingViewUrl} className="h-full min-h-[500px] w-full flex-1 border-0 bg-white" loading="lazy" allow="fullscreen" />
      </section>

      <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
        <div className="flex gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-300" />
          <div><h2 className="text-sm font-bold text-emerald-950 dark:text-emerald-200">Broker account access control</h2><p className="mt-1 text-sm leading-6 text-emerald-900 dark:text-emerald-300">Use ALGONEX Broker Connections to pair your MT5 terminal. DEMO accounts remain available. REAL account registration and sync are accepted only while the authenticated Owner has enabled REAL access.</p></div>
        </div>
      </section>

      <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
        <div className="flex gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
          <div><h2 className="text-sm font-bold text-amber-950 dark:text-amber-200">External broker terminals disabled</h2><p className="mt-1 text-sm leading-6 text-amber-900 dark:text-amber-300">The IC Markets WebTrader and custom broker URL launchers have been removed from this page because the broker controls their login forms and they may accept REAL accounts. ALGONEX cannot enforce DEMO-only mode inside an external broker website.</p></div>
        </div>
      </section>
    </div>
  );
};
